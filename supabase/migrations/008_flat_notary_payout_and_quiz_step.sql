-- Notaries are paid a flat amount per completed notarization instead of a percentage.
-- Signers who pass the photo and face check take the identity quiz before joining the queue.

drop function public.review_notary(uuid, text, integer);

alter table public.notaries drop column share_bps;
alter table public.notaries add column payout_cents integer not null default 1000 check (payout_cents >= 0);

create function public.review_notary(p_user uuid, p_status text, p_payout_cents integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Admins only'; end if;
  update public.notaries set status = p_status, payout_cents = coalesce(p_payout_cents, payout_cents),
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

revoke execute on function public.review_notary(uuid, text, integer) from public, anon;
grant execute on function public.review_notary(uuid, text, integer) to authenticated;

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

  update public.requests set status = 'verifying', signer_location = p_location where id = p_request;
  return case when v_passed then 'quiz' else 'failed' end;
end $$;

revoke execute on function public.submit_identity(uuid, text, text, text, jsonb, real, boolean, text) from public, anon;
grant execute on function public.submit_identity(uuid, text, text, text, jsonb, real, boolean, text) to authenticated;
