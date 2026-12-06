-- 0247: הרכב היה צריך כבר לצאת — התראה למנהלים לפני משמרת
--
-- הבקשה (בעל המערכת): **"חצי שעה לפני משמרת של עובד שהוגדר לו רכב עם
-- איתור, אם הרכב שלו לא התחיל נסיעה, נשלחת התראה למנהלים של המערכת."**
-- ובתשובות: ההתחלה — "כל אחד לפי מה שמסומן לו, מחסן או שטח"; "התחיל
-- נסיעה" = "הרכב זז, ושיהיה ניתן להגדרה"; "גם באפליקציה וגם בפוש, וכן" —
-- גם עדכון "יצא לדרך" כשהרכב זז אחרי שנשלחה ההתראה.
--
-- איך זה בנוי (ההמשך של 0246):
--
--   pg_cron כל 5 דקות → app.fleet_departure_kick() → pg_net →
--   פונקציית הקצה fleet-departure-sweep (סוד x-sweep-secret) →
--     1. fleet_departure_due()      — מי צריך בדיקה עכשיו (מהמסד שלנו)
--     2. וייפר פליט /v1/locations/movement — זז / לא זז, בלי מיקום
--     3. fleet_departure_report()   — רישום, והתראה למנהלים
--
--   1. ‏**ההגדרות** — `app_settings['fleet.departure_alert']`: כבוי כברירת
--      מחדל; כמה דקות לפני המשמרת (30), מאיזה מרחק זה "זז" (300 מ׳), ומאיזו
--      נקודה לפני המשמרת סופרים תזוזה (120 דק׳). אין בהן סוד (‏app_settings
--      קריאה לכל מחובר — כלל 9 מדבר על סודות בלבד). נכתבות רק דרך
--      `fleet_departure_settings_save` (‏`fleet.settings`), שמאמת את הטווחים.
--   2. ‏**מי ומתי** — הנהג הקבוע של רכב חי ומקושר (`vehicles.current_driver_id`
--      + `fleet_device_id`, 0089/0246), והמשמרת שלו מ-`app.planned_shifts_many`
--      (0178): התחלה לפי מה שמסומן לו — מחסן או שטח — בדיוק כמו בשעון
--      הנוכחות, ורק משימות משובצות (`assigned`). הבדיקה הראשונה נעשית מרגע
--      ש"X דקות לפני" הגיע ועד 15 דקות אחרי תחילת המשמרת (כדי שהפעלה של
--      התכונה באמצע יום, או סריקה שהתעכבה, לא ישלחו התראה על משמרת שכבר
--      רצה שעות).
--   3. ‏**הרישום** `fleet_departure_checks` — שורה אחת לכל (עובד, רכב, תחילת
--      משמרת): זה מה שמבטיח התראה אחת ולא אחת לכל 5 דקות. סטטוס: `ok` (זז
--      בזמן — אין התראה), `alerted` (לא זז — נשלחה התראה), `moved_late` (זז
--      אחרי ההתראה — נשלח "יצא לדרך"), `never_moved` (לא זז עד שעתיים אחרי
--      תחילת המשמרת — המעקב נסגר בשקט). קריאה למנהלים בלבד; אין כתיבה מהדפדפן.
--      מיקום אינו נשמר: רק כן/לא, מתי זז לראשונה ומתי דיווח לאחרונה.
--   4. ‏**ההתראות** `vehicle_not_started` ו-`vehicle_started` — למנהלי
--      המערכת, באפליקציה ובפוש (ברירת מחדל דולקת לסוג; הפוש הכללי עדיין
--      נשלט ב-`app_settings`). הקישור: המשימה הראשונה של המשמרת בלו״ז, ששם
--      סימן הרכב (0246 שלב 3) פותח את המיקום.
--   5. ‏**התזמון** — `app.fleet_departure_kick` קורא את הכתובת והסוד מ-Vault
--      או מ-GUC דרך `app.server_setting` (0238; **אף כתובת אינה כתובה כאן**),
--      ויוצא בשקט כשהתכונה כבויה, כשאין כתובת או כשאין אף רכב מקושר עם נהג.
--
-- הפונקציות `fleet_departure_due`/`fleet_departure_report` — service_role
-- בלבד (פונקציית הקצה). זרע הבדיקות מעניק הכול ל-authenticated, ולכן חבילה
-- 90 מצהירה שוב על ההסרה.

