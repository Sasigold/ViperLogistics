\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏89: הרכב מראה איפה הוא (0246).
--
--   89a1 צוות עם `fleet.location_view` (בלי `fleet.view`) · 89a2 צוות בלי
--   המפתח · 89a3 משתמש לקוח שקיבל את המפתח בהענקה אישית (applies_to = staff
--   בלבד, אז ההענקה אינה פותחת דבר).
--
--   * ‏המפתח רשום לצוות בלבד, כבוי כברירת מחדל ומסומן מסוכן.
--   * ‏`fleet_location_targets` — רק עם המפתח; רק רכבים חיים ומקושרים; מסנן
--     לפי מזהים; רכב מחוק יוצא.
--   * ‏מכשיר אחד של הפליט — רכב חי אחד. רכב מחוק משחרר את המכשיר.
-- ===========================================================================

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000089a1', 'fl89-viewer@vl.test'),
  ('00000000-0000-0000-0000-0000000089a2', 'fl89-staff@vl.test'),
  ('00000000-0000-0000-0000-0000000089a3', 'fl89-cust@vl.test');

insert into customers (id, name) values ('10000000-0000-0000-0000-000000000089', 'לקוח 89');

insert into profiles (id, user_id, user_kind, is_admin, full_name) values
  ('20000000-0000-0000-0000-0000000089a1', '00000000-0000-0000-0000-0000000089a1', 'staff', false, 'סדרן 89'),
  ('20000000-0000-0000-0000-0000000089a2', '00000000-0000-0000-0000-0000000089a2', 'staff', false, 'עובד 89');
insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000089a3', '00000000-0000-0000-0000-0000000089a3',
   'customer_user', false, 'לקוח 89', '10000000-0000-0000-0000-000000000089');

insert into user_permission_grants (profile_id, permission_key, allowed) values
  ('20000000-0000-0000-0000-0000000089a1', 'fleet.location_view', true),
  ('20000000-0000-0000-0000-0000000089a3', 'fleet.location_view', true);

insert into vehicles (id, plate_number, name, fleet_device_id) values
  ('e9000000-0000-0000-0000-000000000891', '89-100-01', 'משאית 89', 8901),
  ('e9000000-0000-0000-0000-000000000892', '89-200-02', 'טנדר 89', 8902),
  ('e9000000-0000-0000-0000-000000000893', '89-300-03', 'בלי איתור 89', null);

-- ===== המפתח =====
select t_eq('המפתח: צוות בלבד, כבוי, מסוכן',
  (select applies_to::text || ' ' || default_allowed || ' ' || is_dangerous
     from permission_registry where key = 'fleet.location_view'),
  '{staff} false true');

-- ===== מי שואל =====
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000089a1', false);
set role authenticated;
select t_rows('עם המפתח: שני הרכבים המקושרים, בלי זה שאינו מקושר',
  $q$ select * from fleet_location_targets() where plate_number like '89-%' $q$, 2);
select t_rows('סינון לפי מזהים',
  $q$ select * from fleet_location_targets(array['e9000000-0000-0000-0000-000000000892'::uuid,
                                                  'e9000000-0000-0000-0000-000000000893'::uuid]) $q$, 1);
select t_eq('המכשיר של הטנדר',
  (select fleet_device_id from fleet_location_targets(array['e9000000-0000-0000-0000-000000000892'::uuid])),
  8902);
select t_rows('בלי fleet.view הרכבים עצמם לא נראים — רק מה שהפונקציה עונה',
  $q$ select 1 from vehicles where plate_number like '89-%' $q$, 0);
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000089a2', false);
set role authenticated;
select t_expect_fail('בלי המפתח — אין תשובה', $q$ select * from fleet_location_targets() $q$);
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000089a3', false);
set role authenticated;
select t_expect_fail('לקוח — ההענקה אינה פותחת מפתח של צוות', $q$ select * from fleet_location_targets() $q$);
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- ===== מכשיר אחד, רכב אחד =====
select t_expect_fail('אותו מכשיר לרכב שני',
  $q$ update vehicles set fleet_device_id = 8901 where id = 'e9000000-0000-0000-0000-000000000893' $q$);
select t_expect_fail('מזהה מכשיר שלילי',
  $q$ update vehicles set fleet_device_id = -1 where id = 'e9000000-0000-0000-0000-000000000893' $q$);

update vehicles set deleted_at = now() where id = 'e9000000-0000-0000-0000-000000000891';
select t_expect_ok('רכב מחוק משחרר את המכשיר',
  $q$ update vehicles set fleet_device_id = 8901 where id = 'e9000000-0000-0000-0000-000000000893' $q$);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000089a1', false);
set role authenticated;
select t_eq('הרכב המחוק יצא, המכשיר עבר לרכב החדש',
  (select string_agg(plate_number, ',' order by plate_number) from fleet_location_targets()
    where plate_number like '89-%'),
  '89-200-02,89-300-03');
reset role;
select set_config('request.jwt.claim.sub', '', false);
