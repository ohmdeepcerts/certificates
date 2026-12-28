-- Floor plans: the three tables that hold them.
--
-- Written 26 December 2026 for Build 284 (floor plan markup). NOT applied yet: it is applied to the real database only
-- when the owner says "Yes, release", right before the app goes out, and checked afterwards with read-only queries.
--
-- It copies the way aov_certs and fire_certs are protected (checked against the live database on 23 December 2026):
--   * row-level security is on; only signed-in, active staff can read or write (the active_staff_only rule)
--   * every member of staff can read every plan; a row is only ever added as yourself (created_by = auth.uid())
--   * nothing is removed by the app: a plan goes to the Recycle Bin first (deleted_at / deleted_by), and every list
--     leaves a binned plan out
--   * the updated_at trigger is the one the other tables use (touch_updated_at)
-- And adds two rules of its own:
--   * a plan revision that a certificate was issued with (status 'issued') can never be changed or removed again, by
--     anyone, so a certificate always reprints with the plan it was issued with. A change starts the next revision.
--   * a drawing picture (plan_images) is kept once, by its hash, and never changed
-- It adds three new tables and changes nothing that already exists. To undo it before any plan is saved:
--   drop table public.plan_revisions; drop table public.plan_images; drop table public.plans;
--   drop function public.plan_revision_guard();

-- A plan: one floor, area or part of a property. prop_key is the property it belongs to: the first address line and
-- the postcode, lower case with the spaces and punctuation taken out (the same key the app builds on the device).
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  prop_key text not null,
  address text,
  postcode text,
  title text not null default 'Plan',
  sort integer not null default 0,
  head_rev integer not null default 1,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid
);

-- One revision of a plan. doc is the sheet (the marks, lines, zones and scale); the drawing under it is in plan_images.
create table public.plan_revisions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id),
  rev integer not null,
  doc jsonb not null,
  image_hash text,
  status text not null default 'draft' check (status in ('draft', 'issued')),
  note text,
  issued_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (plan_id, rev)
);

-- A drawing picture (a photo, or a page of a PDF made into a picture), kept once. data is the picture as a data address.
create table public.plan_images (
  hash text primary key,
  mime text,
  w integer,
  h integer,
  data text not null,
  created_by uuid,
  created_at timestamptz not null default now()
);

alter table public.plans enable row level security;
alter table public.plan_revisions enable row level security;
alter table public.plan_images enable row level security;

-- Only signed-in, active staff, on every table
create policy active_staff_only on public.plans
  as restrictive for all to anon, authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));
create policy active_staff_only on public.plan_revisions
  as restrictive for all to anon, authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));
create policy active_staff_only on public.plan_images
  as restrictive for all to anon, authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

create policy plans_read_all on public.plans for select to authenticated using (true);
create policy plan_revisions_read_all on public.plan_revisions for select to authenticated using (true);
create policy plan_images_read_all on public.plan_images for select to authenticated using (true);

create policy plans_insert on public.plans for insert to authenticated with check (auth.uid() = created_by);
create policy plan_revisions_insert on public.plan_revisions for insert to authenticated with check (auth.uid() = created_by);
create policy plan_images_insert on public.plan_images for insert to authenticated with check (auth.uid() = created_by);

-- Any member of staff can change a plan (rename it, bin it, move its newest revision on); the working copies are shared.
create policy plans_update on public.plans for update to authenticated using (true) with check (true);
-- A revision can only be changed while it is a draft (and a draft can become issued, which is why the new row is not checked)
create policy plan_revisions_update on public.plan_revisions for update to authenticated using (status = 'draft') with check (true);
-- No delete rule on any of the three: the app never deletes, and without a rule nobody can

-- An issued revision is frozen for good. This stops every route, including administrators and the service role.
create function public.plan_revision_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'issued' then
    raise exception 'An issued plan revision cannot be changed or removed. Start a new revision.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger plan_revisions_a_guard before update or delete on public.plan_revisions
  for each row execute function public.plan_revision_guard();

create trigger plans_updated_at before update on public.plans
  for each row execute function public.touch_updated_at();
create trigger plan_revisions_updated_at before update on public.plan_revisions
  for each row execute function public.touch_updated_at();

create index plans_prop_key_idx on public.plans (prop_key);
create index plans_deleted_at_idx on public.plans (deleted_at);
create index plan_revisions_plan_id_idx on public.plan_revisions (plan_id);
