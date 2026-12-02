\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏86: ראש הצוות פותח את המשימה ב-ViperFlow (0243).
--
-- החבילה מקימה לקוח, חיבור, קבלן, עובד קבלן, עובד לקוח, חמש דמויות והזמנה
-- משלה. האירוע יושב ב-`current_date + 1130`, מעבר לכל טווח אחר. היא משאירה
-- אחריה אירוע, משימות, קישורים ומשלוחים שאינם מנוקים.
--
--   86a1 עובד     — ראש הצוות של ההקמה.
--   86a2 עובד     — משובץ בהקמה, לא ראש צוות.
--   86a3 משרד     — `events.viperflow_task_link`.
--   86a4 עובד קבלן (‏contractor_user) — ראש הצוות של הפירוק.
--   86a5 מנהל מערכת.
--
--   * ‏**הקליטה** — ‏`field_tasks[].share_url` נשמר לכל משימה; מתחלף, נמחק
--     כשאין קישור או כשהמשימה בוטלה; מעטפה בלי `field_tasks` אינה נוגעת;
--     כתובת שאינה `https://…/share/field/<uuid>` אינה נשמרת.
--   * ‏**מי רואה** — ראש הצוות את המשימה שלו (רק כשפורסמה), המשרד עם המפתח
--     את שתיהן, עובד אחר כלום; אין כתיבה מהדפדפן.
--   * ‏**ראש צוות בשלוש בריכות** — ‏`app.is_task_team_lead` לעובד, לעובד
--     קבלן ולצוות לקוח.
--   * ‏**ההחתמה** — נסגרת באירוע מ-ViperFlow (גם למנהל), פתוחה באירוע אחר.
--   * ‏**הרשאות הרצה** — ‏`app.viperflow_apply_task_link` אינה ל-authenticated.
-- ===========================================================================

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000086a1', 'tl86-lead@vl.test'),
  ('00000000-0000-0000-0000-0000000086a2', 'tl86-worker@vl.test'),
  ('00000000-0000-0000-0000-0000000086a3', 'tl86-office@vl.test'),
  ('00000000-0000-0000-0000-0000000086a4', 'tl86-contractor@vl.test'),
  ('00000000-0000-0000-0000-0000000086a5', 'tl86-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000086a6', 'tl86-crew@vl.test');

insert into customers (id, name) values
  ('10000000-0000-0000-0000-000000000086', 'שיא עיצובים 86'),
  ('10000000-0000-0000-0000-0000000086b0', 'לקוח אחר 86');

insert into contractors (id, name) values
  ('40000000-0000-0000-0000-000000000086', 'קבלן 86');

insert into contractor_workers (id, contractor_id, full_name, phone, id_number) values
  ('50000000-0000-0000-0000-0000000086a4', '40000000-0000-0000-0000-000000000086',
   'ראש צוות קבלן 86', '050-8600004', '086000004');

insert into customer_workers (id, customer_id, full_name) values
  ('cf000000-0000-0000-0000-0000008600a6', '10000000-0000-0000-0000-000000000086', 'צוות לקוח 86');

insert into profiles (id, user_id, user_kind, is_admin, full_name) values
  ('20000000-0000-0000-0000-0000000086a1', '00000000-0000-0000-0000-0000000086a1', 'staff', false, 'ראש צוות 86'),
  ('20000000-0000-0000-0000-0000000086a2', '00000000-0000-0000-0000-0000000086a2', 'staff', false, 'עובד 86'),
  ('20000000-0000-0000-0000-0000000086a3', '00000000-0000-0000-0000-0000000086a3', 'staff', false, 'משרד 86'),
  ('20000000-0000-0000-0000-0000000086a5', '00000000-0000-0000-0000-0000000086a5', 'staff', true,  'מנהל 86');

insert into profiles (id, user_id, user_kind, is_admin, full_name, contractor_id) values
  ('20000000-0000-0000-0000-0000000086a4', '00000000-0000-0000-0000-0000000086a4',
   'contractor_user', false, 'עובד קבלן 86', '40000000-0000-0000-0000-000000000086');
