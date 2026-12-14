-- The Brevo email key moves out of app_config, which every active staff login can read, into the
-- database vault. Only the send-email server function can read or replace it. Same pattern as the
-- Gemini key (migration_assistant.sql).

-- Step 1: applied 14 December 2026 as the Supabase migration email_key_vault ----------------------------

create or replace function public.email_get_key()
returns text
language sql
stable
security definer
set search_path = public, vault, pg_temp
as $fn$ select decrypted_secret from vault.decrypted_secrets where name = 'brevo_api_key' limit 1 $fn$;

create or replace function public.email_set_key(p_key text)
returns void
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $fn$
declare v_id uuid;
begin
  if coalesce(btrim(p_key), '') = '' then raise exception 'empty key'; end if;
  select id into v_id from vault.secrets where name = 'brevo_api_key';
  if v_id is null then
    perform vault.create_secret(btrim(p_key), 'brevo_api_key', 'Brevo API key used by the send-email function');
  else
    perform vault.update_secret(v_id, btrim(p_key));
  end if;
end;
$fn$;

revoke all on function public.email_get_key() from public, anon, authenticated;
revoke all on function public.email_set_key(text) from public, anon, authenticated;
grant execute on function public.email_get_key() to service_role;
grant execute on function public.email_set_key(text) to service_role;

-- The copy of the key in app_config is deliberately not moved into the vault: on 14 December 2026
-- Brevo rejected it ("Key not found"), and copying it would have stopped email being sent.
