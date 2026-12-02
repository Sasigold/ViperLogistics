\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏87: אישור לביצוע פר משימה, ו"לא מאושר לביצוע" (0244).
--
-- החלון הוא current_date + 1140, מעבר ל-1130 של 86. משאירה אחריה אירועים,
-- משימות והתראות שאינם מנוקים.
--
--   87a1 מנהל מערכת · 87a2 מנהל מערכת שני · 87a3 משתמש ארקו · 87a4 רכז משרד
--   (tasks.edit, לא אדמין) · 87a5 משתמש של לקוח רגיל.
--
--   * ‏**משימה** — אישור אחת אינו מאשר את האירוע; שתיהן כן, והלקוח מקבל
--     "האירוע אושר" פעם אחת. ביטול אישור משימה מוריד את האירוע.
--   * ‏**לא מאושר** — המשימה עוברת לארקו מתויגת, נעלמת מוייפר, ארקו מקבלים
--     `execution_declined`, המנהל השני מקבל "לא אושר לביצוע". האירוע עם
--     שאר המשימות המאושרות נשאר מאושר.
--   * ‏**החזרה** — ארקו מחזירים: ממתינה, האירוע חוזר לוייפר ואינו מאושר,
--     המנהלים מקבלים "ארקו החזירו משימה שלא אושרה".
--   * ‏**האירוע כולו** — אישור / ביטול / לא מאושר; האירוע נעלם מוייפר.
--   * ‏**שמירות** — רק אדמין; לא מאושר רק אצל לקוח שמבצע בעצמו; כתיבה ישירה
--     לעמודה נחסמת; האישור יורד מהמשימות כשעריכת לקוח מורידה אותו מהאירוע;
--     ‏`set_event_approved` הישנה עובדת.
-- ===========================================================================

-- ה-seed מחזיר execute על כל פונקציה ל-authenticated; חוזרים על ה-revoke של 0244.
revoke execute on function app.event_approval_sync(uuid) from authenticated;
revoke execute on function app.event_customer_recipients(uuid) from authenticated;
revoke execute on function app.notify_event_customers(uuid, text, text, text) from authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000087a1', 'ap87-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000087a2', 'ap87-admin2@vl.test'),
  ('00000000-0000-0000-0000-0000000087a3', 'ap87-arko@vl.test'),
  ('00000000-0000-0000-0000-0000000087a4', 'ap87-office@vl.test'),
  ('00000000-0000-0000-0000-0000000087a5', 'ap87-plain@vl.test');

insert into customers (id, name, performed_by_enabled) values
  ('10000000-0000-0000-0000-000000000087', 'ארקו 87', true),
  ('10000000-0000-0000-0000-0000000087b0', 'לקוח רגיל 87', false);

insert into profiles (id, user_id, user_kind, is_admin, full_name) values
  ('20000000-0000-0000-0000-0000000087a1', '00000000-0000-0000-0000-0000000087a1', 'staff', true,  'מנהל 87'),
  ('20000000-0000-0000-0000-0000000087a2', '00000000-0000-0000-0000-0000000087a2', 'staff', true,  'מנהל שני 87'),
  ('20000000-0000-0000-0000-0000000087a4', '00000000-0000-0000-0000-0000000087a4', 'staff', false, 'רכז 87');
insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000087a3', '00000000-0000-0000-0000-0000000087a3',
   'customer_user', false, 'משתמש ארקו 87', '10000000-0000-0000-0000-000000000087'),
  ('20000000-0000-0000-0000-0000000087a5', '00000000-0000-0000-0000-0000000087a5',
   'customer_user', false, 'משתמש רגיל 87', '10000000-0000-0000-0000-0000000087b0');

insert into user_permission_grants (profile_id, permission_key, allowed) values
  ('20000000-0000-0000-0000-0000000087a3', 'events.view', true),
  ('20000000-0000-0000-0000-0000000087a3', 'tasks.view', true),
  ('20000000-0000-0000-0000-0000000087a4', 'events.view', true),
  ('20000000-0000-0000-0000-0000000087a4', 'tasks.view', true),
  ('20000000-0000-0000-0000-0000000087a4', 'tasks.edit', true);

insert into events (id, customer_id, event_number, event_date, end_client_name, status_id) values
  ('30000000-0000-0000-0000-000000000871', '10000000-0000-0000-0000-000000000087',
   'EV-871', current_date + 1140, 'לקוח קצה 871',
   (select id from statuses where entity = 'event' and code = 'planned' and deleted_at is null)),
  ('30000000-0000-0000-0000-000000000872', '10000000-0000-0000-0000-000000000087',
   'EV-872', current_date + 1141, 'לקוח קצה 872',
   (select id from statuses where entity = 'event' and code = 'planned' and deleted_at is null)),
  ('30000000-0000-0000-0000-000000000873', '10000000-0000-0000-0000-0000000087b0',
   'EV-873', current_date + 1142, 'לקוח קצה 873',
   (select id from statuses where entity = 'event' and code = 'planned' and deleted_at is null));

