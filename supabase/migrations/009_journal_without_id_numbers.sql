-- Texas rule 1 TAC 87.50: a notary may not record identification numbers in the notary record book.
alter table public.journal_entries drop column id_last4;
