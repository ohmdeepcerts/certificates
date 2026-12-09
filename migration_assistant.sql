-- Build 240: the dashboard assistant, database side.
--
-- 1. rule_notes      checked notes about the rules; only approved ones are ever shown to staff
-- 2. assistant_log   every question, what it cost and whether it was answered
-- 3. assistant_*     fixed, read-only lookups the assistant is allowed to use (it cannot write its own queries)
-- 4. the Gemini key  kept in the database vault, readable only by the server function, never by a browser
-- 5. settings        switched off until an admin turns it on and confirms the key is on a paid plan
--
-- Nothing here changes a certificate. Every lookup runs as the signed-in user, so the "active staff only"
-- rule still decides what each person can see.

-- 1. Checked notes -----------------------------------------------------------------------------
create table if not exists public.rule_notes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  body text not null,
  source text not null,
  edition text,
  topic text,
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  drafted_by text,
  reviewed_by text,
  reviewed_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.rule_notes enable row level security;
create policy active_staff_only on public.rule_notes as restrictive for all
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
create policy rule_notes_read on public.rule_notes for select
  using (status = 'approved' or public.is_admin(auth.uid()));
create policy rule_notes_admin_write on public.rule_notes for all
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));
revoke all on public.rule_notes from anon;

-- 2. Usage log (written only by the server function) ---------------------------------------------
create table if not exists public.assistant_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  route text not null,             -- ask | web | scan | rewrite | test
  question text,
  outcome text not null,           -- answered | no_note | not_covered | blocked | limit | off | error
  tools text[],
  model text,
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  searches integer not null default 0,
  cost_usd numeric(10, 5) not null default 0,
  ms integer,
  detail text,
  feedback text check (feedback in ('yes', 'no')),
  feedback_at timestamptz
);
alter table public.assistant_log enable row level security;
create policy active_staff_only on public.assistant_log as restrictive for all
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
create policy assistant_log_admin_read on public.assistant_log for select
  using (public.is_admin(auth.uid()));
revoke all on public.assistant_log from anon;
revoke insert, update, delete on public.assistant_log from authenticated;
create index if not exists assistant_log_user_day on public.assistant_log (user_id, created_at desc);
create index if not exists assistant_log_created on public.assistant_log (created_at desc);

-- 3. Fixed, read-only lookups --------------------------------------------------------------------
create or replace function public.assistant_counts()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object(
    'as_of', (now() at time zone 'Europe/London')::date,
    'kinds', (select coalesce(jsonb_object_agg(k.type, jsonb_build_object(
                        'total', coalesce(t.n, 0), 'issued', coalesce(t.i, 0),
                        'drafts', coalesce(t.n, 0) - coalesce(t.i, 0), 'unsatisfactory', coalesce(t.u, 0))), '{}'::jsonb)
              from (values ('pat'), ('gas'), ('el'), ('fire')) k(type)
              left join (select type, count(*) as n, count(*) filter (where issued) as i, count(*) filter (where unsatisfactory) as u
                         from public.cert_overview group by type) t on t.type = k.type),
    'all', (select jsonb_build_object('total', count(*), 'issued', count(*) filter (where issued), 'drafts', count(*) filter (where not issued))
            from public.cert_overview)
  )
$fn$;

create or replace function public.assistant_due(p_from date, p_to date, p_kind text default null, p_limit integer default 15)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  with d as (
    select type, ref_number, address, due_on, (due_on < (now() at time zone 'Europe/London')::date) as overdue
    from public.cert_due
    where due_on between p_from and p_to and (p_kind is null or type = p_kind)
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'kind', p_kind,
    'total', (select count(*) from d),
    'by_kind', (select coalesce(jsonb_object_agg(type, n), '{}'::jsonb) from (select type, count(*) as n from d group by type) x),
    'shown', (select coalesce(jsonb_agg(jsonb_build_object('kind', type, 'ref', ref_number, 'address', address, 'due', due_on, 'overdue', overdue)
                                        order by due_on, type, ref_number), '[]'::jsonb)
              from (select * from d order by due_on, type, ref_number limit least(greatest(coalesce(p_limit, 15), 1), 25)) s)
  )
$fn$;

create or replace function public.assistant_overdue(p_kind text default null, p_limit integer default 15)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  select public.assistant_due(date '2000-01-01', (now() at time zone 'Europe/London')::date - 1, p_kind, p_limit) - 'from'
$fn$;

