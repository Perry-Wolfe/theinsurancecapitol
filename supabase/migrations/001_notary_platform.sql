-- Insurance Capitol & Notary: accounts, roles, notaries, notarization requests, identity checks,
-- live sessions, notary journal and payments.

create type public.role_name as enum ('signer', 'notary', 'agent', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  phone text,
  roles public.role_name[] not null default '{signer}',
  insurance_interest boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.has_role(r public.role_name)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select r = any (roles) from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'phone');
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- State rules decide how a notary in that state must verify signers and the most they may charge.
create table public.state_rules (
  state char(2) primary key,
  name text not null,
  identity_method text not null check (identity_method in ('quiz', 'biometric')),
  fee_cap_cents integer,
  retention_years integer not null,
  enabled boolean not null default true
);

insert into public.state_rules (state, name, identity_method, fee_cap_cents, retention_years) values
  ('TX', 'Texas', 'quiz', 2500, 5),
  ('FL', 'Florida', 'biometric', 2500, 10),
  ('MI', 'Michigan', 'biometric', 1000, 10);

create table public.notaries (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  legal_name text not null,
  commission_state char(2) not null references public.state_rules (state),
  commission_number text not null,
  commission_expires date not null,
  online_commission_number text,
  business_address text not null,
  seal_path text,
  signature_path text,
  certificate_subject text,
  certificate_expires date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'suspended')),
  share_bps integer not null default 7000 check (share_bps between 0 and 10000),
  available boolean not null default false,
  approved_at timestamptz,
  approved_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  signer_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  act_type text not null check (act_type in ('acknowledgment', 'jurat')),
  document_path text,
  document_sha256 text,
  signer_location text,
  status text not null default 'draft' check (status in
    ('draft', 'verifying', 'queued', 'in_session', 'notarized', 'completed', 'cancelled', 'rejected')),
  notary_id uuid references public.notaries (user_id),
  state char(2) references public.state_rules (state),
  fee_cents integer,
  marks jsonb not null default '[]'::jsonb,
  notarized_path text,
  rejection_reason text,
  created_at timestamptz not null default now(),
  queued_at timestamptz,
  claimed_at timestamptz,
  notarized_at timestamptz,
  completed_at timestamptz
);

create index requests_queue on public.requests (status, queued_at);
create index requests_signer on public.requests (signer_id);
create index requests_notary on public.requests (notary_id);

create table public.identity_checks (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.requests (id) on delete cascade,
  signer_id uuid not null references public.profiles (id) on delete cascade,
  biometric_consent_at timestamptz not null,
  id_front_path text not null,
  id_back_path text,
  selfie_path text not null,
  id_data jsonb not null default '{}'::jsonb,
  face_distance real,
  liveness_passed boolean not null default false,
  quiz_status text not null default 'not_taken' check (quiz_status in ('not_taken', 'passed', 'failed')),
  quiz_attempts integer not null default 0,
  quiz_reference text,
  result text not null default 'pending' check (result in ('pending', 'passed', 'failed')),
  failure_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  purge_after timestamptz not null default now() + interval '30 days'
);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.requests (id) on delete cascade,
  notary_id uuid not null references public.notaries (user_id),
  identity_confirmed_at timestamptz,
  understanding_confirmed_at timestamptz,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  recording_path text
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  notary_id uuid not null references public.notaries (user_id),
  request_id uuid not null unique references public.requests (id),
  performed_at timestamptz not null,
  act_type text not null,
  document_title text not null,
  document_sha256 text not null,
  signer_name text not null,
  signer_address text,
  identity_method text not null,
  id_type text,
  id_issuer text,
  id_last4 text,
  id_expires date,
  signer_location text,
  fee_cents integer not null,
  recording_path text,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.requests (id),
  checkout_id text unique,
  amount_cents integer not null,
  notary_share_cents integer not null,
  status text not null default 'open' check (status in ('open', 'paid', 'refunded')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

-- Row level security ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.state_rules enable row level security;
alter table public.notaries enable row level security;
alter table public.requests enable row level security;
alter table public.identity_checks enable row level security;
alter table public.sessions enable row level security;
alter table public.journal_entries enable row level security;
alter table public.payments enable row level security;

create policy profiles_read on public.profiles for select using (
  id = auth.uid()
  or public.has_role('admin')
  or (public.has_role('agent') and insurance_interest)
  or exists (select 1 from public.requests r where r.signer_id = profiles.id and r.notary_id = auth.uid())
);
create policy profiles_update_self on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_admin on public.profiles for update using (public.has_role('admin'));
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone, insurance_interest) on public.profiles to authenticated;

