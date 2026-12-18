// Deletes signer ID photos and selfies once their 30-day retention ends. Runs daily from the database
// scheduler. It only removes files past their deletion date, so calling it early does nothing.
import { admin } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const db = admin();
  const { data: due, error } = await db.from('identity_checks')
    .select('id,id_front_path,id_back_path,selfie_path')
    .lt('purge_after', new Date().toISOString()).is('purged_at', null).limit(500);
  if (error) return new Response(error.message, { status: 500 });
  let purged = 0;
  for (const check of due ?? []) {
    const paths = [check.id_front_path, check.id_back_path, check.selfie_path].filter((p) => p);
    if (paths.length) {
      const { error: removeError } = await db.storage.from('identity').remove(paths);
      if (removeError) continue;
    }
    await db.from('identity_checks').update({ purged_at: new Date().toISOString() }).eq('id', check.id);
    purged += 1;
  }
  return new Response(JSON.stringify({ purged }), { headers: { 'Content-Type': 'application/json' } });
});
