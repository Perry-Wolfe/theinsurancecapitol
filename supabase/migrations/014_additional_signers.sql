-- Additional signers on one document. The person who starts a request invites up to three more
-- signers by link. Each one verifies their own identity and takes their own identity quiz; the request
-- joins the notary queue only once every signer has passed. Everyone meets the notary in one session.

alter table public.state_rules
  add column additional_signer_cents integer not null default 1000 check (additional_signer_cents >= 0);

alter table public.notaries
  add column payout_signer_cents integer not null default 300 check (payout_signer_cents >= 0);

create table public.co_signers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) between 1 and 120),
  email text not null check (length(email) between 3 and 254 and position('@' in email) > 1),
  invite_token uuid not null unique default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  unique (request_id, user_id)
);
create index co_signers_user on public.co_signers (user_id);

-- One identity check and one journal entry per signer.
alter table public.identity_checks drop constraint identity_checks_request_id_key;
alter table public.identity_checks add constraint identity_checks_request_signer_key unique (request_id, signer_id);
alter table public.identity_checks add column signer_location text;
alter table public.identity_checks add column notary_confirmed_at timestamptz;

alter table public.journal_entries add column signer_id uuid references public.profiles (id);
alter table public.journal_entries drop constraint journal_entries_request_id_key;
alter table public.journal_entries add constraint journal_entries_request_signer_key unique (request_id, signer_id);

-- Membership helpers. Security definer so policies on requests and co_signers do not recurse.
create function public.is_co_signer(p_request uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.co_signers where request_id = p_request and user_id = p_user)
$$;

create function public.is_request_signer(p_request uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.requests where id = p_request and signer_id = p_user)
    or public.is_co_signer(p_request, p_user)
$$;

