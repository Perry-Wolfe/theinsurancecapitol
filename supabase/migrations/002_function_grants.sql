-- Workflow functions are for signed-in users only; the new-user trigger is never called directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.has_role(public.role_name), public.submit_identity(uuid, text, text, text, jsonb, real, boolean, text),
  public.claim_next_request(), public.save_marks(uuid, jsonb), public.confirm_signer(uuid),
  public.end_without_notarizing(uuid, text, boolean), public.set_roles(uuid, public.role_name[]),
  public.review_notary(uuid, text, integer) from public, anon;
grant execute on function public.has_role(public.role_name), public.submit_identity(uuid, text, text, text, jsonb, real, boolean, text),
  public.claim_next_request(), public.save_marks(uuid, jsonb), public.confirm_signer(uuid),
  public.end_without_notarizing(uuid, text, boolean), public.set_roles(uuid, public.role_name[]),
  public.review_notary(uuid, text, integer) to authenticated;
