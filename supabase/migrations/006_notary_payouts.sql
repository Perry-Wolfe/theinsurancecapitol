-- Notary payouts through Stripe Connect Express accounts.
-- Only server functions write these columns; notaries read their own row through the existing policy.

alter table public.notaries
  add column stripe_account_id text unique,
  add column payouts_enabled boolean not null default false;

alter table public.payments
  add column charge_id text,
  add column transfer_id text unique,
  add column transferred_at timestamptz,
  add column transfer_error text;

create index payments_untransferred on public.payments (status) where transfer_id is null;