create or replace function public.assistant_issued(p_from date, p_to date, p_kind text default null, p_limit integer default 10)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  with d as (
    select type, ref_number, address, (issued_at at time zone 'Europe/London')::date as issued_on
    from public.cert_overview
    where issued and (issued_at at time zone 'Europe/London')::date between p_from and p_to and (p_kind is null or type = p_kind)
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'kind', p_kind,
    'total', (select count(*) from d),
    'by_kind', (select coalesce(jsonb_object_agg(type, n), '{}'::jsonb) from (select type, count(*) as n from d group by type) x),
    'shown', (select coalesce(jsonb_agg(jsonb_build_object('kind', type, 'ref', ref_number, 'address', address, 'issued', issued_on)
                                        order by issued_on desc, type, ref_number), '[]'::jsonb)
              from (select * from d order by issued_on desc, type, ref_number limit least(greatest(coalesce(p_limit, 10), 1), 25)) s)
  )
$fn$;

create or replace function public.assistant_drafts(p_kind text default null, p_older_than_days integer default 0, p_limit integer default 15)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  with d as (
    select type, address, (created_at at time zone 'Europe/London')::date as started_on
    from public.cert_overview
    where not issued and (p_kind is null or type = p_kind)
      and created_at < now() - make_interval(days => greatest(coalesce(p_older_than_days, 0), 0))
  )
  select jsonb_build_object(
    'older_than_days', greatest(coalesce(p_older_than_days, 0), 0), 'kind', p_kind,
    'total', (select count(*) from d),
    'by_kind', (select coalesce(jsonb_object_agg(type, n), '{}'::jsonb) from (select type, count(*) as n from d group by type) x),
    'shown', (select coalesce(jsonb_agg(jsonb_build_object('kind', type, 'address', address, 'started', started_on)
                                        order by started_on, type), '[]'::jsonb)
              from (select * from d order by started_on, type limit least(greatest(coalesce(p_limit, 15), 1), 25)) s)
  )
$fn$;

create or replace function public.assistant_find(p_text text, p_kind text default null, p_limit integer default 8)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  with q as (select translate(lower(btrim(coalesce(p_text, ''))), '%_', '') as t),
  d as (
    select o.type, o.ref_number, o.address, o.issued, o.unsatisfactory, o.due_on,
           (case when o.issued then (o.issued_at at time zone 'Europe/London')::date else (o.created_at at time zone 'Europe/London')::date end) as on_date
    from public.cert_overview o, q
    where length(q.t) >= 3 and (p_kind is null or o.type = p_kind)
      and (lower(coalesce(o.address, '')) like '%' || q.t || '%' or lower(coalesce(o.ref_number, '')) like '%' || q.t || '%')
  )
  select jsonb_build_object(
    'text', (select t from q), 'kind', p_kind,
    'total', (select count(*) from d),
    'shown', (select coalesce(jsonb_agg(jsonb_build_object('kind', type, 'ref', ref_number, 'address', address,
                                         'status', case when not issued then 'draft' when unsatisfactory then 'unsatisfactory' else 'issued' end,
                                         'date', on_date, 'next_due', due_on)
                                        order by on_date desc, type), '[]'::jsonb)
              from (select * from d order by on_date desc, type limit least(greatest(coalesce(p_limit, 8), 1), 15)) s)
  )
$fn$;

create or replace function public.assistant_numbers()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object(
    'total', jsonb_array_length(public.numbers_to_check()),
    'shown', (select coalesce(jsonb_agg(jsonb_build_object('kind', r->>'type', 'ref', r->>'ref', 'address', r->>'address', 'problem', r->>'problem')), '[]'::jsonb)
              from (select r from jsonb_array_elements(public.numbers_to_check()) r limit 15) s)
  )
$fn$;

create or replace function public.assistant_rule_notes(p_query text, p_limit integer default 3)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  with words as (
    select distinct w
    from unnest(string_to_array(lower(regexp_replace(coalesce(p_query, ''), '[^a-zA-Z0-9]+', ' ', 'g')), ' ')) w
    where length(w) >= 3 and w not in ('the', 'and', 'for', 'how', 'what', 'when', 'does', 'must', 'should', 'have', 'has', 'are', 'that', 'this', 'with', 'from', 'into', 'about', 'which', 'who', 'can', 'will', 'not', 'any', 'you', 'our', 'your')
  ),
  scored as (
    select n.*, (select count(*) from words where lower(n.title || ' ' || n.body || ' ' || coalesce(n.topic, '') || ' ' || n.source) like '%' || w || '%') as score
    from public.rule_notes n where n.status = 'approved'
  )
  select jsonb_build_object(
    'total', (select count(*) from scored where score >= 2),
    'shown', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'title', title, 'body', body, 'source', source, 'edition', edition,
                                         'reviewed_by', reviewed_by, 'reviewed_at', reviewed_at) order by score desc, code), '[]'::jsonb)
              from (select * from scored where score >= 2 order by score desc, code limit least(greatest(coalesce(p_limit, 3), 1), 5)) s)
  )
$fn$;

