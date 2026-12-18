// Signer downloads the notarized PDF after paying. Links expire after five minutes.
import { admin, caller, HttpError, json, serve, uuid } from '../_shared/common.ts';

serve(async (req, body) => {
  const user = await caller(req);
  const requestId = uuid(body.request_id);
  const db = admin();
  const { data: request } = await db.from('requests').select('*').eq('id', requestId).single();
  if (!request || request.signer_id !== user.id) throw new HttpError(404, 'Document not found.');
  if (request.status !== 'completed' || !request.notarized_path) throw new HttpError(402, 'Pay for the notarization to download it.');
  const name = `${request.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'document'} - notarized.pdf`;
  const { data, error } = await db.storage.from('notarized').createSignedUrl(request.notarized_path, 300, { download: name });
  if (error) throw error;
  return json(req, { url: data.signedUrl });
});
