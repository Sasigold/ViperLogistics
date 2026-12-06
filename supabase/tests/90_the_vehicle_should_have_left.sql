\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏90: הרכב היה צריך כבר לצאת (0247).
--
--   90a1 מנהל מערכת · 90a2 נהג בשטח (משמרת 09:00) · 90a3 נהג במחסן
--   (מחסן 07:00, שטח 09:00) · 90a4 צוות רגיל (לא מקבל התראות)
--
--   * ‏כבוי כברירת מחדל: אין אף בדיקה.
--   * ‏ההגדרות: רק עם `fleet.settings`, והטווחים נאכפים.
--   * ‏מי ומתי: ההתחלה לפי מחסן/שטח; חלון הבדיקה הראשונה (X דקות לפני עד
--     15 דקות אחרי); "מאז" = ההתחלה פחות נקודת הספירה.
--   * ‏לא זז → התראה אחת למנהלים (לא לצוות רגיל), מעקב, ובסוף "יצא לדרך".
--   * ‏זז בזמן → `ok`, בלי התראה. ‏שעתיים אחרי ההתחלה המעקב נסגר בשקט.
--   * ‏הרישום קריא למנהלים בלבד; הפונקציות של הסריקה — service_role בלבד.
-- ===========================================================================

-- הזרע מעניק הכול ל-authenticated; כאן חוזרים למה שהמיגרציה קבעה.
revoke execute on function fleet_departure_due(timestamptz) from anon, authenticated, public;
revoke execute on function fleet_departure_report(jsonb, timestamptz) from anon, authenticated, public;
revoke execute on function app.fleet_departure_settings() from anon, authenticated, public;
revoke execute on function app.fleet_departure_notify(text, text, text, uuid) from anon, authenticated, public;
revoke execute on function app.fleet_departure_kick() from anon, authenticated, public;
revoke all on fleet_departure_checks from anon, authenticated, public;
grant select on fleet_departure_checks to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000090a1', 'fd90-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000090a2', 'fd90-field@vl.test'),
  ('00000000-0000-0000-0000-0000000090a3', 'fd90-wh@vl.test'),
  ('00000000-0000-0000-0000-0000000090a4', 'fd90-staff@vl.test');

insert into profiles (id, user_id, user_kind, is_admin, full_name) values
  ('20000000-0000-0000-0000-0000000090a1', '00000000-0000-0000-0000-0000000090a1', 'staff', true,  'מנהל 90'),
  ('20000000-0000-0000-0000-0000000090a2', '00000000-0000-0000-0000-0000000090a2', 'staff', false, 'נהג שטח 90'),
  ('20000000-0000-0000-0000-0000000090a3', '00000000-0000-0000-0000-0000000090a3', 'staff', false, 'נהג מחסן 90'),
  ('20000000-0000-0000-0000-0000000090a4', '00000000-0000-0000-0000-0000000090a4', 'staff', false, 'צוות 90');

insert into warehouses (id, name, lat, lng) values
  ('f9000000-0000-0000-0000-000000000090', 'מחסן 90', 32.0, 34.8);

insert into customers (id, name, warehouse_id) values
  ('10000000-0000-0000-0000-000000000090', 'לקוח 90', 'f9000000-0000-0000-0000-000000000090');

insert into events (id, customer_id, event_number, event_date, end_client_name) values
  ('30000000-0000-0000-0000-000000000090', '10000000-0000-0000-0000-000000000090',
   'EV-90', current_date + 1290, 'חתונה 90');

insert into tasks (id, event_id, customer_id, task_type_id, task_date,
                   warehouse_start_time, onsite_start_time, hours_count, travel_hours, status_id, worker_count)
select v.id, '30000000-0000-0000-0000-000000000090', '10000000-0000-0000-0000-000000000090',
       (select id from task_types where code = 'setup' limit 1),
       current_date + 1290, '07:00', '09:00', 4.0, 0,
       (select id from statuses where entity = 'task' and code = 'assigned' and deleted_at is null), 1
from (values ('60000000-0000-0000-0000-0000000090a2'::uuid),
             ('60000000-0000-0000-0000-0000000090a3'::uuid)) v(id);

insert into task_assignments (task_id, profile_id, role, work_site) values
  ('60000000-0000-0000-0000-0000000090a2', '20000000-0000-0000-0000-0000000090a2', 'driver', 'field'),
  ('60000000-0000-0000-0000-0000000090a3', '20000000-0000-0000-0000-0000000090a3', 'driver', 'warehouse');

insert into vehicles (id, plate_number, name, fleet_device_id) values
  ('e9000000-0000-0000-0000-000000000901', '90-100-01', 'משאית 90', 9001),
  ('e9000000-0000-0000-0000-000000000902', '90-200-02', 'טנדר 90', 9002);

insert into vehicle_driver_assignments (vehicle_id, profile_id, driver_name, from_date) values
  ('e9000000-0000-0000-0000-000000000901', '20000000-0000-0000-0000-0000000090a2', 'נהג שטח 90', current_date),
  ('e9000000-0000-0000-0000-000000000902', '20000000-0000-0000-0000-0000000090a3', 'נהג מחסן 90', current_date);