-- ===== 1. ההגדרות ==========================================================

insert into app_settings (key, value) values
  ('fleet.departure_alert',
   '{"enabled": false, "minutes_before": 30, "min_meters": 300, "lookback_minutes": 120}'::jsonb)
on conflict (key) do nothing;

-- ההגדרות בפועל, עם ברירות מחדל לכל שדה חסר. פנימית.
create or replace function app.fleet_departure_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled',          coalesce((s.value ->> 'enabled')::boolean, false),
    'minutes_before',   coalesce((s.value ->> 'minutes_before')::int, 30),
    'min_meters',       coalesce((s.value ->> 'min_meters')::int, 300),
    'lookback_minutes', coalesce((s.value ->> 'lookback_minutes')::int, 120))
  from (select (select value from app_settings where key = 'fleet.departure_alert') as value) s
$$;

revoke execute on function app.fleet_departure_settings() from anon, authenticated, public;

create or replace function fleet_departure_settings_save(
  p_enabled boolean, p_minutes_before int, p_min_meters int, p_lookback_minutes int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform app.require('fleet.settings');
  if p_enabled is null or p_minutes_before is null or p_min_meters is null or p_lookback_minutes is null then
    raise exception 'כל השדות נדרשים' using errcode = '22023';
  end if;
  if p_minutes_before not between 5 and 180 then
    raise exception 'כמה דקות לפני המשמרת: בין 5 ל-180' using errcode = '22023';
  end if;
  if p_min_meters not between 50 and 5000 then
    raise exception 'מרחק התזוזה: בין 50 ל-5,000 מטר' using errcode = '22023';
  end if;
  -- ‏וייפר פליט עונה על תזוזה עד 12 שעות אחורה, והמעקב נמשך עד שעתיים אחרי
  -- תחילת המשמרת: 480 + 120 = 600 דקות, בתוך הגבול. והנקודה חייבת להיות
  -- לפני רגע הבדיקה, אחרת אין "מאז" לשאול עליו.
  if p_lookback_minutes not between 15 and 480 then
    raise exception 'מאיזו נקודה סופרים תזוזה: בין 15 ל-480 דקות לפני המשמרת' using errcode = '22023';
  end if;
  if p_lookback_minutes < p_minutes_before + 5 then
    raise exception 'הנקודה שממנה סופרים תזוזה צריכה להיות לפחות 5 דקות לפני רגע הבדיקה'
      using errcode = '22023';
  end if;

  insert into app_settings (key, value, updated_at)
  values ('fleet.departure_alert', jsonb_build_object(
            'enabled', p_enabled, 'minutes_before', p_minutes_before,
            'min_meters', p_min_meters, 'lookback_minutes', p_lookback_minutes), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return app.fleet_departure_settings();
end $$;

revoke execute on function fleet_departure_settings_save(boolean, int, int, int) from anon, public;
grant  execute on function fleet_departure_settings_save(boolean, int, int, int) to authenticated;

-- ===== 2. הרישום ===========================================================

create table if not exists fleet_departure_checks (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references profiles(id) on delete cascade,
  vehicle_id      uuid not null references vehicles(id) on delete cascade,
  shift_start     timestamptz not null,
  work_site       text not null check (work_site in ('warehouse', 'field')),
  first_task_id   uuid references tasks(id) on delete set null,
  -- מאיזה רגע נשאלה התזוזה
  since           timestamptz not null,
  status          text not null check (status in ('ok', 'alerted', 'moved_late', 'never_moved')),
  checked_at      timestamptz not null default now(),
  alerted_at      timestamptz,
  first_moved_at  timestamptz,
  last_report_at  timestamptz,
  reports_since   int,
  closed_at       timestamptz,
  unique (profile_id, vehicle_id, shift_start)
);

create index if not exists fleet_departure_checks_open_idx
  on fleet_departure_checks (shift_start) where status = 'alerted';

comment on table fleet_departure_checks is
  'בדיקת יציאה לפני משמרת (0247): שורה לכל עובד+רכב+תחילת משמרת. כן/לא בלבד — לא מיקום.';

alter table fleet_departure_checks enable row level security;
revoke all on fleet_departure_checks from anon, authenticated, public;
grant select on fleet_departure_checks to authenticated;

create policy fleet_departure_checks_read on fleet_departure_checks for select to authenticated
  using ((select app.is_admin()));

-- ===== 3. מי צריך בדיקה עכשיו ===============================================

-- ‏`p_now` לבדיקות בלבד; פונקציית הקצה אינה שולחת אותו.
create or replace function fleet_departure_due(p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_set      jsonb := app.fleet_departure_settings();
  v_before   interval := make_interval(mins => (v_set ->> 'minutes_before')::int);
  v_lookback interval := make_interval(mins => (v_set ->> 'lookback_minutes')::int);
  v_drivers  uuid[];
  v_today    date := (p_now at time zone 'Asia/Jerusalem')::date;
  v_checks   jsonb;
begin
  if not (v_set ->> 'enabled')::boolean then
    return jsonb_build_object('settings', v_set, 'checks', '[]'::jsonb);
  end if;

  select array_agg(distinct v.current_driver_id) into v_drivers
    from vehicles v
   where v.deleted_at is null and v.fleet_device_id is not null and v.current_driver_id is not null;

  if v_drivers is null then
    return jsonb_build_object('settings', v_set, 'checks', '[]'::jsonb);
  end if;

  with linked as (
    select v.id as vehicle_id, v.fleet_device_id, v.current_driver_id as profile_id
      from vehicles v
     where v.deleted_at is null and v.fleet_device_id is not null and v.current_driver_id is not null
  ),
  -- היום ומחר: משמרת מחסן מוקדמת של מחר יכולה להתחיל הערב (0163)
  shifts as (
    select s.profile_id, s.shift_start, s.work_site, s.first_task_id
      from app.planned_shifts_many(v_drivers, v_today, v_today + 1) s
  ),
  -- בדיקה ראשונה: "X דקות לפני" הגיע, ועד 15 דקות אחרי ההתחלה
  firsts as (
    select l.profile_id, l.vehicle_id, l.fleet_device_id, s.shift_start, s.work_site,
           s.first_task_id, least(s.shift_start - v_lookback, p_now - interval '1 minute') as since,
           'first'::text as phase
      from shifts s
      join linked l on l.profile_id = s.profile_id
     where p_now >= s.shift_start - v_before
       and p_now <  s.shift_start + interval '15 minutes'
       and not exists (select 1 from fleet_departure_checks c
                        where c.profile_id = l.profile_id and c.vehicle_id = l.vehicle_id
                          and c.shift_start = s.shift_start)
  ),
  -- מעקב: נשלחה התראה, ועוד לא עברו שעתיים מההתחלה
  follows as (
    select c.profile_id, c.vehicle_id, v.fleet_device_id, c.shift_start, c.work_site,
           c.first_task_id, c.since, 'follow'::text as phase
      from fleet_departure_checks c
      join vehicles v on v.id = c.vehicle_id and v.deleted_at is null and v.fleet_device_id is not null
     where c.status = 'alerted'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'profile_id', x.profile_id, 'vehicle_id', x.vehicle_id,
           'fleet_device_id', x.fleet_device_id, 'shift_start', x.shift_start,
           'work_site', x.work_site, 'first_task_id', x.first_task_id,
           'since', x.since, 'phase', x.phase)
         order by x.shift_start), '[]'::jsonb)
    into v_checks
    from (select * from firsts union all select * from follows) x;

  return jsonb_build_object('settings', v_set, 'checks', v_checks);
end $$;

revoke execute on function fleet_departure_due(timestamptz) from anon, authenticated, public;
grant  execute on function fleet_departure_due(timestamptz) to service_role;

-- ===== 4. ההתראות ==========================================================

select app.register_notification_type('vehicle_not_started', 'הרכב לא יצא לפני משמרת',
  'כמה דקות לפני משמרת של עובד עם רכב מקושר לוייפר פליט, כשהרכב עוד לא זז',
  'רכבים', array['admin'], 'task', 'opt_out', 'off', 'opt_out', 410);

select app.register_notification_type('vehicle_started', 'הרכב יצא לדרך',
  'אחרי התראה שהרכב לא יצא — כשהוא בכל זאת זז',
  'רכבים', array['admin'], 'task', 'opt_out', 'off', 'opt_out', 411);

-- שעה בירושלים, "07:30"
create or replace function app.jlm_hhmi(p timestamptz)
returns text language sql immutable set search_path = public as $$
  select to_char(p at time zone 'Asia/Jerusalem', 'HH24:MI')
$$;

revoke execute on function app.jlm_hhmi(timestamptz) from anon, authenticated, public;

-- התראה לכל מנהל פעיל. פנימית.
create or replace function app.fleet_departure_notify(
  p_type text, p_title text, p_body text, p_task uuid)
returns int language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0;
begin
  for r in
    select id from profiles where is_admin and is_active and deleted_at is null
  loop
    perform app.notify(r.id, p_type, p_title, p_body, 'task', p_task);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function app.fleet_departure_notify(text, text, text, uuid) from anon, authenticated, public;

-- ===== 5. התשובה מוייפר פליט ===============================================

-- ‏`p_results`: מערך של {profile_id, vehicle_id, shift_start, work_site,
-- first_task_id, since, phase, moved, first_moved_at, last_report_at,
-- reports_since}. תשובה שנכשלה בדרך אינה נשלחת לכאן — הסריקה הבאה תנסה שוב.
create or replace function fleet_departure_report(p_results jsonb, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r          jsonb;
  v_profile  uuid;
  v_vehicle  uuid;
  v_start    timestamptz;
  v_moved    boolean;
  v_first    timestamptz;
  v_last     timestamptz;
  v_task     uuid;
  v_site     text;
  v_name     text;
  v_car      text;
  v_where    text;
  v_label    text;
  v_status   text;
  v_row      fleet_departure_checks;
  v_alerts   int := 0;
  v_started  int := 0;
  v_ok       int := 0;
  v_closed   int := 0;
begin
  -- שתי סריקות במקביל לא ישלחו פעמיים
  perform pg_advisory_xact_lock(hashtextextended('fleet_departure_report', 0));

  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb))
  loop
    v_profile := (r ->> 'profile_id')::uuid;
    v_vehicle := (r ->> 'vehicle_id')::uuid;
    v_start   := (r ->> 'shift_start')::timestamptz;
    v_moved   := coalesce((r ->> 'moved')::boolean, false);
    v_first   := nullif(r ->> 'first_moved_at', '')::timestamptz;
    v_last    := nullif(r ->> 'last_report_at', '')::timestamptz;
    v_task    := nullif(r ->> 'first_task_id', '')::uuid;
    v_site    := case when r ->> 'work_site' = 'warehouse' then 'warehouse' else 'field' end;
    continue when v_profile is null or v_vehicle is null or v_start is null;

    select p.full_name into v_name from profiles p where p.id = v_profile;
    select v.name || coalesce(' (' || nullif(v.plate_number, '') || ')', '') into v_car
      from vehicles v where v.id = v_vehicle;

    select * into v_row from fleet_departure_checks
     where profile_id = v_profile and vehicle_id = v_vehicle and shift_start = v_start
       for update;

    if not found then
      -- בדיקה ראשונה
      v_status := case when v_moved then 'ok' else 'alerted' end;
      insert into fleet_departure_checks (
        profile_id, vehicle_id, shift_start, work_site, first_task_id, since, status,
        checked_at, alerted_at, first_moved_at, last_report_at, reports_since)
      values (
        v_profile, v_vehicle, v_start, v_site, v_task,
        coalesce((r ->> 'since')::timestamptz, v_start), v_status,
        p_now, case when v_moved then null else p_now end, v_first, v_last,
        nullif(r ->> 'reports_since', '')::int)
      on conflict (profile_id, vehicle_id, shift_start) do nothing;

      if v_moved then
        v_ok := v_ok + 1;
      else
        if v_site = 'warehouse' then
          select coalesce(' — מחסן ' || wh.name, ' — מחסן') into v_where
            from tasks t left join customers c on c.id = t.customer_id
            left join warehouses wh on wh.id = coalesce(t.warehouse_id, c.warehouse_id)
           where t.id = v_task;
          v_where := coalesce(v_where, ' — מחסן');
        else
          select ' — ' || coalesce(nullif(e.end_client_name, ''), nullif(t.title, ''), cu.name, 'שטח')
            into v_where
            from tasks t left join events e on e.id = t.event_id
            left join customers cu on cu.id = t.customer_id
           where t.id = v_task;
          v_where := coalesce(v_where, '');
        end if;
        v_label := case
          when v_last is null or coalesce(nullif(r ->> 'reports_since', '')::int, 0) = 0
            then 'המכשיר לא דיווח' || coalesce(' מאז ' || app.jlm_hhmi(v_last), '')
                 || ' — אולי כבוי או בלי קליטה.'
          else 'בלי תזוזה מאז ' || app.jlm_hhmi(coalesce((r ->> 'since')::timestamptz, v_start)) || '.'
        end;
        perform app.fleet_departure_notify('vehicle_not_started',
          coalesce(v_name, 'עובד') || ' — הרכב עוד לא יצא',
          'משמרת ב-' || app.jlm_hhmi(v_start) || v_where || ' · ' || coalesce(v_car, 'רכב') || '. ' || v_label,
          v_task);
        v_alerts := v_alerts + 1;
      end if;

    elsif v_row.status = 'alerted' then
      if v_moved then
        update fleet_departure_checks
           set status = 'moved_late', first_moved_at = v_first, last_report_at = v_last,
               checked_at = p_now, closed_at = p_now
         where id = v_row.id;
        perform app.fleet_departure_notify('vehicle_started',
          coalesce(v_name, 'עובד') || ' יצא לדרך',
          coalesce(v_car, 'הרכב') || ' זז ב-' || app.jlm_hhmi(coalesce(v_first, p_now))
            || ' · המשמרת ב-' || app.jlm_hhmi(v_start) || '.',
          v_row.first_task_id);
        v_started := v_started + 1;
      else
        update fleet_departure_checks
           set last_report_at = v_last, checked_at = p_now,
               reports_since = nullif(r ->> 'reports_since', '')::int
         where id = v_row.id;
      end if;
    end if;
  end loop;

  -- המעקב נסגר בשקט שעתיים אחרי תחילת המשמרת
  update fleet_departure_checks
     set status = 'never_moved', closed_at = p_now
   where status = 'alerted' and shift_start + interval '2 hours' <= p_now;
  get diagnostics v_closed = row_count;

  return jsonb_build_object('alerts', v_alerts, 'started', v_started, 'ok', v_ok, 'closed', v_closed);
