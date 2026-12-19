// Copies each notarization's session recording to a separate Cloudflare R2 bucket, so a backup is kept
// apart from the primary storage. Runs hourly from the database scheduler. Already copied recordings are
// skipped, so running it again only picks up new ones.
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { admin } from '../_shared/common.ts';

const BATCH = 10;
const PART_SIZE = 8 * 1024 * 1024;
const TIME_BUDGET_MS = 110_000;

type Target = { client: AwsClient; base: string };

function r2(): Target | null {
  const accountId = Deno.env.get('R2_ACCOUNT_ID');
  const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID');
  const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY');
  const bucket = Deno.env.get('R2_BUCKET');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return {
    client: new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' }),
    base: `https://${accountId}.r2.cloudflarestorage.com/${bucket}`,
  };
}

function objectUrl(base: string, path: string) {
  return `${base}/recordings/${path.split('/').map(encodeURIComponent).join('/')}`;
}

async function call(target: Target, url: string, init: RequestInit) {
  const res = await target.client.fetch(url, init);
  if (!res.ok) throw new Error(`${init.method} ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

// Reads the stream in fixed-size parts so a large recording never sits in memory whole.
async function* parts(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  let buffer = new Uint8Array(PART_SIZE);
  let filled = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    let offset = 0;
    while (offset < value.length) {
      const take = Math.min(PART_SIZE - filled, value.length - offset);
      buffer.set(value.subarray(offset, offset + take), filled);
      filled += take;
      offset += take;
      if (filled === PART_SIZE) {
        yield buffer;
        buffer = new Uint8Array(PART_SIZE);
        filled = 0;
      }
    }
  }
  if (filled > 0) yield buffer.subarray(0, filled);
}

// S3-compatible multipart upload: start, send each part, then complete. Aborts on any failure.
async function copyToBackup(target: Target, url: string, body: ReadableStream<Uint8Array>, contentType: string) {
  const created = await call(target, `${url}?uploads`, { method: 'POST', headers: { 'content-type': contentType } });
  const uploadId = (await created.text()).match(/<UploadId>([^<]+)<\/UploadId>/)?.[1];
  if (!uploadId) throw new Error('no upload id');
  const query = (extra: string) => `${url}?${extra}uploadId=${encodeURIComponent(uploadId)}`;
  try {
    const etags: string[] = [];
    let size = 0;
    for await (const part of parts(body)) {
      const res = await call(target, query(`partNumber=${etags.length + 1}&`), { method: 'PUT', body: part });
      etags.push(res.headers.get('etag') ?? '');
      size += part.length;
    }
    if (!etags.length) throw new Error('empty recording');
    const xml = `<CompleteMultipartUpload>${etags.map((etag, i) =>
      `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
    const done = await call(target, query(''), { method: 'POST', body: xml, headers: { 'content-type': 'application/xml' } });
    const etag = (await done.text()).match(/<ETag>([^<]+)<\/ETag>/)?.[1] ?? '';
    return { size, etag: etag.replaceAll('&quot;', '').replaceAll('"', '') };
  } catch (error) {
    await target.client.fetch(query(''), { method: 'DELETE' }).catch(() => undefined);
    throw error;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const target = r2();
  if (!target) return new Response(JSON.stringify({ skipped: 'backup storage is not configured' }), { status: 503 });
  const body = await req.json().catch(() => ({}));
  if (body?.check === true) {
    // Connection check: lists at most one object without copying anything.
    const res = await target.client.fetch(`${target.base}?list-type=2&max-keys=1`);
    return new Response(JSON.stringify({ connected: res.ok, status: res.status }), {
      status: res.ok ? 200 : 502, headers: { 'Content-Type': 'application/json' },
    });
  }
  const db = admin();

  const { data: due, error } = await db.from('journal_entries')
    .select('id, recording_path')
    .not('recording_path', 'is', null)
    .is('recording_backup_at', null)
    .order('performed_at', { ascending: true })
    .limit(BATCH);
  if (error) return new Response(error.message, { status: 500 });

  const started = Date.now();
  let copied = 0;
  const failed: string[] = [];
  for (const entry of due ?? []) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    try {
      const { data: signed, error: signError } = await db.storage.from('recordings').createSignedUrl(entry.recording_path, 600);
      if (signError || !signed) throw new Error(signError?.message ?? 'no signed URL');
      const source = await fetch(signed.signedUrl);
      if (!source.ok || !source.body) throw new Error(`source ${source.status}`);
      const length = source.headers.get('content-length');
      if (!length) throw new Error('source size unknown');
      const contentType = source.headers.get('content-type') ?? 'application/octet-stream';
      const url = objectUrl(target.base, entry.recording_path);
      // The bucket is retention-locked, so an earlier run's copy cannot be overwritten. Reuse it when it is complete.
      const existing = await target.client.fetch(url, { method: 'HEAD' });
      let etag = (existing.headers.get('etag') ?? '').replaceAll('"', '');
      if (existing.ok && existing.headers.get('content-length') === length) {
        await source.body.cancel();
      } else {
        const copy = await copyToBackup(target, url, source.body, contentType);
        if (String(copy.size) !== length) throw new Error(`size mismatch ${copy.size} of ${length}`);
        const head = await call(target, url, { method: 'HEAD' });
        if (head.headers.get('content-length') !== length) throw new Error('backup size check failed');
        etag = copy.etag;
      }

      await db.from('journal_entries').update({
        recording_backup_at: new Date().toISOString(),
        recording_backup_etag: etag,
      }).eq('id', entry.id);
      copied += 1;
    } catch (err) {
      console.error('Recording backup failed', entry.id, err);
      failed.push(entry.id);
    }
  }
  return new Response(JSON.stringify({ copied, failed: failed.length }), { headers: { 'Content-Type': 'application/json' } });
});
