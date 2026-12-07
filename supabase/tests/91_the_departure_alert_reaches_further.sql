\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏91: התראת היציאה מגיעה רחוק יותר (0248).
--
--   91a1 מנהל מערכת · 91a2 סדרן (נמען נוסף) · 91a3 צוות רגיל
--   עובד קבלן "מחמוד 91" (בלי משתמש) — הנהג הקבוע של רכב מקושר
--
--   * ‏ההגדרות: נמענים (צוות פעיל בלבד), שעות הסימן בלו״ז (1..24); השמירה
--     הישנה (ארבעה פרמטרים) אינה מוחקת אותם.
--   * ‏עובד קבלן כנהג: הצמדה דרך RPC, הרכב יודע מי הנהג, הרשימה לבחירה.
--   * ‏הבדיקה על עובד הקבלן: מחסן/שטח, התראה אחת — למנהל ולנמען הנוסף, לא
--     לצוות רגיל — ומעקב עד "יצא לדרך".
--   * ‏`fleet_location_targets` מחזירה את עובד הקבלן.
-- ===========================================================================

revoke execute on function fleet_departure_due(timestamptz) from anon, authenticated, public;
revoke execute on function fleet_departure_report(jsonb, timestamptz) from anon, authenticated, public;
revoke execute on function app.fleet_departure_settings() from anon, authenticated, public;
revoke execute on function app.fleet_departure_notify(text, text, text, uuid) from anon, authenticated, public;
revoke execute on function app.contractor_worker_shift_starts(uuid[], date, date) from anon, authenticated, public;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000091a1', 'fd91-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000091a2', 'fd91-dispatch@vl.test'),
  ('00000000-0000-0000-0000-0000000091a3', 'fd91-staff@vl.test');

insert into profiles (id, user_id, user_kind, is_admin, full_name) values
  ('20000000-0000-0000-0000-0000000091a1', '00000000-0000-0000-0000-0000000091a1', 'staff', true,  'מנהל 91'),
  ('20000000-0000-0000-0000-0000000091a2', '00000000-0000-0000-0000-0000000091a2', 'staff', false, 'סדרן 91'),
  ('20000000-0000-0000-0000-0000000091a3', '00000000-0000-0000-0000-0000000091a3', 'staff', false, 'צוות 91');

insert into warehouses (id, name, lat, lng) values
  ('f9100000-0000-0000-0000-000000000091', 'מחסן 91', 32.0, 34.8);
insert into customers (id, name, warehouse_id) values
  ('10000000-0000-0000-0000-000000000091', 'לקוח 91', 'f9100000-0000-0000-0000-000000000091');
insert into contractors (id, name) values
  ('c9100000-0000-0000-0000-000000000091', 'קבלן 91');
insert into contractor_workers (id, contractor_id, full_name) values
  ('c9100000-0000-0000-0000-0000000091c1', 'c9100000-0000-0000-0000-000000000091', 'מחמוד 91');

insert into events (id, customer_id, event_number, event_date, end_client_name) values
  ('30000000-0000-0000-0000-000000000091', '10000000-0000-0000-0000-000000000091',
   'EV-91', current_date + 1310, 'כנס 91');

insert into tasks (id, event_id, customer_id, task_type_id, task_date,
                   warehouse_start_time, onsite_start_time, hours_count, travel_hours, status_id,
                   worker_count, contractor_id)
values ('60000000-0000-0000-0000-0000000091c1', '30000000-0000-0000-0000-000000000091',
        '10000000-0000-0000-0000-000000000091',
        (select id from task_types where code = 'setup' limit 1),
        current_date + 1310, '07:00', '09:00', 4.0, 0,
        (select id from statuses where entity = 'task' and code = 'assigned' and deleted_at is null), 1,
        'c9100000-0000-0000-0000-000000000091');

