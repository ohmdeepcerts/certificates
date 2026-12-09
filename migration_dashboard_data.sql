-- Build 238: dashboard and Renewals numbers, worked out once in the database.
--
-- Read-only. Nothing here changes a certificate. Every view and function runs as the signed-in
-- user (security invoker), so the "active staff only" rule on the certificate tables still
-- decides what each person can count.
--
-- To run it again after a change, first drop the two views and three functions below (they hold
-- no data): drop function public.dashboard_data(integer), public.renewals_list(), public.numbers_to_check();
-- drop view public.cert_due, public.cert_overview;
--
-- The rules, in plain words:
--   * Issued      PAT and gas: status is completed. Emergency lighting and fire alarm: the outcome is
--                 SATISFACTORY or UNSATISFACTORY. Anything else is a draft.
--   * Next due    One date per certificate. PAT: the earliest next-test date of its appliances.
--                 Gas: next_check_date. Emergency lighting: nextTestDate. Fire alarm: nextInspDate.
--                 Both date styles in use (2027-03-27 and 27/03/2027) are read by one function.
--   * Renewed     A certificate is renewed when a newer one of the same kind (and form type) was issued
--                 for the same address on or after 90 days before its due date. Renewed ones no longer
--                 count as due or overdue.
--   * Overdue     Issued, not renewed, due date before today (UK date).
--   * Due soon    Issued, not renewed, due today or within the next 30 days.
--   * Draft waiting   A PAT or gas draft older than 3 days.
--   * Number to check An issued certificate with no number, or a full number used by two or more
--                 certificates of the same kind.

-- 1. One date reader. Anything that is not a real date gives null, never an error.
create or replace function public.cert_parse_date(p text)
returns date
language plpgsql
immutable
parallel safe
set search_path = public, pg_temp
as $fn$
declare
  s text := btrim(coalesce(p, ''));
  y int; m int; d int; r date;
begin
  if s ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then
    y := substring(s from 1 for 4)::int;
    m := substring(s from 6 for 2)::int;
    d := substring(s from 9 for 2)::int;
  elsif s ~ '^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}$' then
    d := split_part(s, '/', 1)::int;
    m := split_part(s, '/', 2)::int;
    y := split_part(s, '/', 3)::int;
  else
    return null;
  end if;
  if y < 2000 or y > 2100 or m < 1 or m > 12 or d < 1 or d > 31 then return null; end if;
  r := make_date(y, m, 1) + (d - 1);
  if extract(month from r)::int <> m then return null; end if;   -- 31/02/2027 is not a date
  return r;
end;
$fn$;

-- 2. One row per live certificate, the same shape for all four kinds.
create view public.cert_overview
with (security_invoker = true) as
select 'pat'::text as type,
       ''::text as subtype,
       p.id,
       p.ref_number,
       a.addr as address,
       p.engineer,
       (p.status = 'completed') as issued,
       false as unsatisfactory,
       p.created_at,
       coalesce(p.completed_at, p.created_at) as issued_at,
       (select min(public.cert_parse_date(coalesce(x->>'nextTest', x->>'next_test')))
          from jsonb_array_elements(case when jsonb_typeof(p.appliances) = 'array' then p.appliances else '[]'::jsonb end) x) as due_on,
       p.test_date as cert_date,
       lower(regexp_replace(coalesce(a.addr, ''), '[^A-Za-z0-9]', '', 'g')) as prop_key,
       case when jsonb_typeof(p.appliances) = 'array' then jsonb_array_length(p.appliances) else 0 end as item_count
from public.pat_reports p
cross join lateral (select nullif(btrim(p.property_address), '') as addr) a
where p.deleted_at is null
union all
select 'gas', '', g.id, g.ref_number, a.addr, g.engineer,
       (g.status = 'completed'), false,
       g.created_at, coalesce(g.completed_at, g.created_at),
       public.cert_parse_date(g.next_check_date),
       g.cert_date,
       lower(regexp_replace(coalesce(a.addr, ''), '[^A-Za-z0-9]', '', 'g')),
       0
from public.gas_certs g
cross join lateral (select nullif(btrim(concat_ws(', ', nullif(btrim(g.install_address), ''), nullif(btrim(g.install_postcode), ''))), '') as addr) a
where g.deleted_at is null
union all
select 'el', coalesce(e.cert_type, ''), e.id, e.ref_number, a.addr, e.data->>'engineerName',
       upper(coalesce(nullif(e.outcome, ''), e.data->>'outcome', '')) in ('SATISFACTORY', 'UNSATISFACTORY'),
       upper(coalesce(nullif(e.outcome, ''), e.data->>'outcome', '')) = 'UNSATISFACTORY',
       e.created_at, e.created_at,
       coalesce(public.cert_parse_date(e.data->>'nextTestDate'), public.cert_parse_date(e.data->>'nextInspDate')),
       coalesce(nullif(e.test_date, ''), e.data->>'testDate'),
       lower(regexp_replace(coalesce(a.addr, ''), '[^A-Za-z0-9]', '', 'g')),
       0