-- רגע ביום של המשימה, בשעון ירושלים
create or replace function pg_temp.at90(p_hhmi text) returns timestamptz language sql as $$
  select ((current_date + 1290) + p_hhmi::time) at time zone 'Asia/Jerusalem'
$$;
create or replace function pg_temp.checks90(p_now timestamptz) returns jsonb language sql as $$
  select coalesce(jsonb_agg(c order by c ->> 'profile_id'), '[]'::jsonb)
    from jsonb_array_elements(fleet_departure_due(p_now) -> 'checks') c
   where c ->> 'profile_id' like '20000000-0000-0000-0000-000000009%'
$$;
create or replace function pg_temp.notes90(p_type text) returns int language sql as $$
  select count(*)::int from notifications
   where type = p_type and title like '%90%'
     and recipient_id = '20000000-0000-0000-0000-0000000090a1'
$$;

-- ===== כבוי =====
select t_eq('הנהג מוצמד לרכב', (select current_driver_id from vehicles
  where id = 'e9000000-0000-0000-0000-000000000902'), '20000000-0000-0000-0000-0000000090a3'::uuid);
select t_eq('כבוי כברירת מחדל — אין בדיקות', jsonb_array_length(pg_temp.checks90(pg_temp.at90('06:35'))), 0);

-- ===== ההגדרות =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000090a4', false);
set role authenticated;
select t_expect_fail('צוות בלי fleet.settings אינו משנה הגדרות',
  $q$ select fleet_departure_settings_save(true, 30, 300, 120) $q$);
select t_expect_fail('צוות אינו מריץ את הסריקה',
  $q$ select fleet_departure_due() $q$);
select t_expect_fail('צוות אינו מדווח תוצאות',
  $q$ select fleet_departure_report('[]'::jsonb) $q$);
select t_expect_fail('אין כתיבה ישירה לרישום',
  $q$ insert into fleet_departure_checks (profile_id, vehicle_id, shift_start, work_site, since, status)
      values ('20000000-0000-0000-0000-0000000090a2', 'e9000000-0000-0000-0000-000000000901',
              now(), 'field', now(), 'ok') $q$);
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000090a1', false);
set role authenticated;
select t_expect_fail('דקות לפני מחוץ לטווח', $q$ select fleet_departure_settings_save(true, 2, 300, 120) $q$);
select t_expect_fail('מרחק מחוץ לטווח', $q$ select fleet_departure_settings_save(true, 30, 10, 120) $q$);
select t_expect_fail('נקודת הספירה אחרי רגע הבדיקה', $q$ select fleet_departure_settings_save(true, 30, 300, 30) $q$);
select t_eq('מנהל מפעיל', (fleet_departure_settings_save(true, 30, 300, 120) ->> 'enabled')::boolean, true);
reset role;

-- ===== מי ומתי =====
select t_eq('06:35: רק נהג המחסן (07:00), שלב ראשון',
  (select string_agg(c ->> 'profile_id' || ' ' || (c ->> 'phase') || ' ' || (c ->> 'work_site'), ',')
     from jsonb_array_elements(pg_temp.checks90(pg_temp.at90('06:35'))) c),
  '20000000-0000-0000-0000-0000000090a3 first warehouse');
select t_eq('"מאז" = שעתיים לפני ההתחלה',
  (pg_temp.checks90(pg_temp.at90('06:35')) -> 0 ->> 'since')::timestamptz, pg_temp.at90('05:00'));
select t_eq('06:25: עוד מוקדם', jsonb_array_length(pg_temp.checks90(pg_temp.at90('06:25'))), 0);
select t_eq('07:20: עברה רבע שעה מההתחלה בלי בדיקה — לא מתחילים באמצע',
  (select count(*)::int from jsonb_array_elements(pg_temp.checks90(pg_temp.at90('07:20'))) c
    where c ->> 'profile_id' like '%90a3'), 0);
select t_eq('08:35: נהג השטח (09:00)',
  (select string_agg(c ->> 'profile_id', ',') from jsonb_array_elements(pg_temp.checks90(pg_temp.at90('08:35'))) c),
  '20000000-0000-0000-0000-0000000090a2');

-- ===== לא זז → התראה =====
select t_eq('דיווח: לא זז',
  (fleet_departure_report(jsonb_build_array(pg_temp.checks90(pg_temp.at90('06:35')) -> 0
     || jsonb_build_object('moved', false, 'reports_since', 12,
                           'last_report_at', pg_temp.at90('06:34'))), pg_temp.at90('06:35')) ->> 'alerts')::int, 1);