create policy state_rules_read on public.state_rules for select using (true);
create policy state_rules_admin on public.state_rules for all using (public.has_role('admin')) with check (public.has_role('admin'));

create policy notaries_read on public.notaries for select using (
  user_id = auth.uid() or public.has_role('admin')
  or exists (select 1 from public.requests r where r.notary_id = notaries.user_id and r.signer_id = auth.uid())
);
create policy notaries_apply on public.notaries for insert with check (user_id = auth.uid() and status = 'pending');
create policy notaries_update_self on public.notaries for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notaries_admin on public.notaries for all using (public.has_role('admin')) with check (public.has_role('admin'));
revoke update on public.notaries from authenticated, anon;
grant update (legal_name, commission_number, commission_expires, online_commission_number, business_address,
  seal_path, signature_path, certificate_subject, certificate_expires, available) on public.notaries to authenticated;

create policy requests_signer_read on public.requests for select using (
  signer_id = auth.uid() or notary_id = auth.uid() or public.has_role('admin')
);
create policy requests_signer_insert on public.requests for insert with check (signer_id = auth.uid() and status = 'draft');
create policy requests_signer_update on public.requests for update
  using (signer_id = auth.uid() and status in ('draft', 'verifying'))
  with check (signer_id = auth.uid() and status in ('draft', 'verifying', 'cancelled'));
create policy requests_admin on public.requests for all using (public.has_role('admin')) with check (public.has_role('admin'));
revoke update on public.requests from authenticated, anon;
grant update (title, act_type, document_path, document_sha256, signer_location, status) on public.requests to authenticated;

create policy identity_read on public.identity_checks for select using (
  signer_id = auth.uid() or public.has_role('admin')
  or exists (select 1 from public.requests r where r.id = identity_checks.request_id and r.notary_id = auth.uid())
);

create policy sessions_read on public.sessions for select using (
  notary_id = auth.uid() or public.has_role('admin')
  or exists (select 1 from public.requests r where r.id = sessions.request_id and r.signer_id = auth.uid())
);

create policy journal_read on public.journal_entries for select using (notary_id = auth.uid() or public.has_role('admin'));

create policy payments_read on public.payments for select using (
  public.has_role('admin')
  or exists (select 1 from public.requests r where r.id = payments.request_id and (r.signer_id = auth.uid() or r.notary_id = auth.uid()))
);

-- Workflow functions -----------------------------------------------------------------------------

-- Signer: record the identity check results for a draft request and move it to the queue.
create or replace function public.submit_identity(
  p_request uuid, p_front text, p_back text, p_selfie text, p_id_data jsonb,
  p_face_distance real, p_liveness boolean, p_location text
) returns text language plpgsql security definer set search_path = public as $$
declare
  v_req public.requests;
  v_passed boolean;
begin
  select * into v_req from public.requests where id = p_request and signer_id = auth.uid() for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status not in ('draft', 'verifying') then raise exception 'Request is already past verification'; end if;
  if v_req.document_path is null then raise exception 'Upload the document first'; end if;
  if p_front is null or p_selfie is null then raise exception 'ID and selfie photos are required'; end if;
  if split_part(p_front, '/', 1) <> auth.uid()::text or split_part(p_selfie, '/', 1) <> auth.uid()::text then
    raise exception 'Invalid file path';
  end if;

  v_passed := coalesce(p_liveness, false) and p_face_distance is not null and p_face_distance <= 0.5
    and coalesce((p_id_data ->> 'expires')::date >= current_date, false);

  insert into public.identity_checks (request_id, signer_id, biometric_consent_at, id_front_path, id_back_path,
    selfie_path, id_data, face_distance, liveness_passed, result, failure_reason, decided_at)
  values (p_request, auth.uid(), now(), p_front, p_back, p_selfie, coalesce(p_id_data, '{}'::jsonb),
    p_face_distance, coalesce(p_liveness, false),
    case when v_passed then 'passed' else 'failed' end,
    case when v_passed then null
         when not coalesce(p_liveness, false) then 'Live check not completed'
         when coalesce((p_id_data ->> 'expires')::date < current_date, false) then 'ID is expired'
         else 'Face does not match the ID photo' end,
    now())
  on conflict (request_id) do update set id_front_path = excluded.id_front_path, id_back_path = excluded.id_back_path,
    selfie_path = excluded.selfie_path, id_data = excluded.id_data, face_distance = excluded.face_distance,
    liveness_passed = excluded.liveness_passed, result = excluded.result, failure_reason = excluded.failure_reason,
    biometric_consent_at = excluded.biometric_consent_at, decided_at = excluded.decided_at;

  if v_passed then
    update public.requests set status = 'queued', queued_at = now(), signer_location = p_location where id = p_request;
    return 'queued';
  end if;
  update public.requests set status = 'verifying', signer_location = p_location where id = p_request;
  return 'failed';
