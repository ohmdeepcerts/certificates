-- AOV (smoke ventilation) certificates in the dashboard and in Renewals & Expiry.
--
-- Applied 23 December 2026 as the Supabase migration "aov_dashboard_overview" (the owner said yes). Checked before and after with
-- read-only queries: the totals, attention counts, forecast, issued per month, renewals, reminders, activity, email counts, the
-- Renewals & Expiry list and the numbers-to-check result for the four existing kinds came out identical; the AOV counts read 0
-- until the first AOV certificate exists. It needs the aov_certs table, which was created first (migration_aov_certs.sql).
--
-- Read-only in effect: it replaces the dashboard's counting rules and changes no certificate. It is the text of
-- migration_dashboard_data.sql (Build 238) with these additions and nothing else:
--   1. cert_overview gets a fifth part for AOV certificates. Issued = the result is one of the six AOV results;
--      unsatisfactory = FAIL or UNSATISFACTORY; next due = the "next service due" date (nextServiceDate), which is
--      the first service due on an installation certificate and the next inspection due on a condition report.
--   2. dashboard_data(): AOV is counted next to PAT, Gas, EL and Fire (totals, forecast, issued per month).
--   3. renewals_list(): AOV certificates are labelled "AOV.1 Certificate", "AOV.2 Certificate" or "AOV.3 Certificate".
--   numbers_to_check() and cert_due need no change: they read cert_overview, so they pick AOV up by themselves.
-- The grants on the views and functions are kept by "create or replace", so they are not repeated here.
--
-- To undo it, run the original migration_dashboard_data.sql sections 2 to 6 again (the same statements without the
-- AOV additions); nothing is lost because none of this stores any data.

-- 1. One row per live certificate, now with AOV as the fifth kind.
create or replace view public.cert_overview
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
where f.deleted_at is null
union all
select 'aov', coalesce(v.cert_type, ''), v.id, v.ref_number, a.addr, v.data->>'engineerName',
       upper(coalesce(nullif(v.outcome, ''), v.data->>'outcome', '')) in ('PASS', 'PASS WITH ADVISORIES', 'FAIL', 'SATISFACTORY', 'OUTSTANDING', 'UNSATISFACTORY'),
       upper(coalesce(nullif(v.outcome, ''), v.data->>'outcome', '')) in ('FAIL', 'UNSATISFACTORY'),
       v.created_at, v.created_at,
       public.cert_parse_date(v.data->>'nextServiceDate'),
       coalesce(nullif(v.test_date, ''), v.data->>'testDate'),
       lower(regexp_replace(coalesce(a.addr, ''), '[^A-Za-z0-9]', '', 'g')),
       0
from public.aov_certs v
cross join lateral (select nullif(btrim(v.premises_address), '') as addr) a
where v.deleted_at is null;

-- 2. Everything the dashboard needs, in one call (AOV added).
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
      from (values ('pat'), ('gas'), ('el'), ('fire'), ('aov')) as ty(type)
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
      select coalesce(jsonb_agg(jsonb_build_object('ym', f.ym, 'pat', f.pat, 'gas', f.gas, 'el', f.el, 'fire', f.fire, 'aov', f.aov) order by f.ym), '[]'::jsonb)
      from (select to_char(due_on, 'YYYY-MM') as ym,
                   count(*) filter (where type = 'pat') as pat,
                   count(*) filter (where type = 'gas') as gas,
                   count(*) filter (where type = 'el') as el,
                   count(*) filter (where type = 'fire') as fire,
                   count(*) filter (where type = 'aov') as aov
            from du where due_on >= v_today and due_on < v_today + 730 group by 1) f
    ),
    'issued_monthly', (
      select jsonb_agg(jsonb_build_object('ym', to_char(m.d, 'YYYY-MM'), 'pat', coalesce(x.pat, 0), 'gas', coalesce(x.gas, 0),
                                          'el', coalesce(x.el, 0), 'fire', coalesce(x.fire, 0), 'aov', coalesce(x.aov, 0)) order by m.d)
      from generate_series(date_trunc('month', v_today::timestamp) - interval '5 months', date_trunc('month', v_today::timestamp), interval '1 month') as m(d)
      left join (select to_char(issued_at at time zone 'Europe/London', 'YYYY-MM') as ym,
                        count(*) filter (where type = 'pat') as pat,
                        count(*) filter (where type = 'gas') as gas,
                        count(*) filter (where type = 'el') as el,
                        count(*) filter (where type = 'fire') as fire,
                        count(*) filter (where type = 'aov') as aov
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

-- 3. The full list behind Renewals & Expiry (AOV label added).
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
             when 'aov' then coalesce(nullif(d.subtype, ''), 'AOV') || ' Certificate'
             else coalesce(nullif(d.subtype, ''), 'FA') || ' Certificate'
           end as label
    from public.cert_due d
  ) r
$fn$;