select t_eq('התראה אחת למנהל', (select count(*)::int from notifications
  where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000090a1'), 1);
select t_eq('לא לצוות רגיל', (select count(*)::int from notifications
  where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000090a4'), 0);
select t_eq('הכותרת', (select title from notifications
  where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000090a1'),
  'נהג מחסן 90 — הרכב עוד לא יצא');
select t_eq('הגוף: שעה, מחסן, רכב, מאז',
  (select body from notifications
    where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000090a1'),
  'משמרת ב-07:00 — מחסן מחסן 90 · טנדר 90 (90-200-02). בלי תזוזה מאז 05:00.');
select t_eq('הקישור: המשימה בלו״ז',
  (select entity_id from notifications
    where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000090a1'),
  '60000000-0000-0000-0000-0000000090a3'::uuid);

select t_eq('06:40: מעקב, לא בדיקה ראשונה',
  (select string_agg(c ->> 'phase', ',') from jsonb_array_elements(pg_temp.checks90(pg_temp.at90('06:40'))) c),
  'follow');
select t_eq('עדיין לא זז — אין התראה נוספת',
  (fleet_departure_report(jsonb_build_array(pg_temp.checks90(pg_temp.at90('06:40')) -> 0
     || jsonb_build_object('moved', false)), pg_temp.at90('06:40')) ->> 'alerts')::int, 0);
select t_eq('עדיין התראה אחת', pg_temp.notes90('vehicle_not_started'), 1);

select t_eq('זז → "יצא לדרך"',
  (fleet_departure_report(jsonb_build_array(pg_temp.checks90(pg_temp.at90('06:50')) -> 0
     || jsonb_build_object('moved', true, 'first_moved_at', pg_temp.at90('06:47'))),
     pg_temp.at90('06:50')) ->> 'started')::int, 1);
select t_eq('הכותרת והגוף של "יצא לדרך"',
  (select title || ' | ' || body from notifications
    where type = 'vehicle_started' and recipient_id = '20000000-0000-0000-0000-0000000090a1'),
  'נהג מחסן 90 יצא לדרך | טנדר 90 (90-200-02) זז ב-06:47 · המשמרת ב-07:00.');
select t_eq('הסטטוס moved_late', (select status from fleet_departure_checks
  where profile_id = '20000000-0000-0000-0000-0000000090a3'), 'moved_late');
select t_eq('אחרי "יצא לדרך" — אין עוד מעקב', jsonb_array_length(pg_temp.checks90(pg_temp.at90('06:55'))), 0);

-- ===== זז בזמן =====
select t_eq('נהג השטח זז בזמן',
  (fleet_departure_report(jsonb_build_array(pg_temp.checks90(pg_temp.at90('08:35')) -> 0
     || jsonb_build_object('moved', true, 'first_moved_at', pg_temp.at90('08:10'))),
     pg_temp.at90('08:35')) ->> 'ok')::int, 1);
select t_eq('בלי התראה עליו', (select count(*)::int from notifications
  where type like 'vehicle_%' and title like 'נהג שטח 90%'), 0);
select t_eq('כל מנהל פעיל קיבל אותה התראה פעם אחת', (select count(*) = count(distinct recipient_id)
  from notifications where type = 'vehicle_not_started' and title like '%90%'), true);
select t_eq('ולא נבדק שוב', jsonb_array_length(pg_temp.checks90(pg_temp.at90('08:40'))), 0);

-- ===== המעקב נסגר =====
insert into fleet_departure_checks (profile_id, vehicle_id, shift_start, work_site, since, status, alerted_at)
values ('20000000-0000-0000-0000-0000000090a2', 'e9000000-0000-0000-0000-000000000901',
        pg_temp.at90('13:00'), 'field', pg_temp.at90('11:00'), 'alerted', pg_temp.at90('12:30'));
select t_eq('שעתיים אחרי ההתחלה נסגר בשקט',
  (fleet_departure_report('[]'::jsonb, pg_temp.at90('15:00')) ->> 'closed')::int, 1);
select t_eq('never_moved', (select status from fleet_departure_checks
  where shift_start = pg_temp.at90('13:00') and profile_id = '20000000-0000-0000-0000-0000000090a2'), 'never_moved');

-- ===== מי קורא את הרישום =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000090a1', false);
set role authenticated;
select t_rows('מנהל רואה את הרישום',
  $q$ select 1 from fleet_departure_checks where profile_id::text like '20000000-0000-0000-0000-000000009%' $q$, 3);
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000090a4', false);
set role authenticated;
select t_rows('צוות רגיל אינו רואה',
  $q$ select 1 from fleet_departure_checks $q$, 0);
reset role;

-- ===== התזמון =====
select t_eq('הסוגים רשומים למנהלים', (select string_agg(key || ':' || array_to_string(audiences, '/'), ',' order by key)
  from notification_types where key in ('vehicle_not_started', 'vehicle_started')),
  'vehicle_not_started:admin,vehicle_started:admin');
select t_eq('אין כתובת בגוף התזמון',
  (select prosrc !~ 'https?://' from pg_proc where oid = 'app.fleet_departure_kick()'::regprocedure), true);
select t_expect_ok('בלי כתובת התזמון יוצא בשקט', $q$ select app.fleet_departure_kick() $q$);

-- להחזיר לכבוי, כדי לא להשפיע על חבילות אחרות
update app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'fleet.departure_alert';