update profiles set contractor_worker_id = '50000000-0000-0000-0000-0000000086a4'
 where id = '20000000-0000-0000-0000-0000000086a4';

insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000086a6', '00000000-0000-0000-0000-0000000086a6',
   'customer_user', false, 'צוות לקוח 86', '10000000-0000-0000-0000-000000000086');
update profiles set customer_worker_id = 'cf000000-0000-0000-0000-0000008600a6'
 where id = '20000000-0000-0000-0000-0000000086a6';

-- שני העובדים בתפקיד "עובד" (0079); המשרד מקבל את המפתח החדש ישירות.
insert into profile_roles (profile_id, role_id)
select p, r.id
  from unnest(array['20000000-0000-0000-0000-0000000086a1'::uuid,
                    '20000000-0000-0000-0000-0000000086a2'::uuid]) p,
       permission_roles r
 where r.key = 'worker';

insert into user_permission_grants (profile_id, permission_key, allowed) values
  ('20000000-0000-0000-0000-0000000086a3', 'events.view', true),
  ('20000000-0000-0000-0000-0000000086a3', 'tasks.view', true),
  ('20000000-0000-0000-0000-0000000086a3', 'board.view', true),
  ('20000000-0000-0000-0000-0000000086a3', 'events.viperflow_task_link', true),
  ('20000000-0000-0000-0000-0000000086a5', 'integrations.manage', true);


\echo '--- 1. המפתח רשום, ל-staff בלבד ---'

select t_eq('events.viperflow_task_link רשום ל-staff, כבוי כברירת מחדל',
  (select array_to_string(applies_to, ',') || ':' || default_allowed
     from permission_registry where key = 'events.viperflow_task_link'),
  'staff:false');

select t_eq('app.viperflow_apply_task_link אינה ל-authenticated',
  (select authenticated from t_pre_seed.function_acl
    where schema = 'app' and name = 'viperflow_apply_task_link'),
  false);

select t_eq('app.is_task_team_lead פתוחה ל-authenticated (הפוליסה קוראת לה)',
  (select authenticated from t_pre_seed.function_acl
    where schema = 'app' and name = 'is_task_team_lead'),
  true);


-- ===== המעטפה: הזמנה מאושרת עם שתי משימות שטח ==============================

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a5', false);
select t_expect_ok('החיבור נפתח',
  $$select viperflow_set_connection('10000000-0000-0000-0000-000000000086',
      'שיא עיצובים 86 — ViperFlow', true)$$);
reset role;
select set_config('request.jwt.claim.sub', '', false);

create temporary table vf86 as
  select id as connection_id from viperflow_connections
   where customer_id = '10000000-0000-0000-0000-000000000086';

-- ‏p_field: מערך `field_tasks` כפי ש-ViperFlow שולח, או null — מעטפה בלי המפתח.
create or replace function t86_ingest(p_evt text, p_hour int, p_field jsonb)
returns text language sql as $$
  select viperflow_ingest(
    jsonb_build_object(
      'id', 'evt_' || md5(p_evt),
      'type', 'order.updated',
      'created_at', to_char(current_date, 'YYYY-MM-DD') || 'T' || lpad(p_hour::text, 2, '0') || ':00:00.000Z',
      'api_version', 'v1',
      'livemode', true,
      'origin', jsonb_build_object('source', 'app'),
      'data', jsonb_build_object(
        'id', '99999999-8686-4444-4444-000000000086',
        'object', 'order',
        'order_number', 'ORD-86-0001',
        'status', 'confirmed',
        'customer_name', 'משפחת קישור',
        'event', jsonb_build_object('date', to_char(current_date + 1130, 'YYYY-MM-DD'),
                                    'location', 'אולם הקישורים'),
        'delivery_date', to_char(current_date + 1129, 'YYYY-MM-DD') || 'T05:00:00.000Z',
        'return_date',   to_char(current_date + 1131, 'YYYY-MM-DD') || 'T07:00:00.000Z',
        'notes', null,
        'totals', jsonb_build_object('order_discount_percent', 0),
        'items', '[]'::jsonb,
        'created_at', to_char(current_date, 'YYYY-MM-DD') || 'T' || lpad(p_hour::text, 2, '0') || ':00:00.000Z',
        'updated_at', to_char(current_date, 'YYYY-MM-DD') || 'T' || lpad(p_hour::text, 2, '0') || ':00:00.000Z')
      || case when p_field is null then '{}'::jsonb
              else jsonb_build_object('field_tasks', p_field) end,
      'previous', null),
    jsonb_build_object('connection_id', (select connection_id from vf86))) ->> 'status';