-- Usage for one person and for the month (the server function uses this for its daily limits and monthly cap)
create or replace function public.assistant_usage(p_user uuid)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object(
    'user_asks_today', (select count(*) from public.assistant_log where user_id = p_user and route = 'ask' and outcome <> 'limit'
                        and created_at >= (date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'user_web_today', (select count(*) from public.assistant_log where user_id = p_user and route = 'web' and outcome <> 'limit'
                       and created_at >= (date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'user_other_today', (select count(*) from public.assistant_log where user_id = p_user and route in ('scan', 'rewrite') and outcome <> 'limit'
                         and created_at >= (date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'month_cost_usd', (select coalesce(sum(cost_usd), 0) from public.assistant_log
                       where created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'month_asks', (select count(*) from public.assistant_log where route = 'ask' and outcome <> 'limit'
                   and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'month_web', (select count(*) from public.assistant_log where route = 'web' and outcome <> 'limit'
                  and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'month_other', (select count(*) from public.assistant_log where route in ('scan', 'rewrite') and outcome <> 'limit'
                    and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'month_yes', (select count(*) from public.assistant_log where feedback = 'yes'
                  and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London')),
    'month_no', (select count(*) from public.assistant_log where feedback = 'no'
                 and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London'))
  )
$fn$;

-- 4. The Gemini key: in the vault, readable only by the server function --------------------------------
create or replace function public.assistant_get_key()
returns text
language sql
stable
security definer
set search_path = public, vault, pg_temp
as $fn$ select decrypted_secret from vault.decrypted_secrets where name = 'gemini_api_key' limit 1 $fn$;

create or replace function public.assistant_has_key()
returns boolean
language sql
stable
security definer
set search_path = public, vault, pg_temp
as $fn$ select exists (select 1 from vault.secrets where name = 'gemini_api_key') $fn$;

create or replace function public.assistant_set_key(p_key text)
returns void
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $fn$
declare v_id uuid;
begin
  if coalesce(btrim(p_key), '') = '' then raise exception 'empty key'; end if;
  select id into v_id from vault.secrets where name = 'gemini_api_key';
  if v_id is null then
    perform vault.create_secret(btrim(p_key), 'gemini_api_key', 'Gemini API key used by the assistant function');
  else
    perform vault.update_secret(v_id, btrim(p_key));
  end if;
end;
$fn$;

-- Take over the key that is stored in Settings today (the value is copied inside the database, never shown)
do $do$
begin
  if not exists (select 1 from vault.secrets where name = 'gemini_api_key')
     and exists (select 1 from public.app_config where key = 'gemini_key' and coalesce(btrim(value), '') <> '') then
    perform vault.create_secret((select btrim(value) from public.app_config where key = 'gemini_key'), 'gemini_api_key', 'Gemini API key used by the assistant function');
  end if;
end
$do$;

-- 5. Settings (off until an admin turns it on) --------------------------------------------------------
insert into public.app_config (key, value) values
  ('assistant_enabled', 'off'),
  ('assistant_paid_confirmed', 'no'),
  ('assistant_daily_limit', '40'),
  ('assistant_web_daily_limit', '10'),
  ('assistant_monthly_cap_usd', '25'),
  ('assistant_model_router', 'gemini-3.5-flash-lite'),
  ('assistant_model_writer', 'gemini-3.8-flash')
on conflict (key) do nothing;

-- Who may call what ------------------------------------------------------------------------------
revoke all on function public.assistant_counts() from public, anon;
revoke all on function public.assistant_due(date, date, text, integer) from public, anon;
revoke all on function public.assistant_overdue(text, integer) from public, anon;
revoke all on function public.assistant_issued(date, date, text, integer) from public, anon;
revoke all on function public.assistant_drafts(text, integer, integer) from public, anon;
revoke all on function public.assistant_find(text, text, integer) from public, anon;
revoke all on function public.assistant_numbers() from public, anon;
revoke all on function public.assistant_rule_notes(text, integer) from public, anon;
grant execute on function public.assistant_counts() to authenticated, service_role;
grant execute on function public.assistant_due(date, date, text, integer) to authenticated, service_role;
grant execute on function public.assistant_overdue(text, integer) to authenticated, service_role;
grant execute on function public.assistant_issued(date, date, text, integer) to authenticated, service_role;
grant execute on function public.assistant_drafts(text, integer, integer) to authenticated, service_role;
grant execute on function public.assistant_find(text, text, integer) to authenticated, service_role;
grant execute on function public.assistant_numbers() to authenticated, service_role;
grant execute on function public.assistant_rule_notes(text, integer) to authenticated, service_role;
revoke all on function public.assistant_usage(uuid) from public, anon, authenticated;
revoke all on function public.assistant_get_key() from public, anon, authenticated;
revoke all on function public.assistant_has_key() from public, anon, authenticated;
revoke all on function public.assistant_set_key(text) from public, anon, authenticated;
grant execute on function public.assistant_usage(uuid) to service_role;
grant execute on function public.assistant_get_key() to service_role;
grant execute on function public.assistant_has_key() to service_role;
grant execute on function public.assistant_set_key(text) to service_role;
