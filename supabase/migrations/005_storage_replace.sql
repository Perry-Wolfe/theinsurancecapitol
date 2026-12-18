-- Owners may replace their own files (a retaken ID photo, a new seal or signature, a retried upload).
-- Session recordings are excluded so they cannot be altered after the fact.
create policy storage_owner_update on storage.objects for update to authenticated
  using (bucket_id in ('documents', 'identity', 'notary-files')
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id in ('documents', 'identity', 'notary-files')
              and (storage.foldername(name))[1] = auth.uid()::text);
