-- Progress of every signer on a request, for the signers themselves. Shows only whether each person has
-- joined and finished each identity step, never their identity details.
create function public.request_signers(p_request uuid)
returns table (co_signer_id uuid, full_name text, is_first boolean, is_me boolean, joined boolean,
  photo_check text, quiz text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_request_signer(p_request, auth.uid()) then raise exception 'Request not found'; end if;
  return query
    select null::uuid, coalesce(nullif(p.full_name, ''), 'First signer'), true, r.signer_id = auth.uid(), true,
      coalesce(i.result, 'pending'), coalesce(i.quiz_status, 'not_taken')
    from public.requests r join public.profiles p on p.id = r.signer_id
    left join public.identity_checks i on i.request_id = r.id and i.signer_id = r.signer_id
    where r.id = p_request
    union all
    select c.id, c.full_name, false, c.user_id is not distinct from auth.uid(), c.user_id is not null,
      coalesce(i.result, 'pending'), coalesce(i.quiz_status, 'not_taken')
    from public.co_signers c
    left join public.identity_checks i on i.request_id = c.request_id and i.signer_id = c.user_id
    where c.request_id = p_request
    order by 3 desc, 2;
end $$;

revoke execute on function public.request_signers(uuid) from public, anon;
grant execute on function public.request_signers(uuid) to authenticated;
