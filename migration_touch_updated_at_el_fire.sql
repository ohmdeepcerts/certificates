-- Applied 22 December 2026 as the Supabase migration touch_updated_at_on_el_and_fire_certs.
--
-- gas_certs and pat_reports already stamp updated_at on every update (touch_updated_at()); el_certs and fire_certs did not,
-- so an edit made outside the app left updated_at alone and the lists could not see it. Same trigger, same function.
-- No existing row changes. Checked afterwards: both triggers exist and are enabled, and a test update (rolled back on purpose)
-- moved updated_at on both tables.

drop trigger if exists el_certs_updated_at on public.el_certs;
create trigger el_certs_updated_at before update on public.el_certs for each row execute function public.touch_updated_at();

drop trigger if exists fire_certs_updated_at on public.fire_certs;
create trigger fire_certs_updated_at before update on public.fire_certs for each row execute function public.touch_updated_at();
