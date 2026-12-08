-- Records are for active staff only. Applied 8 December 2026 as the Supabase migrations
-- lock_records_to_active_staff and lock_cert_pdfs_to_active_staff.
--
-- Rule to keep: any NEW table that holds records needs the same "active_staff_only" policy.

-- "Staff" = signed in AND switched on by an admin
create or replace function public.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active);
$$;

-- A new account starts switched off (Add Staff switches it on)
alter table public.profiles alter column is_active set default false;

-- Only an admin may change role, permissions or on/off state
create or replace function public.guard_profile_access()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.role, new.permissions, new.is_active) is distinct from (old.role, old.permissions, old.is_active)
     and not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and is_active)
  then
    raise exception 'Only an admin can change role, permissions or account status';
  end if;
  return new;
end;
$$;

create trigger guard_profile_access
  before update on public.profiles
  for each row execute function public.guard_profile_access();

-- One extra gate on every data table, on top of the existing rules
do $$
declare t text;
begin
  foreach t in array array[
    'app_config','appliance_templates','audit_events','audit_log','companies',
    'directory_agents','directory_contacts','directory_landlords','directory_properties',
    'el_certs','email_sends','engineers','fire_certs','gas_certs','pat_reports','ref_counters'
  ] loop
    execute format(
      'create policy active_staff_only on public.%I as restrictive for all to anon, authenticated using ((select public.is_active_staff())) with check ((select public.is_active_staff()))', t);
  end loop;
end $$;

alter policy fire_read_all on public.fire_certs to authenticated;
alter policy el_read_all on public.el_certs to authenticated;
drop policy email_sends_select_anon on public.email_sends;

-- These two functions bypass table rules, so they need their own lock
revoke execute on function public.get_cert_last_email(text) from public, anon, authenticated;

create or replace function public.log_app_event(p_event_type text, p_cert_type text default null::text, p_cert_id uuid default null::uuid, p_cert_ref text default null::text, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_active_staff() then
    return;
  end if;
  insert into public.audit_events(user_id,user_email,user_role,event_type,cert_type,cert_id,cert_ref,metadata)
  values(auth.uid(),(select email from auth.users where id=auth.uid() limit 1),
    get_my_role(),p_event_type,p_cert_type,p_cert_id,p_cert_ref,
    p_metadata || jsonb_build_object('source','app'));
end;
$function$;

-- Stored certificate PDFs
create policy cert_pdfs_active_staff_only on storage.objects
as restrictive for all to anon, authenticated
using (bucket_id <> 'cert-pdfs' or (select public.is_active_staff()))
with check (bucket_id <> 'cert-pdfs' or (select public.is_active_staff()));
