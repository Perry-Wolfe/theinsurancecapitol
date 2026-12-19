-- Fixed search path for the certificate form check.
alter function public.form_allows_co_signers(text) set search_path = public;