$$;

create or replace function t86_ft(p_kind text, p_token text, p_status text default 'pending')
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'id', case p_kind when 'setup' then 'f1000000-0000-4000-8000-000000000086'
                      else 'f2000000-0000-4000-8000-000000000086' end,
    'kind', p_kind, 'status', p_status, 'scheduled_date', null,
    'share_url', case when p_token is null then null
                      else 'https://app.viper-flow.co.il/share/field/' || p_token end);
$$;

-- הקישורים של האירוע, כפי שמנהל-על רואה אותם: סוג=סוף הכתובת/סטטוס.
create or replace function t86_links()
returns text language sql stable as $$
  select coalesce(string_agg(kind || '=' || right(url, 4) || '/' || coalesce(field_status, '-'),
                             ',' order by kind), '')
    from viperflow_task_links
   where event_id = (select event_id from viperflow_links
                      where order_id = '99999999-8686-4444-4444-000000000086');
$$;

-- מה שהקורא הנוכחי רואה: רשימת סוגים.
create or replace function t86_visible()
returns text language sql stable as $$
  select coalesce(string_agg(kind, ',' order by kind), '')
    from viperflow_task_links
   where event_id = (select event_id from viperflow_links
                      where order_id = '99999999-8686-4444-4444-000000000086');
$$;
grant execute on function t86_visible() to authenticated;


\echo '--- 2. הקליטה ---'

select t_eq('ההזמנה המאושרת הוחלה',
  t86_ingest('86-birth', 8, jsonb_build_array(
    t86_ft('setup',    'aaaaaaaa-0000-4000-8000-00000000a001'),
    t86_ft('teardown', 'aaaaaaaa-0000-4000-8000-00000000b001'))),
  'processed');

select t_eq('שני קישורים, אחד לכל משימה', t86_links(), 'setup=a001/pending,teardown=b001/pending');

select t_eq('והקישור יושב על משימת ה-Logistics מהסוג הנכון',
  (select string_agg(tt.code || '=' || l.kind, ',' order by tt.code)
     from viperflow_task_links l
     join tasks t on t.id = l.task_id
     join task_types tt on tt.id = t.task_type_id
    where l.event_id = (select event_id from viperflow_links
                         where order_id = '99999999-8686-4444-4444-000000000086')),
  'setup=setup,teardown=teardown');

create temporary table t86 as
  select l.event_id,
         (select task_id from viperflow_task_links x where x.event_id = l.event_id and x.kind = 'setup')    as setup_id,
         (select task_id from viperflow_task_links x where x.event_id = l.event_id and x.kind = 'teardown') as teardown_id
    from viperflow_links l where l.order_id = '99999999-8686-4444-4444-000000000086';
grant select on t86 to authenticated;

select t_eq('הקישור מתחלף (שליחה לעובד חיצוני אחר ב-ViperFlow) — הוחל',
  t86_ingest('86-rotate', 9, jsonb_build_array(
     t86_ft('setup',    'aaaaaaaa-0000-4000-8000-00000000a002', 'in_progress'),
     t86_ft('teardown', 'aaaaaaaa-0000-4000-8000-00000000b001'))), 'processed');
select t_eq('הקישור מתחלף (שליחה לעובד חיצוני אחר ב-ViperFlow)', t86_links(), 'setup=a002/in_progress,teardown=b001/pending');

