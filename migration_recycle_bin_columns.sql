-- Recycle Bin: PAT, Gas and EL certificates were missing "deleted_by". Applied 9 December 2026 as the
-- Supabase migration add_deleted_by_to_pat_gas_el.
--
-- Without it the app's delete button failed for these three types (it records who deleted), and the
-- Recycle Bin page could not list them. fire_certs already had the column. Optional and empty, so no
-- existing certificate changes.

alter table public.pat_reports add column if not exists deleted_by uuid;
alter table public.gas_certs   add column if not exists deleted_by uuid;
alter table public.el_certs    add column if not exists deleted_by uuid;
