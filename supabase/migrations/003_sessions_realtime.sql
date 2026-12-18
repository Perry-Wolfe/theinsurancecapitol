-- County for the certificate venue, realtime access for live sessions, and the notary queue count.
alter table public.notaries add column county text not null default '';
grant update (county) on public.notaries to authenticated;

create policy session_members_read on realtime.messages for select to authenticated using (
  realtime.topic() like 'session:%' and exists (
    select 1 from public.requests r
    where 'session:' || r.id::text = realtime.topic() and r.status = 'in_session'
      and (r.signer_id = auth.uid() or r.notary_id = auth.uid())
  )
);
create policy session_members_write on realtime.messages for insert to authenticated with check (
  realtime.topic() like 'session:%' and exists (
    select 1 from public.requests r
    where 'session:' || r.id::text = realtime.topic() and r.status = 'in_session'
      and (r.signer_id = auth.uid() or r.notary_id = auth.uid())
  )
);

alter publication supabase_realtime add table public.requests;

-- Number of signers this notary could take right now.
create or replace function public.queue_size()
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  v_method text;
begin
  select s.identity_method into v_method from public.notaries n join public.state_rules s on s.state = n.commission_state
    where n.user_id = auth.uid() and n.status = 'approved';
  if v_method is null then return 0; end if;
  return (select count(*) from public.requests r join public.identity_checks i on i.request_id = r.id and i.result = 'passed'
    where r.status = 'queued' and r.signer_id <> auth.uid() and (v_method = 'biometric' or i.quiz_status = 'passed'));
end $$;

-- Whether any approved notary is set available for signers verified by face match.
create or replace function public.notaries_online()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.notaries n join public.state_rules s on s.state = n.commission_state
    where n.status = 'approved' and n.available and s.enabled and s.identity_method = 'biometric'
      and n.commission_expires >= current_date
$$;

revoke execute on function public.queue_size(), public.notaries_online() from public, anon;
grant execute on function public.queue_size(), public.notaries_online() to authenticated;