create function public.signer_ids(p_request uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select signer_id from public.requests where id = p_request
  union
  select user_id from public.co_signers where request_id = p_request and user_id is not null
$$;

revoke execute on function public.is_co_signer(uuid, uuid), public.is_request_signer(uuid, uuid),
  public.signer_ids(uuid) from public, anon;
grant execute on function public.is_co_signer(uuid, uuid), public.is_request_signer(uuid, uuid),
  public.signer_ids(uuid) to authenticated, service_role;

-- Row level security -------------------------------------------------------------------------------

alter table public.co_signers enable row level security;
revoke insert, update, delete on public.co_signers from authenticated, anon;

create policy co_signers_read on public.co_signers for select using (
  user_id = auth.uid() or public.has_role('admin')
  or exists (select 1 from public.requests r where r.id = co_signers.request_id
    and (r.signer_id = auth.uid() or r.notary_id = auth.uid()))
);

drop policy requests_signer_read on public.requests;
create policy requests_signer_read on public.requests for select using (
  signer_id = auth.uid() or notary_id = auth.uid() or public.has_role('admin') or public.is_co_signer(id, auth.uid())
);

drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (
  id = auth.uid()
  or public.has_role('admin')
  or (public.has_role('agent') and insurance_interest)
  or exists (select 1 from public.requests r where r.notary_id = auth.uid() and public.is_request_signer(r.id, profiles.id))
);

drop policy notaries_read on public.notaries;
create policy notaries_read on public.notaries for select using (
  user_id = auth.uid() or public.has_role('admin')
  or exists (select 1 from public.requests r where r.notary_id = notaries.user_id and public.is_request_signer(r.id, auth.uid()))
);

drop policy sessions_read on public.sessions;
create policy sessions_read on public.sessions for select using (
  notary_id = auth.uid() or public.has_role('admin') or public.is_request_signer(request_id, auth.uid())
);

drop policy payments_read on public.payments;
create policy payments_read on public.payments for select using (
  public.has_role('admin')
  or exists (select 1 from public.requests r where r.id = payments.request_id and r.notary_id = auth.uid())
  or public.is_request_signer(request_id, auth.uid())
);

drop policy session_members_read on realtime.messages;
drop policy session_members_write on realtime.messages;
create policy session_members_read on realtime.messages for select to authenticated using (
  realtime.topic() like 'session:%' and exists (
    select 1 from public.requests r
    where 'session:' || r.id::text = realtime.topic() and r.status = 'in_session'
      and (r.notary_id = auth.uid() or public.is_request_signer(r.id, auth.uid()))
  )
);
create policy session_members_write on realtime.messages for insert to authenticated with check (
  realtime.topic() like 'session:%' and exists (
    select 1 from public.requests r
    where 'session:' || r.id::text = realtime.topic() and r.status = 'in_session'
      and (r.notary_id = auth.uid() or public.is_request_signer(r.id, auth.uid()))
  )
);

-- The notary reads every signer's document and identity photos during the session; co-signers read the
-- document, which is stored under the first signer's folder.
drop policy storage_session_read on storage.objects;
create policy storage_session_read on storage.objects for select to authenticated using (
  bucket_id in ('documents', 'identity') and exists (
    select 1 from public.requests r
    where r.notary_id = auth.uid() and r.status = 'in_session'
      and (storage.foldername(storage.objects.name))[1] in (select s::text from public.signer_ids(r.id) s)
  )
);
create policy storage_co_signer_document_read on storage.objects for select to authenticated using (
  bucket_id = 'documents' and exists (
    select 1 from public.requests r
    where r.document_path = storage.objects.name and public.is_co_signer(r.id, auth.uid())
  )
);

drop policy storage_notary_files_read on storage.objects;
create policy storage_notary_files_read on storage.objects for select to authenticated using (
  bucket_id = 'notary-files' and exists (
    select 1 from public.requests r
    where r.status = 'in_session' and (storage.foldername(storage.objects.name))[1] = r.notary_id::text
      and public.is_request_signer(r.id, auth.uid())
  )
);

-- Workflow functions ---------------------------------------------------------------------------------

-- Forms that name one person acting in a representative capacity are for a single signer.
create function public.form_allows_co_signers(p_form text)
returns boolean language sql immutable as $$
  select p_form in ('ack_individual', 'jurat', 'verification')
$$;

-- First signer: invite another signer. Returns the invitation token used in the join link.
create function public.add_co_signer(p_request uuid, p_name text, p_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_req public.requests;
  v_token uuid;
begin
  select * into v_req from public.requests where id = p_request and signer_id = auth.uid() for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status not in ('draft', 'verifying') then raise exception 'Signers can only be added before the notary session'; end if;
  if not public.form_allows_co_signers(v_req.certificate_form) then
    raise exception 'This certificate is for one signer. Each signer acting for a company, trust or another person starts their own request.';
  end if;
  if (select count(*) from public.co_signers where request_id = p_request) >= 3 then
    raise exception 'A document can have up to four signers';
  end if;
  insert into public.co_signers (request_id, full_name, email)
    values (p_request, btrim(p_name), lower(btrim(p_email)))
    returning invite_token into v_token;
  return v_token;
end $$;

-- First signer: remove a signer before the session. Their identity check goes with them.
create function public.remove_co_signer(p_co_signer uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_row public.co_signers;
begin
  select c.* into v_row from public.co_signers c join public.requests r on r.id = c.request_id
    where c.id = p_co_signer and r.signer_id = auth.uid() and r.status in ('draft', 'verifying')
    for update of c;
  if not found then raise exception 'Signer not found or the session has already started'; end if;
  if v_row.user_id is not null then
    delete from public.identity_checks where request_id = v_row.request_id and signer_id = v_row.user_id;
  end if;
  delete from public.co_signers where id = p_co_signer;
  perform public.queue_if_ready(v_row.request_id);
end $$;

-- Invited signer: accept the invitation with the signed-in account. Returns the request id.
create function public.accept_co_signer(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_row public.co_signers;
  v_req public.requests;
begin
  select * into v_row from public.co_signers where invite_token = p_token for update;
  if not found then raise exception 'This invitation is no longer valid'; end if;
  if v_row.user_id = auth.uid() then return v_row.request_id; end if;
  if v_row.user_id is not null then raise exception 'This invitation was already accepted by another account'; end if;
  select * into v_req from public.requests where id = v_row.request_id;
  if v_req.signer_id = auth.uid() then raise exception 'You started this request; send the link to the other signer'; end if;
  if v_req.status not in ('draft', 'verifying') then raise exception 'This document is past the signer sign-up step'; end if;
  if exists (select 1 from public.co_signers where request_id = v_row.request_id and user_id = auth.uid()) then
    raise exception 'You are already a signer on this document';
  end if;
  update public.co_signers set user_id = auth.uid(), joined_at = now() where id = v_row.id;
  return v_row.request_id;
end $$;

-- Moves a request into the notary queue once every signer has joined and passed both identity steps.
create function public.queue_if_ready(p_request uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_req public.requests;
begin
  select * into v_req from public.requests where id = p_request for update;
  if not found or v_req.status <> 'verifying' then return false; end if;
  if exists (select 1 from public.co_signers where request_id = p_request and user_id is null) then return false; end if;
  if exists (
    select 1 from public.signer_ids(p_request) s(id)
    where not exists (select 1 from public.identity_checks i where i.request_id = p_request and i.signer_id = s.id
      and i.result = 'passed' and i.quiz_status = 'passed')
  ) then return false; end if;
  update public.requests set status = 'queued', queued_at = now() where id = p_request;
  return true;
end $$;

-- Any signer: record the photo and selfie check. Only the first signer's answer moves the request along.
create or replace function public.submit_identity(
  p_request uuid, p_front text, p_back text, p_selfie text, p_id_data jsonb,
  p_face_distance real, p_liveness boolean, p_location text
) returns text language plpgsql security definer set search_path = public as $$
declare
  v_req public.requests;
  v_passed boolean;
begin
  select * into v_req from public.requests where id = p_request for update;
  if not found or not public.is_request_signer(p_request, auth.uid()) then raise exception 'Request not found'; end if;
  if v_req.status not in ('draft', 'verifying') then raise exception 'Request is already past verification'; end if;
  if v_req.document_path is null then raise exception 'Upload the document first'; end if;
  if p_front is null or p_selfie is null then raise exception 'ID and selfie photos are required'; end if;
  if split_part(p_front, '/', 1) <> auth.uid()::text or split_part(p_selfie, '/', 1) <> auth.uid()::text
    or (p_back is not null and split_part(p_back, '/', 1) <> auth.uid()::text) then
    raise exception 'Invalid file path';
  end if;

  v_passed := coalesce(p_liveness, false) and p_face_distance is not null and p_face_distance <= 0.5
    and coalesce((p_id_data ->> 'expires')::date >= current_date, false);

  insert into public.identity_checks (request_id, signer_id, biometric_consent_at, id_front_path, id_back_path,
    selfie_path, id_data, face_distance, liveness_passed, result, failure_reason, decided_at, signer_location)
  values (p_request, auth.uid(), now(), p_front, p_back, p_selfie, coalesce(p_id_data, '{}'::jsonb),
    p_face_distance, coalesce(p_liveness, false),
    case when v_passed then 'passed' else 'failed' end,
    case when v_passed then null
         when not coalesce(p_liveness, false) then 'Live check not completed'
         when coalesce((p_id_data ->> 'expires')::date < current_date, false) then 'ID is expired'
         else 'Face does not match the ID photo' end,
    now(), left(p_location, 200))
  on conflict (request_id, signer_id) do update set id_front_path = excluded.id_front_path, id_back_path = excluded.id_back_path,
    selfie_path = excluded.selfie_path, id_data = excluded.id_data, face_distance = excluded.face_distance,
    liveness_passed = excluded.liveness_passed, result = excluded.result, failure_reason = excluded.failure_reason,
    biometric_consent_at = excluded.biometric_consent_at, decided_at = excluded.decided_at,
    signer_location = excluded.signer_location
    where public.identity_checks.quiz_status <> 'passed';

  if v_req.signer_id = auth.uid() then
    update public.requests set status = 'verifying', signer_location = left(p_location, 200) where id = p_request;
  end if;
  return case when v_passed then 'quiz' else 'failed' end;
end $$;

-- Notary: take the oldest queued request. Every signer on it has already passed verification.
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
    where r.status = 'queued' and not public.is_request_signer(r.id, auth.uid())
    order by r.queued_at
    limit 1 for update of r skip locked;
  if v_id is null then return null; end if;

  update public.requests set status = 'in_session', notary_id = auth.uid(), state = v_notary.commission_state,
    fee_cents = v_rule.fee_cap_cents + (seal_count - 1) * v_rule.additional_seal_cents
      + (select count(*)::integer from public.co_signers c where c.request_id = v_id) * v_rule.additional_signer_cents,
    claimed_at = now()
    where id = v_id;
  insert into public.sessions (request_id, notary_id) values (v_id, auth.uid());
  return v_id;
end $$;

create or replace function public.queue_size()
returns integer language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.notaries n join public.state_rules s on s.state = n.commission_state
    where n.user_id = auth.uid() and n.status = 'approved' and s.enabled) then return 0; end if;
  return (select count(*) from public.requests r where r.status = 'queued' and not public.is_request_signer(r.id, auth.uid()));
end $$;

-- Number of approved notaries set available right now, in any open state.
create or replace function public.notaries_online()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.notaries n join public.state_rules s on s.state = n.commission_state
    where n.status = 'approved' and n.available and s.enabled and n.commission_expires >= current_date
$$;

-- Any signer or the notary: save the placed signatures and marks.
create or replace function public.save_marks(p_request uuid, p_marks jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.requests set marks = p_marks
    where id = p_request and status = 'in_session'
      and (notary_id = auth.uid() or public.is_request_signer(p_request, auth.uid()));
  if not found then raise exception 'Session is not open'; end if;
end $$;

-- Notary: confirm one signer matches their ID and understands the document. The session counts as
-- confirmed once every signer is.
drop function public.confirm_signer(uuid);
create function public.confirm_signer(p_request uuid, p_signer uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.sessions where request_id = p_request and notary_id = auth.uid() and ended_at is null) then
    raise exception 'Session is not open';
  end if;
  update public.identity_checks set notary_confirmed_at = now() where request_id = p_request and signer_id = p_signer;
  if not found then raise exception 'Signer not found'; end if;
  if not exists (
    select 1 from public.signer_ids(p_request) s(id)
    where not exists (select 1 from public.identity_checks i where i.request_id = p_request and i.signer_id = s.id
      and i.notary_confirmed_at is not null)
  ) then
    update public.sessions set identity_confirmed_at = now(), understanding_confirmed_at = now() where request_id = p_request;
  end if;
end $$;

create or replace function public.end_without_notarizing(p_request uuid, p_reason text, p_requeue boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.sessions set ended_at = now() where request_id = p_request and notary_id = auth.uid() and ended_at is null;
  if not found then raise exception 'Session is not open'; end if;
  update public.identity_checks set notary_confirmed_at = null where request_id = p_request;
  if p_requeue then
    delete from public.sessions where request_id = p_request;
    update public.requests set status = 'queued', notary_id = null, state = null, fee_cents = null, marks = '[]',
      claimed_at = null where id = p_request;
  else
    update public.requests set status = 'rejected', rejection_reason = p_reason where id = p_request;
  end if;
end $$;

create or replace function public.review_notary(p_user uuid, p_status text, p_payout_cents integer,
  p_payout_additional_cents integer default null, p_payout_signer_cents integer default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Admins only'; end if;
  update public.notaries set status = p_status, payout_cents = coalesce(p_payout_cents, payout_cents),
    payout_additional_cents = coalesce(p_payout_additional_cents, payout_additional_cents),
    payout_signer_cents = coalesce(p_payout_signer_cents, payout_signer_cents),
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
drop function public.review_notary(uuid, text, integer, integer);

revoke execute on function public.add_co_signer(uuid, text, text), public.remove_co_signer(uuid),
  public.accept_co_signer(uuid), public.confirm_signer(uuid, uuid),
  public.review_notary(uuid, text, integer, integer, integer) from public, anon;
grant execute on function public.add_co_signer(uuid, text, text), public.remove_co_signer(uuid),
  public.accept_co_signer(uuid), public.confirm_signer(uuid, uuid),
  public.review_notary(uuid, text, integer, integer, integer) to authenticated;
revoke execute on function public.queue_if_ready(uuid) from public, anon, authenticated;
grant execute on function public.queue_if_ready(uuid) to service_role;
