\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏88: עריכת לקוח בפרט של משימה מורידה מאישור את המשימה הזו בלבד (0245).
--
-- החלון הוא current_date + 1150, מעבר ל-1140..1142 של 87. משאירה אחריה
-- אירוע, משימות והתראות שאינם מנוקים.
--
--   88a1 מנהל מערכת · 88a2 משתמש לקוח (events.view + events.edit).
--
-- העריכות רצות כ-superuser עם ה-claim של הלקוח: הטריגרים שואלים "מי כותב"
-- (`app.user_kind()`), וההרשאות לעריכה עצמה נבדקות בחבילות 23/31. עריכות
-- הלו״ז רצות תחת `system_write` (שערי השדות מדלגים עליו), וזו גם הבדיקה
-- שהטריגר של 0245 כבר אינו מדלג עליו — כמו שמירת טופס האירוע.
--
--   * ‏**מהלו״ז** — שעות / עובדים / משאיות של ההקמה: ההקמה ממתינה, הפירוק
--     מאושר, האירוע אינו מאושר. כתיבה חוזרת של אותו ערך אינה מורידה.
--   * ‏**מטופס האירוע** — שעות ההקמה בלבד: רק ההקמה. שמירה בלי שינוי: כלום.
--     הערות / כמות המשאיות של האירוע: כל המשימות.
--   * ‏**המשרד** — עריכה של מנהל אינה מורידה דבר.
-- ===========================================================================

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000088a1', 'ap88-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000088a2', 'ap88-cust@vl.test');

insert into customers (id, name) values
  ('10000000-0000-0000-0000-000000000088', 'לקוח 88');

insert into profiles (id, user_id, user_kind, is_admin, full_name) values
  ('20000000-0000-0000-0000-0000000088a1', '00000000-0000-0000-0000-0000000088a1', 'staff', true, 'מנהל 88');
insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000088a2', '00000000-0000-0000-0000-0000000088a2',
   'customer_user', false, 'לקוח 88', '10000000-0000-0000-0000-000000000088');

insert into user_permission_grants (profile_id, permission_key, allowed) values
  ('20000000-0000-0000-0000-0000000088a2', 'events.view', true),
  ('20000000-0000-0000-0000-0000000088a2', 'events.edit', true);

-- המשרד פותח ללקוח את שדות הלוח (0109) — אחרת הלקוח אינו עורך אותם כלל.
insert into trucks (id, name) values ('e8000000-0000-0000-0000-000000000088', 'משאית 88');

insert into customer_board_fields (customer_id, field_key, state) values
  ('10000000-0000-0000-0000-000000000088', 'hours_count',  'editable'),
  ('10000000-0000-0000-0000-000000000088', 'worker_count', 'editable'),
  ('10000000-0000-0000-0000-000000000088', 'truck',        'editable')
on conflict (customer_id, field_key) do update set state = excluded.state;

insert into events (id, customer_id, event_number, event_date, end_client_name, status_id) values
  ('30000000-0000-0000-0000-000000000088', '10000000-0000-0000-0000-000000000088',
   'EV-88', current_date + 1150, 'לקוח קצה 88',
   (select id from statuses where entity = 'event' and code = 'planned' and deleted_at is null));

-- ההקמה והפירוק שהאירוע נולד איתם (טופס האירוע כותב אליהן).
create temp table t88 as
select t.id, tt.code from tasks t join task_types tt on tt.id = t.task_type_id
 where t.event_id = '30000000-0000-0000-0000-000000000088' and t.deleted_at is null;
grant select on t88 to authenticated;

select t_eq('לאירוע הקמה ופירוק',
  (select string_agg(code, ',' order by code) from t88), 'setup,teardown');

create or replace function t88_approve_all() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a1', true);
  perform set_event_approval('30000000-0000-0000-0000-000000000088', 'approved');
end $$;

create or replace function t88_state() returns text language sql as $$
  select string_agg(t88.code || '=' || coalesce(t.approval, 'pending'), ',' order by t88.code)
         || ' event=' || (select case when approved_at is null then 'no' else 'yes' end
                            from events where id = '30000000-0000-0000-0000-000000000088')
    from t88 join tasks t on t.id = t88.id