insert into task_contractor_workers (task_id, contractor_worker_id, role, work_site) values
  ('60000000-0000-0000-0000-0000000091c1', 'c9100000-0000-0000-0000-0000000091c1', 'driver', 'warehouse');

insert into vehicles (id, plate_number, name, fleet_device_id) values
  ('e9100000-0000-0000-0000-000000000911', '91-100-01', 'משאית 91', 9101);

create or replace function pg_temp.at91(p_hhmi text) returns timestamptz language sql as $$
  select ((current_date + 1310) + p_hhmi::time) at time zone 'Asia/Jerusalem'
$$;
create or replace function pg_temp.checks91(p_now timestamptz) returns jsonb language sql as $$
  select coalesce(jsonb_agg(c), '[]'::jsonb)
    from jsonb_array_elements(fleet_departure_due(p_now) -> 'checks') c
   where c ->> 'vehicle_id' = 'e9100000-0000-0000-0000-000000000911'
$$;

-- ===== ההגדרות =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000091a3', false);
set role authenticated;
select t_expect_fail('צוות בלי fleet.settings אינו משנה נמענים',
  $q$ select fleet_departure_settings_save(true, 30, 300, 120,
        array['20000000-0000-0000-0000-0000000091a3'::uuid], 5) $q$);
select t_expect_fail('צוות בלי fleet.drivers_manage אינו מצמיד עובד קבלן',
  $q$ select assign_vehicle_contractor_driver('e9100000-0000-0000-0000-000000000911',
        'c9100000-0000-0000-0000-0000000091c1') $q$);
select t_expect_fail('ואינו רואה את רשימת עובדי הקבלן', $q$ select * from vehicle_driver_candidates() $q$);
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000091a1', false);
set role authenticated;
select t_expect_fail('שעות הסימן מחוץ לטווח',
  $q$ select fleet_departure_settings_save(true, 30, 300, 120, '{}', 30) $q$);
select t_eq('מי שאינו איש צוות פעיל נופל מהרשימה',
  (fleet_departure_settings_save(true, 30, 300, 120,
     array['c9100000-0000-0000-0000-0000000091c1'::uuid], 5) -> 'recipients'), '[]'::jsonb);
select t_eq('מנהל שומר נמען ושעות',
  (select s -> 'recipients' || jsonb_build_array(s -> 'board_hours_before')
     from fleet_departure_settings_save(true, 30, 300, 120,
        array['20000000-0000-0000-0000-0000000091a2'::uuid, '20000000-0000-0000-0000-0000000091a2'::uuid], 6) s),
  '["20000000-0000-0000-0000-0000000091a2", 6]'::jsonb);
select t_eq('השמירה הישנה שומרת את הנמענים ואת השעות',
  (select s -> 'recipients' || jsonb_build_array(s -> 'board_hours_before')
     from fleet_departure_settings_save(true, 30, 300, 120) s),
  '["20000000-0000-0000-0000-0000000091a2", 6]'::jsonb);

-- ===== עובד קבלן כנהג =====
select t_eq('עובד הקבלן ברשימה לבחירה, בלי משתמש',
  (select full_name || ' · ' || contractor_name || ' · ' || has_login::text
     from vehicle_driver_candidates() where contractor_worker_id = 'c9100000-0000-0000-0000-0000000091c1'),
  'מחמוד 91 · קבלן 91 · false');
select t_expect_ok('מנהל מצמיד את עובד הקבלן',
  $q$ select assign_vehicle_contractor_driver('e9100000-0000-0000-0000-000000000911',
        'c9100000-0000-0000-0000-0000000091c1', current_date) $q$);
select t_eq('רשימת המיקומים מחזירה את עובד הקבלן כנהג',
  (select current_contractor_worker_id::text || ' ' || coalesce(current_driver_id::text, '-') || ' ' || current_driver_name
     from fleet_location_targets(array['e9100000-0000-0000-0000-000000000911'::uuid])),
  'c9100000-0000-0000-0000-0000000091c1 - מחמוד 91');