from public.el_certs e
cross join lateral (select coalesce(
         nullif(btrim(concat_ws(', ', nullif(btrim(e.data->>'premAddr1'), ''), nullif(btrim(e.data->>'premAddr2'), ''),
                                      nullif(btrim(e.data->>'premAddr3'), ''), nullif(btrim(e.data->>'premPostcode'), ''))), ''),
         nullif(btrim(e.data->>'premisesAddress'), ''),
         nullif(btrim(e.premises_name), '')) as addr) a
where e.deleted_at is null
union all
select 'fire', coalesce(f.cert_type, ''), f.id, f.ref_number, a.addr, coalesce(f.data->>'engineerName', f.data->>'engineer'),
       upper(coalesce(nullif(f.outcome, ''), f.data->>'outcome', '')) in ('SATISFACTORY', 'UNSATISFACTORY'),
       upper(coalesce(nullif(f.outcome, ''), f.data->>'outcome', '')) = 'UNSATISFACTORY',
       f.created_at, f.created_at,
       public.cert_parse_date(f.data->>'nextInspDate'),
       coalesce(nullif(f.test_date, ''), f.data->>'testDate'),
       lower(regexp_replace(coalesce(a.addr, ''), '[^A-Za-z0-9]', '', 'g')),
       0
from public.fire_certs f
cross join lateral (select nullif(btrim(f.premises_address), '') as addr) a
where f.deleted_at is null;

-- 3. The certificates that still have a renewal to come: issued, dated and not already renewed.
create view public.cert_due
with (security_invoker = true) as
select c.type, c.subtype, c.id, c.ref_number, c.address, c.engineer, c.issued, c.unsatisfactory,
       c.created_at, c.issued_at, c.due_on, c.cert_date, c.prop_key, c.item_count
from (
  select o.*,
         max(o.issued_at) over (partition by o.type, o.subtype, o.prop_key) as latest_issued_at
  from public.cert_overview o
  where o.issued
) c
where c.due_on is not null
  and not (
    c.prop_key <> ''
    and c.latest_issued_at > c.issued_at
    and (c.latest_issued_at at time zone 'Europe/London')::date >= c.due_on - 90
  );

-- 4. Everything the dashboard needs, in one call.
create or replace function public.dashboard_data(p_reminder_days integer default 30)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_rem integer := greatest(coalesce(p_reminder_days, 30), 0);
  v_out jsonb;
begin
  with ov as materialized (select * from public.cert_overview),
       du as materialized (select * from public.cert_due)
  select jsonb_build_object(
    'today', v_today,
    'generated_at', now(),
    'totals', (
      select jsonb_object_agg(ty.type, jsonb_build_object(
               'all', coalesce(t.n_all, 0),
               'issued', coalesce(t.n_issued, 0),
               'drafts', coalesce(t.n_all, 0) - coalesce(t.n_issued, 0),
               'unsatisfactory', coalesce(t.n_unsat, 0),
               'overdue', coalesce(d.n_overdue, 0),
               'due_30', coalesce(d.n_due_30, 0)))
      from (values ('pat'), ('gas'), ('el'), ('fire')) as ty(type)
      left join (select type, count(*) as n_all, count(*) filter (where issued) as n_issued,
                        count(*) filter (where unsatisfactory) as n_unsat
                 from ov group by type) t on t.type = ty.type
      left join (select type, count(*) filter (where due_on < v_today) as n_overdue,
                        count(*) filter (where due_on >= v_today and due_on <= v_today + 30) as n_due_30
                 from du group by type) d on d.type = ty.type
    ),
    'attention', (
      (select jsonb_build_object(
                'overdue', count(*) filter (where due_on < v_today),
                'due_30', count(*) filter (where due_on >= v_today and due_on <= v_today + 30),
                'due_60', count(*) filter (where due_on <= v_today + 60),
                'first_due', min(due_on) filter (where due_on >= v_today),
                'first_due_type', (array_agg(type order by due_on, type) filter (where due_on >= v_today))[1])
         from du)
      || jsonb_build_object(
                'drafts_waiting', (select count(*) from ov where not issued and type in ('pat', 'gas') and created_at < now() - interval '3 days'),
                'numbers_missing', (select count(*) from ov where issued and coalesce(btrim(ref_number), '') = ''),
                'numbers_repeated', (select count(*) from (select 1 from ov where coalesce(btrim(ref_number), '') <> ''
                                                            group by type, lower(btrim(ref_number)) having count(*) > 1) r))
    ),
    'forecast', (
      select coalesce(jsonb_agg(jsonb_build_object('ym', f.ym, 'pat', f.pat, 'gas', f.gas, 'el', f.el, 'fire', f.fire) order by f.ym), '[]'::jsonb)
      from (select to_char(due_on, 'YYYY-MM') as ym,
                   count(*) filter (where type = 'pat') as pat,
                   count(*) filter (where type = 'gas') as gas,
                   count(*) filter (where type = 'el') as el,
                   count(*) filter (where type = 'fire') as fire
            from du where due_on >= v_today and due_on < v_today + 730 group by 1) f
    ),
    'issued_monthly', (
      select jsonb_agg(jsonb_build_object('ym', to_char(m.d, 'YYYY-MM'), 'pat', coalesce(x.pat, 0), 'gas', coalesce(x.gas, 0),
                                          'el', coalesce(x.el, 0), 'fire', coalesce(x.fire, 0)) order by m.d)
      from generate_series(date_trunc('month', v_today::timestamp) - interval '5 months', date_trunc('month', v_today::timestamp), interval '1 month') as m(d)
      left join (select to_char(issued_at at time zone 'Europe/London', 'YYYY-MM') as ym,
                        count(*) filter (where type = 'pat') as pat,
                        count(*) filter (where type = 'gas') as gas,
                        count(*) filter (where type = 'el') as el,
                        count(*) filter (where type = 'fire') as fire
                 from ov where issued group by 1) x on x.ym = to_char(m.d, 'YYYY-MM')
    ),
    'renewals', (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.due, r.type, r.ref), '[]'::jsonb)
      from (select type, id, ref_number as ref, address, due_on as due, (due_on - v_today) as days, (due_on < v_today) as overdue
            from du where due_on <= v_today + 60 order by due_on, type, ref_number limit 6) r
    ),
    'reminders', (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.due, r.type, r.ref), '[]'::jsonb)
      from (select type, id, ref_number as ref, address, due_on as due, (due_on - v_today) as days
            from du where due_on >= v_today and due_on <= v_today + v_rem order by due_on, type, ref_number limit 8) r
    ),
    'reminders_total', (select count(*) from du where due_on >= v_today and due_on <= v_today + v_rem),
    'activity', (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.at desc, r.id), '[]'::jsonb)
      from (
        select a.type, a.id, a.ref_number as ref, a.address, a.engineer, a.at, a.status,
               (em.cert_id is not null) as emailed, em.to_name as emailed_to
        from (select type, id, ref_number, address, engineer,
                     case when issued then issued_at else created_at end as at,
                     case when not issued then 'draft' when unsatisfactory then 'unsat' else 'issued' end as status
              from ov order by case when issued then issued_at else created_at end desc, id limit 8) a
        left join lateral (select e.cert_id, nullif(btrim(e.to_name), '') as to_name
                           from public.email_sends e
                           where e.cert_id = a.id and e.cert_type = a.type
                           order by e.created_at desc limit 1) em on true
      ) r
    ),
    'emails', jsonb_build_object(
      'sent_30d', (select count(*) from public.email_sends where created_at >= now() - interval '30 days' and coalesce(status, 'sent') in ('sent', 'delivered')),
      'failed_30d', (select count(*) from public.email_sends where created_at >= now() - interval '30 days' and coalesce(status, 'sent') not in ('sent', 'delivered'))
    )
  ) into v_out;
  return v_out;
