// Notary finishes a session: stores the sealed and digitally signed PDF, writes a journal entry per signer,
// closes the session and opens the payment for the signer who started the request.
import { admin, caller, HttpError, json, serve, sha256Hex, uuid } from '../_shared/common.ts';

serve(async (req, body) => {
  const user = await caller(req);
  const requestId = uuid(body.request_id);
  const db = admin();

  const { data: request } = await db.from('requests').select('*').eq('id', requestId).single();
  if (!request || request.notary_id !== user.id) throw new HttpError(404, 'Session not found.');
  if (request.status !== 'in_session') throw new HttpError(409, 'This session is already closed.');

  const { data: session } = await db.from('sessions').select('*').eq('request_id', requestId).single();
  if (!session || !session.identity_confirmed_at) throw new HttpError(409, 'Confirm every signer\'s identity first.');

  const { data: coSigners } = await db.from('co_signers').select('user_id').eq('request_id', requestId);
  const signerIds = [request.signer_id, ...(coSigners ?? []).map((c) => c.user_id as string | null)];
  if (signerIds.some((s) => !s)) throw new HttpError(409, 'A signer has not joined this document.');
  const marks = Array.isArray(request.marks) ? request.marks as { by?: string }[] : [];
  if (!signerIds.every((s) => marks.some((m) => m.by === s))) throw new HttpError(409, 'Every signer must sign the document first.');

  const [{ data: checks }, { data: notary }, { data: rule }] = await Promise.all([
    db.from('identity_checks').select('*').eq('request_id', requestId),
    db.from('notaries').select('*').eq('user_id', user.id).single(),
    db.from('state_rules').select('additional_signer_cents').eq('state', request.state).single(),
  ]);
  const signerChecks = signerIds.map((signerId) => {
    const check = (checks ?? []).find((c) => c.signer_id === signerId);
    if (!check || check.result !== 'passed' || !check.notary_confirmed_at) {
      throw new HttpError(409, 'Confirm every signer\'s identity first.');
    }
    return check;
  });

  const stagedPath = `${user.id}/outgoing/${requestId}.pdf`;
  if (body.staged_path !== stagedPath) throw new HttpError(400, 'Unexpected document location.');
  const recordingPath = typeof body.recording_path === 'string' ? body.recording_path : '';
  if (!recordingPath.startsWith(`${user.id}/${requestId}.`)) throw new HttpError(400, 'The session recording is missing.');
  const { data: recordingList } = await db.storage.from('recordings').list(user.id, { search: `${requestId}.` });
  if (!recordingList || !recordingList.some((f) => `${user.id}/${f.name}` === recordingPath)) {
    throw new HttpError(400, 'The session recording did not upload.');
  }

  const journal = (body.journal ?? {}) as Record<string, unknown>;
  const text = (value: unknown, max = 300) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const instrumentDate = text(journal.instrument_date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(instrumentDate) || Number.isNaN(Date.parse(instrumentDate))) {
    throw new HttpError(400, 'Enter the date written on the document for the journal.');
  }
  const granteeName = text(journal.grantee_name);
  const granteeAddress = text(journal.grantee_address);
  const landCounty = text(journal.land_county, 100);
  if (granteeName && !granteeAddress) throw new HttpError(400, 'Enter the other party\'s address for the journal.');

  const { data: staged, error: stagedError } = await db.storage.from('notary-files').download(stagedPath);
  if (stagedError || !staged) throw new HttpError(400, 'The notarized document did not upload.');
  const bytes = new Uint8Array(await staged.arrayBuffer());
  const head = new TextDecoder().decode(bytes.slice(0, 5));
  const raw = new TextDecoder('latin1').decode(bytes);
  if (head !== '%PDF-' || !raw.includes('/ByteRange') || !raw.includes('/adbe.pkcs7.detached')) {
    throw new HttpError(400, 'The document is not digitally signed.');
  }
  const hash = await sha256Hex(bytes);

  const notarizedPath = `${request.signer_id}/${requestId}.pdf`;
  const { error: putError } = await db.storage.from('notarized').upload(notarizedPath, bytes, {
    contentType: 'application/pdf', upsert: true,
  });
  if (putError) throw putError;
  await db.storage.from('notary-files').remove([stagedPath]);

  const now = new Date().toISOString();
  const seals = Math.max(1, Number(request.seal_count) || 1);
  const extraSigners = signerIds.length - 1;
  const fee = request.fee_cents ?? 0;
  // The fee is recorded against the signer it was charged for: each added signer's price on their own
  // entry, and the rest on the first signer's.
  const signerFee = Math.min(rule?.additional_signer_cents ?? 0, Math.floor(fee / signerIds.length));
  const rows = signerChecks.map((check, index) => {
    const id = check.id_data ?? {};
    return {
      notary_id: user.id,
      request_id: requestId,
      signer_id: check.signer_id,
      performed_at: now,
      act_type: request.act_type,
      document_title: request.title,
      instrument_date: instrumentDate,
      grantee_name: granteeName || null,
      grantee_address: granteeAddress || null,
      land_county: landCounty || null,
      document_sha256: hash,
      signer_name: id.full_name ?? '',
      signer_address: id.address ?? null,
      identity_method: check.quiz_status === 'passed' ? 'Credential analysis, biometric match and identity quiz' : 'Credential analysis and biometric match',
      id_type: id.id_type ?? null,
      id_issuer: id.issuer ?? null,
      id_expires: id.expires ?? null,
      signer_location: check.signer_location ?? (index === 0 ? request.signer_location : null),
      fee_cents: index === 0 ? fee - signerFee * extraSigners : signerFee,
      seal_count: seals,
      recording_path: recordingPath,
    };
  });
  const { error: journalError } = await db.from('journal_entries').insert(rows);
  if (journalError) throw journalError;

  await db.from('sessions').update({ ended_at: now, recording_path: recordingPath }).eq('request_id', requestId);
  const share = (notary.payout_cents ?? 0) + (seals - 1) * (notary.payout_additional_cents ?? 0)
    + extraSigners * (notary.payout_signer_cents ?? 0);
  await db.from('payments').upsert({
    request_id: requestId,
    amount_cents: fee,
    notary_share_cents: Math.min(share, fee),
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