reset role;

update vehicles set current_contractor_worker_id = null, current_driver_name = 'אחר'
 where id = 'e9100000-0000-0000-0000-000000000911';
select t_eq('כתיבה ישירה על הרכב אינה משנה את הנהג (השומר)',
  (select current_contractor_worker_id::text || ' ' || current_driver_name from vehicles
    where id = 'e9100000-0000-0000-0000-000000000911'),
  'c9100000-0000-0000-0000-0000000091c1 מחמוד 91');
select t_expect_fail('הצמדה עם פרופיל וגם עובד קבלן נדחית',
  $q$ insert into vehicle_driver_assignments (vehicle_id, profile_id, contractor_worker_id, from_date, to_date)
      values ('e9100000-0000-0000-0000-000000000911', '20000000-0000-0000-0000-0000000091a3',
              'c9100000-0000-0000-0000-0000000091c1', current_date - 10, current_date - 9) $q$);

-- ===== הבדיקה על עובד הקבלן =====
select t_eq('06:35: מחמוד, מחסן (07:00), שלב ראשון',
  (select string_agg(coalesce(c ->> 'contractor_worker_id', '-') || ' ' || coalesce(c ->> 'profile_id', '-')
                     || ' ' || (c ->> 'phase') || ' ' || (c ->> 'work_site'), ',')
     from jsonb_array_elements(pg_temp.checks91(pg_temp.at91('06:35'))) c),
  'c9100000-0000-0000-0000-0000000091c1 - first warehouse');
select t_eq('06:25: עוד מוקדם', jsonb_array_length(pg_temp.checks91(pg_temp.at91('06:25'))), 0);

select t_eq('דיווח: לא זז',
  (fleet_departure_report(jsonb_build_array(pg_temp.checks91(pg_temp.at91('06:35')) -> 0
     || jsonb_build_object('moved', false, 'reports_since', 5,
                           'last_report_at', pg_temp.at91('06:30'))), pg_temp.at91('06:35')) ->> 'alerts')::int, 1);
select t_eq('הכותרת בשם עובד הקבלן', (select title from notifications
  where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000091a1'),
  'מחמוד 91 — הרכב עוד לא יצא');
select t_eq('הנמען הנוסף קיבל', (select count(*)::int from notifications
  where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000091a2'), 1);
select t_eq('צוות רגיל לא קיבל', (select count(*)::int from notifications
  where type = 'vehicle_not_started' and recipient_id = '20000000-0000-0000-0000-0000000091a3'), 0);
select t_eq('הרישום על עובד הקבלן', (select status || ' ' || coalesce(profile_id::text, '-')
  from fleet_departure_checks where contractor_worker_id = 'c9100000-0000-0000-0000-0000000091c1'),
  'alerted -');

select t_eq('06:40: מעקב',
  (select string_agg(c ->> 'phase', ',') from jsonb_array_elements(pg_temp.checks91(pg_temp.at91('06:40'))) c),
  'follow');
select t_eq('זז → "יצא לדרך"',
  (fleet_departure_report(jsonb_build_array(pg_temp.checks91(pg_temp.at91('06:50')) -> 0
     || jsonb_build_object('moved', true, 'first_moved_at', pg_temp.at91('06:46'))),
     pg_temp.at91('06:50')) ->> 'started')::int, 1);
select t_eq('"יצא לדרך" גם לנמען הנוסף', (select count(*)::int from notifications
  where type = 'vehicle_started' and recipient_id = '20000000-0000-0000-0000-0000000091a2'), 1);
select t_eq('אין עוד מעקב', jsonb_array_length(pg_temp.checks91(pg_temp.at91('06:55'))), 0);

update app_settings set value = jsonb_set(jsonb_set(value, '{enabled}', 'false'), '{recipients}', '[]')
 where key = 'fleet.departure_alert';
