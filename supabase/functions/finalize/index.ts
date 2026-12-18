// Notary finishes a session: stores the sealed and digitally signed PDF, writes the journal entry,
// closes the session and opens the signer's payment.
import { admin, caller, HttpError, json, serve, sha256Hex, uuid } from '../_shared/common.ts';

serve(async (req, body) => {
  const user = await caller(req);
  const requestId = uuid(body.request_id);
  const db = admin();

  const { data: request } = await db.from('requests').select('*').eq('id', requestId).single();
  if (!request || request.notary_id !== user.id) throw new HttpError(404, 'Session not found.');
  if (request.status !== 'in_session') throw new HttpError(409, 'This session is already closed.');

  const { data: session } = await db.from('sessions').select('*').eq('request_id', requestId).single();
  if (!session || !session.identity_confirmed_at) throw new HttpError(409, 'Confirm the signer\'s identity first.');

  const stagedPath = `${user.id}/outgoing/${requestId}.pdf`;
  if (body.staged_path !== stagedPath) throw new HttpError(400, 'Unexpected document location.');
  const recordingPath = typeof body.recording_path === 'string' ? body.recording_path : '';
  if (!recordingPath.startsWith(`${user.id}/${requestId}.`)) throw new HttpError(400, 'The session recording is missing.');
  const { data: recordingList } = await db.storage.from('recordings').list(user.id, { search: `${requestId}.` });
  if (!recordingList || !recordingList.some((f) => `${user.id}/${f.name}` === recordingPath)) {
    throw new HttpError(400, 'The session recording did not upload.');
  }

  const { data: staged, error: stagedError } = await db.storage.from('notary-files').download(stagedPath);
  if (stagedError || !staged) throw new HttpError(400, 'The notarized document did not upload.');
  const bytes = new Uint8Array(await staged.arrayBuffer());
  const head = new TextDecoder().decode(bytes.slice(0, 5));
  const text = new TextDecoder('latin1').decode(bytes);
  if (head !== '%PDF-' || !text.includes('/ByteRange') || !text.includes('/adbe.pkcs7.detached')) {
    throw new HttpError(400, 'The document is not digitally signed.');
  }
  const hash = await sha256Hex(bytes);

  const notarizedPath = `${request.signer_id}/${requestId}.pdf`;
  const { error: putError } = await db.storage.from('notarized').upload(notarizedPath, bytes, {
    contentType: 'application/pdf', upsert: true,
  });
  if (putError) throw putError;
  await db.storage.from('notary-files').remove([stagedPath]);

  const [{ data: check }, { data: notary }, { data: rule }] = await Promise.all([
    db.from('identity_checks').select('*').eq('request_id', requestId).single(),
    db.from('notaries').select('*').eq('user_id', user.id).single(),
    db.from('state_rules').select('*').eq('state', request.state).single(),
  ]);
  const id = check.id_data ?? {};
  const now = new Date().toISOString();

  const { error: journalError } = await db.from('journal_entries').insert({
    notary_id: user.id,
    request_id: requestId,
    performed_at: now,
    act_type: request.act_type,
    document_title: request.title,
    document_sha256: hash,
    signer_name: id.full_name ?? '',
    signer_address: id.address ?? null,
    identity_method: rule.identity_method === 'quiz' ? 'Credential analysis and identity quiz' : 'Credential analysis and biometric match',
    id_type: id.id_type ?? null,
    id_issuer: id.issuer ?? null,
    id_last4: id.id_last4 ?? null,
    id_expires: id.expires ?? null,
    signer_location: request.signer_location,
    fee_cents: request.fee_cents ?? 0,
    recording_path: recordingPath,
  });
  if (journalError) throw journalError;

  await db.from('sessions').update({ ended_at: now, recording_path: recordingPath }).eq('request_id', requestId);
  const fee = request.fee_cents ?? 0;
  await db.from('payments').upsert({
    request_id: requestId,
    amount_cents: fee,
    notary_share_cents: Math.round((fee * notary.share_bps) / 10000),
    status: fee === 0 ? 'paid' : 'open',
    paid_at: fee === 0 ? now : null,
  }, { onConflict: 'request_id' });
  await db.from('requests').update({
    status: fee === 0 ? 'completed' : 'notarized',
    notarized_path: notarizedPath,
    notarized_at: now,
    completed_at: fee === 0 ? now : null,
  }).eq('id', requestId);

  return json(req, { ok: true, sha256: hash });
});
