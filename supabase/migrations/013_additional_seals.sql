-- A document can need more than one notarial certificate (for example several signature pages).
-- The signer says how many at upload; the first is priced at the state fee and each additional one
-- at the state's additional seal price. Notaries earn their flat payout plus an amount per extra seal.

alter table public.state_rules
  add column additional_seal_cents integer not null default 1000 check (additional_seal_cents >= 0);

alter table public.requests
  add column seal_count smallint not null default 1 check (seal_count between 1 and 10);

grant insert (seal_count) on public.requests to authenticated;

alter table public.notaries
  add column payout_additional_cents integer not null default 400 check (payout_additional_cents >= 0);

alter table public.journal_entries
  add column seal_count smallint not null default 1 check (seal_count between 1 and 10);

create or replace function public.claim_next_request()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_notary public.notaries;
  v_rule public.state_rules;
  v_id uuid;
begin
  select * into v_notary from public.notaries where user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'Notary account is not approved'; end if;
  if v_notary.commission_expires < current_date then raise exception 'Commission has expired'; end if;
  select * into v_rule from public.state_rules where state = v_notary.commission_state and enabled;
  if not found then raise exception 'Notarizations are not open in this commission state'; end if;

  select r.id into v_id from public.requests r
    join public.identity_checks i on i.request_id = r.id and i.result = 'passed'
    where r.status = 'queued' and r.signer_id <> auth.uid()
      and (v_rule.identity_method = 'biometric' or i.quiz_status = 'passed')
    order by r.queued_at
    limit 1 for update of r skip locked;
  if v_id is null then return null; end if;

  update public.requests set status = 'in_session', notary_id = auth.uid(), state = v_notary.commission_state,
    fee_cents = v_rule.fee_cap_cents + (seal_count - 1) * v_rule.additional_seal_cents, claimed_at = now()
    where id = v_id;
  insert into public.sessions (request_id, notary_id) values (v_id, auth.uid());
  return v_id;
end $$;

drop function public.review_notary(uuid, text, integer);

create function public.review_notary(p_user uuid, p_status text, p_payout_cents integer,
  p_payout_additional_cents integer default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Admins only'; end if;
  update public.notaries set status = p_status, payout_cents = coalesce(p_payout_cents, payout_cents),
    payout_additional_cents = coalesce(p_payout_additional_cents, payout_additional_cents),
    approved_at = case when p_status = 'approved' then now() else approved_at end,
    approved_by = case when p_status = 'approved' then auth.uid() else approved_by end
    where user_id = p_user;
  if p_status = 'approved' then
    update public.profiles set roles = array(select distinct unnest(roles || '{notary}'::public.role_name[]))
      where id = p_user;
  else
    update public.profiles set roles = array_remove(roles, 'notary') where id = p_user;
    update public.notaries set available = false where user_id = p_user;
  end if;
end $$;

revoke execute on function public.review_notary(uuid, text, integer, integer) from public, anon;
grant execute on function public.review_notary(uuid, text, integer, integer) to authenticated;
