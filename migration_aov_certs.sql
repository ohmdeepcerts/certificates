-- AOV (smoke ventilation) certificates: the table that holds them.
--
-- Applied 23 December 2026 as the Supabase migration "aov_certs_table" (the owner said "make table"). Checked afterwards with
-- read-only queries: the five security rules, the trigger, the three indexes and the grants match fire_certs, and the
-- certificate counts of the other four kinds did not change.
--
-- It copies fire_certs exactly (the same columns that matter, the same security rules, the same updated_at trigger and
-- indexes), checked against the live database on 23 December 2026 with read-only queries:
--   * everything about the certificate itself is kept inside the data column, the way Fire and Emergency Lighting do it
--   * row-level security is on; only signed-in, active staff can read or write (the active_staff_only rule), and a
--     member of staff can only add rows as themselves and only change their own rows (an admin can change any)
--   * no certificate is ever removed by the app without going through the Recycle Bin first (deleted_at / deleted_by)
--   * no audit trigger: Fire and Emergency Lighting do not have one either (only Gas and PAT do)
-- It adds one new table and changes nothing that already exists. To undo it before any certificate is saved:
--   drop table public.aov_certs;

create table public.aov_certs (
  id uuid primary key default gen_random_uuid(),
  ref_number text,
  base_ref text,
  cert_type text,
  premises_address text,
  test_date text,
  outcome text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid,
  data jsonb
);

alter table public.aov_certs enable row level security;

create policy "Admins see all aov certs" on public.aov_certs
  for all to public
  using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'));

create policy active_staff_only on public.aov_certs
  as restrictive for all to anon, authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

create policy aov_certs_insert on public.aov_certs
  for insert to public
  with check (auth.uid() = created_by);

create policy aov_certs_update on public.aov_certs
  for update to public
  using (auth.uid() = created_by or exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'admin'));

create policy aov_read_all on public.aov_certs
  for select to authenticated
  using (true);

create trigger aov_certs_updated_at before update on public.aov_certs
  for each row execute function public.touch_updated_at();

create index aov_certs_created_by_idx on public.aov_certs (created_by);
create index aov_certs_created_at_idx on public.aov_certs (created_at desc);
create index aov_certs_deleted_at_idx on public.aov_certs (deleted_at);
