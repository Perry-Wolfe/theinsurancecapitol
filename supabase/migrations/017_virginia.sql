-- Virginia electronic notaries: $25 cap per electronic act (Code of Virginia 47.1-19), identity by
-- credential analysis plus the identity quiz (47.1-2), records kept five years (47.1-14).
insert into public.state_rules (state, name, identity_method, fee_cap_cents, retention_years, enabled, additional_seal_cents, additional_signer_cents)
values ('VA', 'Virginia', 'quiz', 2500, 5, true, 1000, 1000)
on conflict (state) do update set enabled = true, identity_method = 'quiz', fee_cap_cents = 2500, retention_years = 5;