end $$;

revoke execute on function fleet_departure_report(jsonb, timestamptz) from anon, authenticated, public;
grant  execute on function fleet_departure_report(jsonb, timestamptz) to service_role;

-- ===== 6. התזמון ===========================================================

create or replace function app.fleet_departure_kick()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url    text := app.server_setting('fleet_departure_url');
  v_secret text := app.server_setting('fleet_departure_secret');
begin
  if v_url is null or v_secret is null then return; end if;
  if to_regproc('net.http_post') is null then return; end if;
  if not (app.fleet_departure_settings() ->> 'enabled')::boolean then return; end if;
  if not exists (select 1 from vehicles
                  where deleted_at is null and fleet_device_id is not null
                    and current_driver_id is not null) then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
  using v_url,
        jsonb_build_object('Content-Type', 'application/json', 'x-sweep-secret', v_secret),
        '{}'::jsonb;
exception when others then
  raise notice 'fleet departure kick failed: %', sqlerrm;
end $$;

revoke execute on function app.fleet_departure_kick() from anon, authenticated, public;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('fleet-departure-5min', '*/5 * * * *', 'select app.fleet_departure_kick()');
exception when others then
  raise warning '0247: pg_cron אינו זמין (%) — בדיקת היציאה לא תוזמנה. בשרת: cron.schedule(''fleet-departure-5min'', ''*/5 * * * *'', ''select app.fleet_departure_kick()'').', sqlerrm;
end $$;