end $$;

-- Notary: take the oldest queued request this notary may lawfully handle.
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
    fee_cents = v_rule.fee_cap_cents, claimed_at = now() where id = v_id;
  insert into public.sessions (request_id, notary_id) values (v_id, auth.uid());
  return v_id;
end $$;

-- Notary: save the placed signatures, seal and certificate marks while in session.
create or replace function public.save_marks(p_request uuid, p_marks jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.requests set marks = p_marks
    where id = p_request and status = 'in_session' and (notary_id = auth.uid() or signer_id = auth.uid());
  if not found then raise exception 'Session is not open'; end if;
end $$;

-- Notary: confirm the signer matches the ID and understands the document.
create or replace function public.confirm_signer(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.sessions set identity_confirmed_at = now(), understanding_confirmed_at = now()
    where request_id = p_request and notary_id = auth.uid() and ended_at is null;
  if not found then raise exception 'Session is not open'; end if;
end $$;

-- Notary: send the signer back to the queue or reject the request.
create or replace function public.end_without_notarizing(p_request uuid, p_reason text, p_requeue boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.sessions set ended_at = now() where request_id = p_request and notary_id = auth.uid() and ended_at is null;
  if not found then raise exception 'Session is not open'; end if;
  if p_requeue then
    delete from public.sessions where request_id = p_request;
    update public.requests set status = 'queued', notary_id = null, state = null, fee_cents = null, marks = '[]',
      claimed_at = null where id = p_request;
  else
    update public.requests set status = 'rejected', rejection_reason = p_reason where id = p_request;
  end if;
end $$;

-- Admin: set the roles on an account.
create or replace function public.set_roles(p_user uuid, p_roles public.role_name[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Admins only'; end if;
  update public.profiles set roles = p_roles where id = p_user;
end $$;

-- Admin: approve or suspend a notary; approval also grants the notary role.
create or replace function public.review_notary(p_user uuid, p_status text, p_share_bps integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Admins only'; end if;
  update public.notaries set status = p_status, share_bps = coalesce(p_share_bps, share_bps),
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

revoke execute on function public.set_roles, public.review_notary from anon;
revoke execute on function public.submit_identity, public.claim_next_request, public.save_marks,
  public.confirm_signer, public.end_without_notarizing from anon;

-- Storage ---------------------------------------------------------------------------------------
-- Every object path starts with the owner's account id. Notarized files and recordings are written
-- by the server only.

insert into storage.buckets (id, name, public) values
  ('documents', 'documents', false),
  ('identity', 'identity', false),
  ('notary-files', 'notary-files', false),
  ('recordings', 'recordings', false),
  ('notarized', 'notarized', false);

create policy storage_owner_write on storage.objects for insert to authenticated
  with check (bucket_id in ('documents', 'identity', 'notary-files', 'recordings')
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy storage_owner_read on storage.objects for select to authenticated
  using ((storage.foldername(name))[1] = auth.uid()::text and bucket_id <> 'notarized');

create policy storage_session_read on storage.objects for select to authenticated using (
  bucket_id in ('documents', 'identity') and exists (
    select 1 from public.requests r
    where r.notary_id = auth.uid() and r.status = 'in_session'
      and (storage.foldername(name))[1] = r.signer_id::text
  )
);

create policy storage_notary_files_read on storage.objects for select to authenticated using (
  bucket_id = 'notary-files' and exists (
    select 1 from public.requests r
    where r.signer_id = auth.uid() and r.status = 'in_session'
      and (storage.foldername(name))[1] = r.notary_id::text
  )
);

create policy storage_admin_read on storage.objects for select to authenticated using (public.has_role('admin'));
