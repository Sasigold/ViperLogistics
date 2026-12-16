\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏94: התראות של מנהלי המערכת מגיעות גם לעובדים נוספים (0251).
--
-- דמויות משלה: 94a1/94a2 שני מנהלי מערכת, 94s1 איש צוות שנבחר, 94s2 איש צוות
-- שלא נבחר, 94c1 משתמש לקוח (שפותח אירוע — event_created). משאירה אחריה
-- התראות ושורה ב-notification_extra_recipients.
-- ===========================================================================

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000094a1', 'n94-admin1@vl.test'),
  ('00000000-0000-0000-0000-0000000094a2', 'n94-admin2@vl.test'),
  ('00000000-0000-0000-0000-0000000094b1', 'n94-staff1@vl.test'),
  ('00000000-0000-0000-0000-0000000094b2', 'n94-staff2@vl.test'),
  ('00000000-0000-0000-0000-0000000094c1', 'n94-customer@vl.test');

insert into customers (id, name) values ('10000000-0000-0000-0000-000000000094', 'לקוח התראות 94');

insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000094a1', '00000000-0000-0000-0000-0000000094a1', 'staff', true,  'מנהל 94א', null),
  ('20000000-0000-0000-0000-0000000094a2', '00000000-0000-0000-0000-0000000094a2', 'staff', true,  'מנהל 94ב', null),
  ('20000000-0000-0000-0000-0000000094b1', '00000000-0000-0000-0000-0000000094b1', 'staff', false, 'צוות 94 נבחר', null),
  ('20000000-0000-0000-0000-0000000094b2', '00000000-0000-0000-0000-0000000094b2', 'staff', false, 'צוות 94 אחר', null),
  ('20000000-0000-0000-0000-0000000094c1', '00000000-0000-0000-0000-0000000094c1', 'customer_user', false, 'לקוח 94',
   '10000000-0000-0000-0000-000000000094');

select '--- 1. הקטלוג ---';

select t_eq('11 סוגים פתוחים לנמענים נוספים',
  (select count(*)::int from notification_types where extra_recipients), 11);
select t_eq('משימות ניהול אינן פתוחות',
  (select extra_recipients from notification_types where key = 'mission_daily_digest'), false);

select '--- 2. מי כותב ---';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000094b2', false);
select t_expect_fail('איש צוות בלי notifications.manage לא מצרף',
  $$select notification_extra_recipient_set('event_created', '20000000-0000-0000-0000-0000000094b2', true)$$);
select t_rows('ולא רואה את הטבלה',
  $$select 1 from notification_extra_recipients$$, 0);
select t_expect_fail('וגם לא כותב אליה ישירות',
  $$insert into notification_extra_recipients (type, profile_id)
    values ('event_created', '20000000-0000-0000-0000-0000000094b2')$$);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000094a1', false);
select t_expect_fail('סוג שאינו פתוח נדחה',
  $$select notification_extra_recipient_set('mission_daily_digest', '20000000-0000-0000-0000-0000000094b1', true)$$);
select t_expect_fail('מנהל מערכת אינו נמען נוסף',
  $$select notification_extra_recipient_set('event_created', '20000000-0000-0000-0000-0000000094a2', true)$$);
select t_expect_fail('משתמש לקוח אינו נמען נוסף',
  $$select notification_extra_recipient_set('event_created', '20000000-0000-0000-0000-0000000094c1', true)$$);
select t_expect_ok('מנהל מערכת מצרף איש צוות',
  $$select notification_extra_recipient_set('event_created', '20000000-0000-0000-0000-0000000094b1', true)$$);
select t_expect_ok('פעם שנייה לא מזיקה',
  $$select notification_extra_recipient_set('event_created', '20000000-0000-0000-0000-0000000094b1', true)$$);
select t_rows('ורואה את השורה',
  $$select 1 from notification_extra_recipients
     where profile_id = '20000000-0000-0000-0000-0000000094b1'$$, 1);