-- מורידים את משימות ברירת המחדל, ומזריעים הקמה ופירוק לכל אירוע.
update tasks set deleted_at = now()
 where event_id in ('30000000-0000-0000-0000-000000000871',
                    '30000000-0000-0000-0000-000000000872',
                    '30000000-0000-0000-0000-000000000873');

insert into tasks (id, event_id, customer_id, task_type_id, task_date, onsite_start_time, hours_count, worker_count, status_id)
select v.id::uuid, v.ev::uuid, v.cu::uuid,
       (select id from task_types where code = v.code limit 1),
       current_date + 1140, v.st::time, 3, 2,
       (select id from statuses where entity = 'task' and code = 'draft' and deleted_at is null)
  from (values
    ('61000000-0000-0000-0000-000000087101', '30000000-0000-0000-0000-000000000871', '10000000-0000-0000-0000-000000000087', 'setup',    '09:00'),
    ('61000000-0000-0000-0000-000000087102', '30000000-0000-0000-0000-000000000871', '10000000-0000-0000-0000-000000000087', 'teardown', '18:00'),
    ('61000000-0000-0000-0000-000000087201', '30000000-0000-0000-0000-000000000872', '10000000-0000-0000-0000-000000000087', 'setup',    '09:00'),
    ('61000000-0000-0000-0000-000000087202', '30000000-0000-0000-0000-000000000872', '10000000-0000-0000-0000-000000000087', 'teardown', '18:00'),
    ('61000000-0000-0000-0000-000000087301', '30000000-0000-0000-0000-000000000873', '10000000-0000-0000-0000-0000000087b0', 'setup',    '09:00'),
    ('61000000-0000-0000-0000-000000087302', '30000000-0000-0000-0000-000000000873', '10000000-0000-0000-0000-0000000087b0', 'teardown', '18:00')
  ) v(id, ev, cu, code, st);

select t_eq('משימה חדשה ממתינה לאישור',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000871'
     and deleted_at is null and approval is null), 2);

\echo '--- שמירות: רק אדמין ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a4', false);
select t_expect_fail('רכז משרד אינו מאשר משימה',
  $$select set_task_approval('61000000-0000-0000-0000-000000087101', 'approved')$$);
select t_expect_fail('ואינו כותב לעמודה ישירות',
  $$update tasks set approval = 'approved' where id = '61000000-0000-0000-0000-000000087101'$$);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a3', false);
select t_expect_fail('גם הלקוח אינו מאשר',
  $$select set_event_approval('30000000-0000-0000-0000-000000000871', 'approved')$$);
reset role;

\echo '--- משימה אחת מאושרת: האירוע עדיין לא ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('אדמין מאשר את ההקמה',
  $$select set_task_approval('61000000-0000-0000-0000-000000087101', 'approved')$$);
reset role;

select t_eq('ההקמה מאושרת',
  (select approval from tasks where id = '61000000-0000-0000-0000-000000087101'), 'approved');
select t_eq('ומי אישר נרשם',
  (select approval_by from tasks where id = '61000000-0000-0000-0000-000000087101'),
  '20000000-0000-0000-0000-0000000087a1'::uuid);
select t_eq('האירוע אינו מאושר כל עוד הפירוק ממתין',
  (select approved_at is null from events where id = '30000000-0000-0000-0000-000000000871'), true);

\echo '--- שתיהן מאושרות: האירוע מאושר, והלקוח מקבל התראה אחת ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('אדמין מאשר את הפירוק',
  $$select set_task_approval('61000000-0000-0000-0000-000000087102', 'approved')$$);
reset role;

select t_eq('האירוע מאושר',
  (select approved_at is not null from events where id = '30000000-0000-0000-0000-000000000871'), true);
select t_eq('ומי אישר — המנהל',
  (select approved_by from events where id = '30000000-0000-0000-0000-000000000871'),
  '20000000-0000-0000-0000-0000000087a1'::uuid);
select t_eq('ארקו קיבלו "האירוע אושר" פעם אחת',
  (select count(*)::int from notifications
    where recipient_id = '20000000-0000-0000-0000-0000000087a3' and type = 'event_approved'
      and entity_id = '30000000-0000-0000-0000-000000000871'), 1);