select t_eq('מעטפה בלי field_tasks (ViperFlow ישן) אינה נוגעת — הוחל',
  t86_ingest('86-old-client', 10, null), 'processed');
select t_eq('מעטפה בלי field_tasks (ViperFlow ישן) אינה נוגעת', t86_links(), 'setup=a002/in_progress,teardown=b001/pending');

select t_eq('קישור שבוטל (שיבוץ משתמש רשום / "בטל קישור") נמחק — הוחל',
  t86_ingest('86-revoke', 11, jsonb_build_array(
     t86_ft('setup',    'aaaaaaaa-0000-4000-8000-00000000a002', 'in_progress'),
     t86_ft('teardown', null))), 'processed');
select t_eq('קישור שבוטל (שיבוץ משתמש רשום / "בטל קישור") נמחק', t86_links(), 'setup=a002/in_progress');

select t_eq('משימה שבוטלה ב-ViperFlow — הקישור נמחק גם אם נשלח — הוחל',
  t86_ingest('86-cancelled-task', 12, jsonb_build_array(
     t86_ft('setup',    'aaaaaaaa-0000-4000-8000-00000000a002', 'cancelled'),
     t86_ft('teardown', 'aaaaaaaa-0000-4000-8000-00000000b003'))), 'processed');
select t_eq('משימה שבוטלה ב-ViperFlow — הקישור נמחק גם אם נשלח', t86_links(), 'teardown=b003/pending');

select t_eq('כתובת שאינה https://…/share/field/<uuid> אינה נשמרת — הוחל',
  t86_ingest('86-bad-url', 13, jsonb_build_array(
     jsonb_build_object('id', 'f1000000-0000-4000-8000-000000000086', 'kind', 'setup',
       'status', 'pending', 'share_url', 'javascript:alert(1)//share/field/aaaaaaaa-0000-4000-8000-00000000a009'),
     t86_ft('teardown', 'aaaaaaaa-0000-4000-8000-00000000b003'))), 'processed');
select t_eq('כתובת שאינה https://…/share/field/<uuid> אינה נשמרת', t86_links(), 'teardown=b003/pending');

select t_eq('ושני הקישורים חוזרים',
  t86_ingest('86-back', 14, jsonb_build_array(
    t86_ft('setup',    'aaaaaaaa-0000-4000-8000-00000000a004'),
    t86_ft('teardown', 'aaaaaaaa-0000-4000-8000-00000000b003'))),
  'processed');
select t_eq('ושני הקישורים חוזרים — בתוכן', t86_links(), 'setup=a004/pending,teardown=b003/pending');


-- ===== הצוות: ראש צוות בהקמה, עובד בהקמה, עובד קבלן ראש צוות בפירוק ======

insert into task_assignments (task_id, profile_id, role, work_site)
select setup_id, '20000000-0000-0000-0000-0000000086a1'::uuid, 'team_lead'::assignment_role, 'field' from t86
union all
select setup_id, '20000000-0000-0000-0000-0000000086a2'::uuid, 'worker'::assignment_role, 'field' from t86;

insert into task_contractor_terms (task_id, contractor_id, price)
select teardown_id, '40000000-0000-0000-0000-000000000086', 500 from t86;
insert into task_contractor_workers (task_id, contractor_worker_id, role, work_site)
select teardown_id, '50000000-0000-0000-0000-0000000086a4', 'team_lead', 'field' from t86;

insert into task_customer_workers (task_id, customer_worker_id, role, work_site)
select teardown_id, 'cf000000-0000-0000-0000-0000008600a6', 'worker', 'field' from t86;

-- טיוטה תחילה: ראשות צוות בטיוטה אינה תפקיד.
update tasks set status_id = (select id from statuses where entity = 'task' and code = 'draft'
                                 and deleted_at is null limit 1)
 where id in (select setup_id from t86 union all select teardown_id from t86);


\echo '--- 3. מי רואה ---'

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a1', false);
select t_eq('ראש הצוות של טיוטה אינו רואה', t86_visible(), '');
reset role;
select set_config('request.jwt.claim.sub', '', false);