end;
$fn$;

-- 5. The full list behind Renewals & Expiry (every certificate that has a renewal to come).
create or replace function public.renewals_list()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.due, r.type, r.ref), '[]'::jsonb)
  from (
    select d.type, d.id, d.ref_number as ref, d.address, d.engineer, d.cert_date, d.due_on as due,
           (d.due_on - (now() at time zone 'Europe/London')::date) as days,
           (d.due_on < (now() at time zone 'Europe/London')::date) as overdue,
           case d.type
             when 'pat' then d.item_count || ' appliance' || case when d.item_count = 1 then '' else 's' end
             when 'gas' then 'Annual Gas Safety Check'
             when 'el' then coalesce(nullif(d.subtype, ''), 'EL') || ' Certificate'
             else coalesce(nullif(d.subtype, ''), 'FA') || ' Certificate'
           end as label
    from public.cert_due d
  ) r
$fn$;

-- 6. The certificates behind the "Numbers to check" tile.
create or replace function public.numbers_to_check()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.type, x.ref, x.id), '[]'::jsonb)
  from (
    select o.type, o.id, coalesce(btrim(o.ref_number), '') as ref, o.address, o.created_at,
           case when coalesce(btrim(o.ref_number), '') = '' then 'No number' else 'Number used more than once' end as problem
    from public.cert_overview o
    where (o.issued and coalesce(btrim(o.ref_number), '') = '')
       or (coalesce(btrim(o.ref_number), '') <> ''
           and exists (select 1 from public.cert_overview o2
                       where o2.type = o.type and o2.id <> o.id and lower(btrim(o2.ref_number)) = lower(btrim(o.ref_number))))
  ) x
$fn$;

-- 7. Signed-in staff only.
revoke all on function public.cert_parse_date(text) from public, anon;
revoke all on function public.dashboard_data(integer) from public, anon;
revoke all on function public.renewals_list() from public, anon;
revoke all on function public.numbers_to_check() from public, anon;
grant execute on function public.cert_parse_date(text) to authenticated, service_role;
grant execute on function public.dashboard_data(integer) to authenticated, service_role;
grant execute on function public.renewals_list() to authenticated, service_role;
grant execute on function public.numbers_to_check() to authenticated, service_role;
revoke all on public.cert_overview from public, anon;
revoke all on public.cert_due from public, anon;
grant select on public.cert_overview to authenticated, service_role;
grant select on public.cert_due to authenticated, service_role;