\echo '--- ביטול אישור של משימה מוריד את האירוע ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('הפירוק חוזר לממתין',
  $$select set_task_approval('61000000-0000-0000-0000-000000087102', null)$$);
reset role;
select t_eq('האירוע אינו מאושר',
  (select approved_at is null from events where id = '30000000-0000-0000-0000-000000000871'), true);
select t_eq('וההקמה נשארת מאושרת',
  (select approval from tasks where id = '61000000-0000-0000-0000-000000087101'), 'approved');

\echo '--- לא מאושר: הפירוק עובר לארקו ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('אדמין לא מאשר את הפירוק',
  $$select set_task_approval('61000000-0000-0000-0000-000000087102', 'declined')$$);
select t_eq('והמשימה נעלמת לו (0139)',
  (select count(*)::int from tasks where id = '61000000-0000-0000-0000-000000087102'), 0);
select t_expect_fail('ואי אפשר לאשר משימה שבביצוע ארקו',
  $$select set_task_approval('61000000-0000-0000-0000-000000087102', 'approved')$$);
reset role;

select t_eq('הפירוק בביצוע ארקו, מתויג "לא מאושר"',
  (select performed_by || '/' || approval from tasks where id = '61000000-0000-0000-0000-000000087102'),
  'arko/declined');
select t_eq('והאירוע מאושר — כל מה שוייפר מבצעת בו מאושר',
  (select approved_at is not null from events where id = '30000000-0000-0000-0000-000000000871'), true);
select t_eq('ארקו קיבלו "לא אושר" שמוביל לאירוע',
  (select count(*)::int from notifications
    where recipient_id = '20000000-0000-0000-0000-0000000087a3' and type = 'execution_declined'
      and entity_type = 'event' and entity_id = '30000000-0000-0000-0000-000000000871'
      and link = '/events/30000000-0000-0000-0000-000000000871'), 1);
select t_eq('המנהל השני קיבל "לא אושר לביצוע — עבר לארקו"',
  (select count(*)::int from notifications
    where recipient_id = '20000000-0000-0000-0000-0000000087a2' and type = 'task_performed_by_changed'
      and entity_id = '61000000-0000-0000-0000-000000087102'
      and title = 'לא אושר לביצוע — עבר לארקו'), 1);
select t_eq('ומי שלא אישר אינו מקבל על עצמו',
  (select count(*)::int from notifications
    where recipient_id = '20000000-0000-0000-0000-0000000087a1' and type = 'task_performed_by_changed'
      and entity_id = '61000000-0000-0000-0000-000000087102'), 0);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a3', false);
select t_eq('ארקו רואים את המשימה ואת התיוג',
  (select approval from tasks where id = '61000000-0000-0000-0000-000000087102'), 'declined');
reset role;

\echo '--- ארקו מחזירים: ממתינה, והאירוע אינו מאושר ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a3', false);
select t_expect_ok('ארקו מחזירים לוייפר',
  $$select set_task_performed_by('61000000-0000-0000-0000-000000087102', 'viper')$$);
reset role;

select t_eq('המשימה חוזרת ממתינה',
  (select performed_by || '/' || coalesce(approval, 'pending')
     from tasks where id = '61000000-0000-0000-0000-000000087102'), 'viper/pending');
select t_eq('והאירוע אינו מאושר',
  (select approved_at is null from events where id = '30000000-0000-0000-0000-000000000871'), true);
select t_eq('המנהלים מקבלים "ארקו החזירו משימה שלא אושרה"',
  (select count(*)::int from notifications
    where type = 'task_performed_by_changed'
      and entity_id = '61000000-0000-0000-0000-000000087102'
      and title = 'ארקו החזירו משימה שלא אושרה'
      and recipient_id in ('20000000-0000-0000-0000-0000000087a1',
                           '20000000-0000-0000-0000-0000000087a2')), 2);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_eq('והיא קופצת חזרה למנהל',
  (select count(*)::int from tasks where id = '61000000-0000-0000-0000-000000087102'), 1);
reset role;

\echo '--- עריכת לקוח מורידה את האישור גם מהמשימות ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('אדמין מאשר את כל האירוע',
  $$select set_event_approval('30000000-0000-0000-0000-000000000871', 'approved')$$);
reset role;
select t_eq('שתי המשימות מאושרות',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000871'
     and deleted_at is null and approval = 'approved'), 2);
select t_eq('והאירוע מאושר',
  (select approved_at is not null from events where id = '30000000-0000-0000-0000-000000000871'), true);

-- מה ש-update_event (0125) ו-tasks_unapprove_event (0115) עושים בעריכת לקוח.
begin;
select app.system_write(true);
update events set approved_at = null, approved_by = null
 where id = '30000000-0000-0000-0000-000000000871';