update tasks set status_id = (select id from statuses where entity = 'task' and code = 'assigned'
                                 and deleted_at is null limit 1)
 where id in (select setup_id from t86 union all select teardown_id from t86);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a1', false);
select t_eq('ראש הצוות של ההקמה רואה את ההקמה בלבד', t86_visible(), 'setup');
select t_rows('ואינו כותב קישור בעצמו',
  $$update viperflow_task_links set url = 'https://evil.test/share/field/aaaaaaaa-0000-4000-8000-00000000ffff'$$, 0);
select t_expect_fail('ואינו מוסיף קישור',
  $$insert into viperflow_task_links (task_id, event_id, kind, url)
    select teardown_id, event_id, 'teardown',
           'https://evil.test/share/field/aaaaaaaa-0000-4000-8000-00000000ffff' from t86$$);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a2', false);
select t_eq('עובד שאינו ראש צוות אינו רואה', t86_visible(), '');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a3', false);
select t_eq('המשרד עם המפתח רואה את שתיהן', t86_visible(), 'setup,teardown');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a5', false);
select t_eq('מנהל המערכת רואה את שתיהן', t86_visible(), 'setup,teardown');
reset role;
select set_config('request.jwt.claim.sub', '', false);


\echo '--- 4. ראש צוות בשלוש בריכות ---'

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a4', false);
select t_eq('עובד הקבלן ראש הצוות של הפירוק — לא של ההקמה',
  (select app.is_task_team_lead(teardown_id)::text || ',' || app.is_task_team_lead(setup_id)::text from t86),
  'true,false');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a6', false);
select t_eq('צוות הלקוח, כשהוא עובד ולא ראש צוות — לא',
  (select app.is_task_team_lead(teardown_id) from t86), false);
reset role;
select set_config('request.jwt.claim.sub', '', false);

update task_customer_workers set role = 'team_lead'
 where customer_worker_id = 'cf000000-0000-0000-0000-0000008600a6';
delete from task_contractor_workers where contractor_worker_id = '50000000-0000-0000-0000-0000000086a4';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a6', false);
select t_eq('וכשהוא ראש הצוות — כן',
  (select app.is_task_team_lead(teardown_id) from t86), true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a4', false);
select t_eq('ועובד הקבלן שהוצא מהמשימה — כבר לא',
  (select app.is_task_team_lead(teardown_id) from t86), false);
reset role;
select set_config('request.jwt.claim.sub', '', false);


\echo '--- 5. ההחתמה נסגרת באירוע מ-ViperFlow ---'

insert into events (id, customer_id, event_number, event_date, status_id)
values ('30000000-0000-0000-0000-0000000086b0', '10000000-0000-0000-0000-0000000086b0',
        'EV-86-B', current_date + 1130,
        (select id from statuses where entity = 'event' and code = 'pending' and deleted_at is null));

select t_eq('app.event_from_viperflow מבחין בין השניים',
  (select app.event_from_viperflow(event_id)::text from t86) || ','
  || app.event_from_viperflow('30000000-0000-0000-0000-0000000086b0')::text,
  'true,false');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a5', false);
select t_expect_fail('מנהל המערכת אינו מחתים באירוע מ-ViperFlow',
  $$insert into event_signatures (event_id, signer_name, signature_data)
    select event_id, 'לקוח 86', 'data:image/png;base64,AAAA' from t86$$);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a1', false);
select t_expect_fail('גם ראש צוות ההקמה לא',
  $$insert into event_signatures (event_id, signer_name, signature_data)
    select event_id, 'לקוח 86', 'data:image/png;base64,AAAA' from t86$$);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000086a5', false);
select t_expect_ok('ובאירוע של לקוח אחר ההחתמה נשארת',
  $$insert into event_signatures (event_id, signer_name, signature_data)
    values ('30000000-0000-0000-0000-0000000086b0', 'לקוח אחר 86', 'data:image/png;base64,AAAA')$$);
reset role;
select set_config('request.jwt.claim.sub', '', false);
