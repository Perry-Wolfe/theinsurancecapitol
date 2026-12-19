-- Session recordings are copied every hour to a separate Cloudflare R2 bucket.
alter table public.journal_entries
  add column recording_backup_at timestamptz,
  add column recording_backup_etag text;

select cron.schedule('backup-recordings', '37 * * * *', $$
  select net.http_post(
    url := 'https://fyhtrtqlycinpmirddrf.supabase.co/functions/v1/backup-recordings',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