select app.system_write(false);
commit;
select t_eq('האישור ירד מהמשימות',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000871'
     and deleted_at is null and approval is not null), 0);

\echo '--- set_event_approved הישנה ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('הקריאה הישנה מאשרת',
  $$select set_event_approved('30000000-0000-0000-0000-000000000871', true)$$);
reset role;
select t_eq('ומאשרת את המשימות',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000871'
     and deleted_at is null and approval = 'approved'), 2);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('וביטול שלה',
  $$select set_event_approved('30000000-0000-0000-0000-000000000871', false)$$);
reset role;
select t_eq('מחזיר את המשימות לממתין',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000871'
     and deleted_at is null and approval is not null), 0);
select t_eq('והאירוע אינו מאושר',
  (select approved_at is null from events where id = '30000000-0000-0000-0000-000000000871'), true);

\echo '--- כל האירוע לא מאושר: נעלם מוייפר ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_ok('אדמין לא מאשר את האירוע',
  $$select set_event_approval('30000000-0000-0000-0000-000000000872', 'declined')$$);
select t_eq('האירוע נעלם מהמנהל',
  (select count(*)::int from events where id = '30000000-0000-0000-0000-000000000872'), 0);
reset role;

select t_eq('כל משימותיו אצל ארקו, מתויגות',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000872'
     and deleted_at is null and performed_by = 'arko' and approval = 'declined'), 2);
select t_eq('ארקו קיבלו התראה אחת על האירוע',
  (select count(*)::int from notifications
    where recipient_id = '20000000-0000-0000-0000-0000000087a3' and type = 'execution_declined'
      and entity_id = '30000000-0000-0000-0000-000000000872'), 1);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a4', false);
select t_eq('גם הרכז אינו רואה אותו',
  (select count(*)::int from events where id = '30000000-0000-0000-0000-000000000872'), 0);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a3', false);
select t_expect_ok('ארקו מחזירים משימה אחת',
  $$select set_task_performed_by('61000000-0000-0000-0000-000000087201', 'viper')$$);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_eq('והאירוע חוזר למנהל',
  (select count(*)::int from events where id = '30000000-0000-0000-0000-000000000872'), 1);
select t_eq('עם משימה אחת ממתינה',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000872'
     and deleted_at is null and approval is null), 1);
reset role;

\echo '--- לקוח רגיל: אישור כן, "לא מאושר" לא ---'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000087a1', false);
select t_expect_fail('לא מאושר נדחה אצל לקוח שאינו מבצע בעצמו',
  $$select set_task_approval('61000000-0000-0000-0000-000000087301', 'declined')$$);
select t_expect_fail('גם לכל האירוע',
  $$select set_event_approval('30000000-0000-0000-0000-000000000873', 'declined')$$);
select t_expect_ok('אבל אישור עובד',
  $$select set_event_approval('30000000-0000-0000-0000-000000000873', 'approved')$$);
reset role;
select t_eq('והמשימות בוייפר, מאושרות',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000873'
     and deleted_at is null and performed_by = 'viper' and approval = 'approved'), 2);

\echo '--- משימה חדשה על אירוע מאושר מורידה את האישור ---'
insert into tasks (id, event_id, customer_id, task_type_id, task_date, status_id)
values ('61000000-0000-0000-0000-000000087303', '30000000-0000-0000-0000-000000000873',
        '10000000-0000-0000-0000-0000000087b0',
        (select id from task_types where code = 'setup' limit 1), current_date + 1142,
        (select id from statuses where entity = 'task' and code = 'draft' and deleted_at is null));
select t_eq('האירוע אינו מאושר',
  (select approved_at is null from events where id = '30000000-0000-0000-0000-000000000873'), true);
select t_eq('ושתי המשימות שאושרו נשארות מאושרות',
  (select count(*)::int from tasks where event_id = '30000000-0000-0000-0000-000000000873'
     and deleted_at is null and approval = 'approved'), 2);

\echo '--- הרשאות הרצה ---'
select t_eq('הסנכרון והמפיצים אינם ל-authenticated',
  (select count(*)::int from unnest(array[
     'app.event_approval_sync(uuid)',
     'app.event_customer_recipients(uuid)',
     'app.notify_event_customers(uuid,text,text,text)']) f
   where has_function_privilege('authenticated', f, 'execute')), 0);
select t_eq('ה-RPC-ים כן',
  (select count(*)::int from unnest(array[
     'public.set_task_approval(uuid,text)',
     'public.set_event_approval(uuid,text)']) f
   where has_function_privilege('authenticated', f, 'execute')
     and not has_function_privilege('anon', f, 'execute')), 2);
