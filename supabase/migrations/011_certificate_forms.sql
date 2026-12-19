-- The signer chooses which Texas sample notarial certificate the notary completes.
alter table public.requests
  add column certificate_form text not null default 'ack_individual'
    check (certificate_form in ('ack_individual', 'ack_attorney_in_fact', 'ack_corporation', 'ack_llc',
      'ack_partnership', 'ack_representative', 'jurat', 'verification')),
  add column certificate_details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(certificate_details) = 'object' and length(certificate_details::text) <= 2000);

grant insert (certificate_form, certificate_details) on public.requests to authenticated;