reset role;

select '--- 3. המסירה ---';

-- אירוע שהלקוח פתח (created_by = הלקוח; ההתראה נשענת עליו, 0110): שני
-- המנהלים קוראים ל-app.notify, הנבחר מקבל פעם אחת
select set_config('request.jwt.claim.sub', '', false);
insert into events (id, customer_id, event_date, created_by)
values ('30000000-0000-0000-0000-000000009401', '10000000-0000-0000-0000-000000000094',
        current_date + 1500, '20000000-0000-0000-0000-0000000094c1');

select t_eq('כל מנהל מקבל',
  (select count(*)::int from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009401'
      and recipient_id in ('20000000-0000-0000-0000-0000000094a1', '20000000-0000-0000-0000-0000000094a2')), 2);
select t_eq('הנבחר מקבל פעם אחת בדיוק',
  (select count(*)::int from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009401'
      and recipient_id = '20000000-0000-0000-0000-0000000094b1'), 1);
select t_eq('באותה כותרת כמו המנהלים',
  (select count(distinct title)::int from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009401'), 1);
select t_eq('ומי שלא נבחר — לא',
  (select count(*)::int from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009401'
      and recipient_id = '20000000-0000-0000-0000-0000000094b2'), 0);
select t_eq('ההתראה אינה מושתקת אצלו (כמו מנהל)',
  (select muted from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009401'
      and recipient_id = '20000000-0000-0000-0000-0000000094b1'), false);

select '--- 4. ערוצים כמו המנהלים ---';

insert into notification_policies (audience, type, channel, mode)
values ('admin', 'event_created', 'inapp', 'off')
on conflict (audience, type, channel) do update set mode = excluded.mode;
select t_eq('מדיניות המנהלים חלה על הנבחר',
  app.notification_enabled('20000000-0000-0000-0000-0000000094b1', 'event_created', 'inapp'), false);
select t_eq('הקהל שלו בסוג הזה הוא מנהלים',
  app.notification_audience_for('20000000-0000-0000-0000-0000000094b1', 'event_created'), 'admin');
select t_eq('ובסוג אחר — צוות',
  app.notification_audience_for('20000000-0000-0000-0000-0000000094b1', 'event_updated'), 'staff');
insert into notification_policy_overrides (profile_id, type, channel, mode)
values ('20000000-0000-0000-0000-0000000094b1', 'event_created', 'inapp', 'forced');
select t_eq('חריג אישי גובר',
  app.notification_enabled('20000000-0000-0000-0000-0000000094b1', 'event_created', 'inapp'), true);
delete from notification_policy_overrides where profile_id = '20000000-0000-0000-0000-0000000094b1';
delete from notification_policies where audience = 'admin' and type = 'event_created' and channel = 'inapp';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000094b1', false);
select t_eq('הסוג מופיע במסך ההתראות שלו',
  (select count(*)::int from jsonb_array_elements(my_notification_settings()) e
    where e ->> 'type' = 'event_created'), 1);
reset role;

select '--- 5. הסרה ---';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000094a1', false);
select t_expect_ok('מנהל מסיר',
  $$select notification_extra_recipient_set('event_created', '20000000-0000-0000-0000-0000000094b1', false)$$);
reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into events (id, customer_id, event_date, created_by)
values ('30000000-0000-0000-0000-000000009402', '10000000-0000-0000-0000-000000000094',
        current_date + 1501, '20000000-0000-0000-0000-0000000094c1');

select t_eq('אחרי ההסרה הוא כבר לא מקבל',
  (select count(*)::int from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009402'
      and recipient_id = '20000000-0000-0000-0000-0000000094b1'), 0);
select t_eq('והמנהלים כן',
  (select count(*)::int from notifications
    where type = 'event_created' and entity_id = '30000000-0000-0000-0000-000000009402'
      and recipient_id in ('20000000-0000-0000-0000-0000000094a1', '20000000-0000-0000-0000-0000000094a2')), 2);
