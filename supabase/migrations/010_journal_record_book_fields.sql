-- Texas Government Code 406.014 record book items: date of the instrument, grantee name and residence,
-- and for real property the county where the land is located.
alter table public.journal_entries
  add column instrument_date date,
  add column grantee_name text,
  add column grantee_address text,
  add column land_county text;