$$;

\echo '--- מהלו״ז: שעות ההקמה ---'
select t88_approve_all();
select t_eq('הכול מאושר', t88_state(), 'setup=approved,teardown=approved event=yes');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
begin;
select app.system_write(true);
update tasks set hours_count = coalesce(hours_count, 0) + 2
 where id = (select id from t88 where code = 'setup');
commit;
select set_config('request.jwt.claim.sub', '', false);
select t_eq('רק ההקמה ירדה, והאירוע איתה',
  t88_state(), 'setup=pending,teardown=approved event=no');

\echo '--- מהלו״ז: עובדים ומשאיות של הפירוק ---'
select t88_approve_all();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
begin;
select app.system_write(true);
update tasks set worker_count = worker_count + 1
 where id = (select id from t88 where code = 'teardown');
commit;
select set_config('request.jwt.claim.sub', '', false);
select t_eq('כמות עובדים — רק הפירוק',
  t88_state(), 'setup=approved,teardown=pending event=no');

select t88_approve_all();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
begin;
select app.system_write(true);
update tasks set truck_ids = array['e8000000-0000-0000-0000-000000000088'::uuid]
 where id = (select id from t88 where code = 'teardown');
commit;
select set_config('request.jwt.claim.sub', '', false);
select t_eq('משאיות — רק הפירוק',
  t88_state(), 'setup=approved,teardown=pending event=no');

\echo '--- כתיבה חוזרת של אותו ערך ---'
select t88_approve_all();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
update tasks set hours_count = hours_count, worker_count = worker_count
 where id in (select id from t88);
select set_config('request.jwt.claim.sub', '', false);
select t_eq('אינה מורידה דבר', t88_state(), 'setup=approved,teardown=approved event=yes');

\echo '--- עריכה של המשרד ---'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a1', false);
update tasks set hours_count = coalesce(hours_count, 0) + 1
 where id = (select id from t88 where code = 'setup');
select set_config('request.jwt.claim.sub', '', false);
select t_eq('אינה מורידה את האישור', t88_state(), 'setup=approved,teardown=approved event=yes');

\echo '--- מטופס האירוע: שעות ההקמה בלבד ---'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
select update_event('30000000-0000-0000-0000-000000000088',
  jsonb_build_object('setup_hours_count',
    ((select hours_count from tasks where id = (select id from t88 where code = 'setup')) + 3)::text));
select set_config('request.jwt.claim.sub', '', false);
select t_eq('רק ההקמה ירדה', t88_state(), 'setup=pending,teardown=approved event=no');

\echo '--- מטופס האירוע: שמירה בלי שינוי ---'
select t88_approve_all();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
select update_event('30000000-0000-0000-0000-000000000088',
  jsonb_build_object(
    'setup_hours_count',
      (select hours_count from tasks where id = (select id from t88 where code = 'setup'))::text,
    'teardown_worker_count',
      (select worker_count from tasks where id = (select id from t88 where code = 'teardown'))::text));
select set_config('request.jwt.claim.sub', '', false);
select t_eq('אינה מורידה דבר', t88_state(), 'setup=approved,teardown=approved event=yes');

\echo '--- מטופס האירוע: הערות — כל האירוע ---'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
select update_event('30000000-0000-0000-0000-000000000088',
  jsonb_build_object('notes', 'הערה חדשה 88'));
select set_config('request.jwt.claim.sub', '', false);
select t_eq('כל המשימות ירדו', t88_state(), 'setup=pending,teardown=pending event=no');

\echo '--- מטופס האירוע: כמות המשאיות של האירוע — כל האירוע ---'
select t88_approve_all();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000088a2', false);
select update_event('30000000-0000-0000-0000-000000000088',
  jsonb_build_object('truck_count', '3'));
select set_config('request.jwt.claim.sub', '', false);
select t_eq('כל המשימות ירדו', t88_state(), 'setup=pending,teardown=pending event=no');

drop function t88_approve_all();
drop function t88_state();
