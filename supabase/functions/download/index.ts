// Any signer on the document downloads the notarized PDF after paying. Links expire after five minutes.
import { admin, caller, HttpError, json, serve, uuid } from '../_shared/common.ts';

serve(async (req, body) => {
  const user = await caller(req);
  const requestId = uuid(body.request_id);
  const db = admin();
  const { data: request } = await db.from('requests').select('*').eq('id', requestId).single();
  if (!request) throw new HttpError(404, 'Document not found.');
  if (request.signer_id !== user.id) {
    const { data: coSigner } = await db.from('co_signers').select('id').eq('request_id', requestId).eq('user_id', user.id).maybeSingle();
    if (!coSigner) throw new HttpError(404, 'Document not found.');
  }
  if (request.status !== 'completed' || !request.notarized_path) throw new HttpError(402, 'Pay for the notarization to download it.');
  const name = `${request.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'document'} - notarized.pdf`;
  const { data, error } = await db.storage.from('notarized').createSignedUrl(request.notarized_path, 300, { download: name });
  if (error) throw error;
  return json(req, { url: data.signedUrl });
});
