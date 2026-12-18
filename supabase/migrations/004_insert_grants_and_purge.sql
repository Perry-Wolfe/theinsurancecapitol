-- Users may only set their own fields on insert; the server sets everything else.
revoke insert on public.notaries from authenticated, anon;
grant insert (user_id, legal_name, commission_state, commission_number, commission_expires, online_commission_number,
  business_address, county, seal_path, signature_path, certificate_expires) on public.notaries to authenticated;
revoke insert on public.requests from authenticated, anon;
grant insert (signer_id, title, act_type) on public.requests to authenticated;
revoke insert, update, delete on public.identity_checks, public.sessions, public.journal_entries, public.payments
  from authenticated, anon;

-- Identity photos are deleted 30 days after the check. The purge function runs daily; it only ever
-- removes photos past their deletion date, so it needs no caller credentials.
alter table public.identity_checks add column purged_at timestamptz;

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('purge-identity-photos', '17 9 * * *', $$
  select net.http_post(
    url := 'https://fyhtrtqlycinpmirddrf.supabase.co/functions/v1/purge',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb)
$$);
