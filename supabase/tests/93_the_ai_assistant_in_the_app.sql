\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏93: עוזר ה-AI בתוך האפליקציה (0250) — המפתח פתוח למנהלי מערכת בלבד, השינוי
-- שממתין לאישור (אחד פתוח, נתפס פעם אחת, של מי שביקש, פג אחרי 15 דקות), יומן
-- השימוש והתקרה, וכל זה סגור ל-authenticated; השאילתה החופשית (§5: SELECT
-- אחד, בטרנזקציה לקריאה בלבד, כ-authenticated בלי דרך להחליף תפקיד) והסיכום
-- היומי (§6: הגדרות, חלון השעה, פעם אחת ליום, ההתראה והקישור שלה).
--
-- שלוש דמויות משלה: 93a1 מנהל מערכת, 93a2 איש צוות עם הרשאה אישית למפתח (שלא
-- אמורה לפתוח אותו), 93c1 משתמש לקוח. משאירה אחריה שורות ב-assistant_*.
-- ===========================================================================

-- הסיד של הבדיקות מעניק הכול ל-authenticated; מה ש-0250 סגר נסגר כאן שוב
revoke all on assistant_pending from anon, authenticated, public;
revoke all on assistant_usage from anon, authenticated, public;
grant select on assistant_usage to authenticated;
revoke execute on function app.assistant_pending_put(uuid, jsonb, text[], text[]) from anon, authenticated, public;
revoke execute on function app.assistant_pending_open(uuid) from anon, authenticated, public;
revoke execute on function app.assistant_pending_claim(uuid, uuid) from anon, authenticated, public;
revoke execute on function app.assistant_pending_finish(uuid, boolean, jsonb, text) from anon, authenticated, public;
revoke execute on function app.assistant_pending_cancel(uuid, uuid) from anon, authenticated, public;
revoke execute on function app.assistant_turn_allowed(uuid, int) from anon, authenticated, public;
revoke execute on function app.assistant_usage_log(uuid, text, text, jsonb, int, text[], text, int, int, text)
  from anon, authenticated, public;
revoke all on assistant_digests from anon, authenticated, public;
revoke execute on function app.assistant_digest_settings() from anon, authenticated, public;
revoke execute on function app.assistant_digest_day() from anon, authenticated, public;
revoke execute on function app.assistant_digest_targets() from anon, authenticated, public;
revoke execute on function app.assistant_digest_store(uuid, date, jsonb, text, text) from anon, authenticated, public;
revoke execute on function app.assistant_digest_kick() from anon, authenticated, public;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000093a1', 'ai93-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000093a2', 'ai93-staff@vl.test'),
  ('00000000-0000-0000-0000-0000000093c1', 'ai93-customer@vl.test');

insert into customers (id, name) values ('10000000-0000-0000-0000-000000000093', 'לקוח עוזר 93');

insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000093a1', '00000000-0000-0000-0000-0000000093a1', 'staff', true,  'מנהל 93', null),
  ('20000000-0000-0000-0000-0000000093a2', '00000000-0000-0000-0000-0000000093a2', 'staff', false, 'צוות 93', null),
  ('20000000-0000-0000-0000-0000000093c1', '00000000-0000-0000-0000-0000000093c1', 'customer_user', false, 'לקוח 93',
   '10000000-0000-0000-0000-000000000093');

insert into user_permission_grants (profile_id, permission_key, allowed) values
  ('20000000-0000-0000-0000-0000000093a2', 'assistant.chat', true),
  ('20000000-0000-0000-0000-0000000093c1', 'assistant.chat', true);

select '--- 1. המפתח: מנהלי מערכת בלבד ---';

select t_eq('המפתח לא חל על אף סוג משתמש',
  (select applies_to from permission_registry where key = 'assistant.chat'), '{}'::user_kind[]);
select t_eq('והוא במודול של העוזר',
  (select module from permission_registry where key = 'assistant.chat'), 'assistant');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a1', false);
select t_eq('מנהל מערכת מחזיק בו', app.has('assistant.chat'), true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a2', false);
select t_eq('איש צוות — גם עם הרשאה אישית — לא', app.has('assistant.chat'), false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093c1', false);
select t_eq('משתמש לקוח — גם עם הרשאה אישית — לא', app.has('assistant.chat'), false);
reset role;

select '--- 2. מי מריץ (כפי שהמיגרציות השאירו) ---';

select t_eq('authenticated ו-anon לא מריצים אף פונקציה פנימית של העוזר — רק את השאילתה החופשית',
  (select string_agg(name, ',') from t_pre_seed.function_acl
    where schema = 'app' and name like 'assistant\_%' and (authenticated or anon)), 'assistant_query');
select t_eq('ו-anon גם לא אותה',
  (select anon from t_pre_seed.function_acl where schema = 'app' and name = 'assistant_query'), false);
select t_eq('service_role מריץ את התשע: השינוי הממתין, השימוש, מי מקבל סיכום ושמירתו',
  (select count(*)::int from t_pre_seed.function_acl
    where schema = 'app' and name like 'assistant\_%' and service_role), 9);
select t_eq('ההגדרות, היום וההפעלה של הסיכום — לאף אחד מבחוץ',
  (select count(*)::int from t_pre_seed.function_acl
    where schema = 'app' and name in ('assistant_digest_settings', 'assistant_digest_day', 'assistant_digest_kick')
      and (anon or authenticated or service_role)), 0);
select t_eq('הפונקציות של החלונית: למשתמשים מחוברים בלבד',
  (select string_agg(name || ':' || authenticated || ':' || anon, ',' order by name) from t_pre_seed.function_acl
    where schema = 'public' and name like 'assistant\_digest\_%'),
  'assistant_digest_seen:true:false,assistant_digest_settings_save:true:false,assistant_digest_today:true:false');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a1', false);
select t_expect_fail('גם מנהל מערכת לא קורא את השינויים הממתינים ישירות',
  'select * from assistant_pending');
select t_expect_fail('ולא כותב אליהם',
  $$insert into assistant_pending (profile_id, ops) values ('20000000-0000-0000-0000-0000000093a1', '[{"op":"x"}]')$$);
select t_expect_fail('ולא מריץ את פונקציית התפיסה',
  $$select app.assistant_pending_claim(gen_random_uuid(), '20000000-0000-0000-0000-0000000093a1')$$);
select t_expect_fail('ולא כותב ליומן השימוש',
  $$insert into assistant_usage (profile_id, kind) values ('20000000-0000-0000-0000-0000000093a1', 'turn')$$);
reset role;

select '--- 3. השינוי שממתין לאישור ---';

create temp table t93 (k text primary key, id uuid);
grant all on t93 to authenticated;

insert into t93 select 'p1', ((app.assistant_pending_put('20000000-0000-0000-0000-0000000093a1',
  '[{"op":"assign_crew","args":{"n":1}}]', array['• שיבוץ 1'], array['/board'])) ->> 'id')::uuid;
insert into t93 select 'p2', ((app.assistant_pending_put('20000000-0000-0000-0000-0000000093a1',
  '[{"op":"assign_crew","args":{"n":2}}]', array['• שיבוץ 2'], '{}')) ->> 'id')::uuid;

select t_eq('שינוי חדש מחליף את מה שחיכה',
  (select status from assistant_pending where id = (select id from t93 where k = 'p1')), 'superseded');
select t_eq('ונשאר אחד פתוח, החדש',
  (app.assistant_pending_open('20000000-0000-0000-0000-0000000093a1') ->> 'id')::uuid, (select id from t93 where k = 'p2'));
select t_eq('עם שורות התצוגה שלו',
  app.assistant_pending_open('20000000-0000-0000-0000-0000000093a1') -> 'preview', '["• שיבוץ 2"]'::jsonb);
select t_eq('והקישורים שלו',
  app.assistant_pending_open('20000000-0000-0000-0000-0000000093a1') -> 'links', '[]'::jsonb);
select t_eq('למי שאין שינוי ממתין — null',
  app.assistant_pending_open('20000000-0000-0000-0000-0000000093a2'), null::jsonb);

select t_expect_fail('אדם אחר לא תופס את השינוי',
  $$select app.assistant_pending_claim((select id from t93 where k = 'p2'), '20000000-0000-0000-0000-0000000093a2')$$);
select t_expect_fail('השינוי שהוחלף לא נתפס',
  $$select app.assistant_pending_claim((select id from t93 where k = 'p1'), '20000000-0000-0000-0000-0000000093a1')$$);
select t_eq('מי שביקש תופס, ומקבל בדיוק את הפעולות שנשמרו',
  app.assistant_pending_claim((select id from t93 where k = 'p2'), '20000000-0000-0000-0000-0000000093a1') -> 'ops',
  '[{"op":"assign_crew","args":{"n":2}}]'::jsonb);
select t_eq('והוא במצב ריצה',
  (select status from assistant_pending where id = (select id from t93 where k = 'p2')), 'running');
select t_expect_fail('לחיצה שנייה לא תופסת שוב',
  $$select app.assistant_pending_claim((select id from t93 where k = 'p2'), '20000000-0000-0000-0000-0000000093a1')$$);

select app.assistant_pending_finish((select id from t93 where k = 'p2'), true, '["בוצע"]', null);
select t_eq('הסתיים',
  (select status || ':' || result::text from assistant_pending where id = (select id from t93 where k = 'p2')), 'done:["בוצע"]');
select app.assistant_pending_finish((select id from t93 where k = 'p2'), false, null, 'אחרי הסוף');
select t_eq('סיום שני לא דורס את הראשון',
  (select status from assistant_pending where id = (select id from t93 where k = 'p2')), 'done');

insert into t93 select 'p3', ((app.assistant_pending_put('20000000-0000-0000-0000-0000000093a1',
  '[{"op":"x"}]', array['• 3'], '{}')) ->> 'id')::uuid;
select t_eq('אדם אחר לא מבטל',
  app.assistant_pending_cancel((select id from t93 where k = 'p3'), '20000000-0000-0000-0000-0000000093a2'), false);
select t_eq('מי שביקש מבטל',
  app.assistant_pending_cancel((select id from t93 where k = 'p3'), '20000000-0000-0000-0000-0000000093a1'), true);
select t_eq('ביטול שני — אין מה לבטל',
  app.assistant_pending_cancel((select id from t93 where k = 'p3'), '20000000-0000-0000-0000-0000000093a1'), false);
select t_expect_fail('שינוי שבוטל לא נתפס',
  $$select app.assistant_pending_claim((select id from t93 where k = 'p3'), '20000000-0000-0000-0000-0000000093a1')$$);

insert into t93 select 'p4', ((app.assistant_pending_put('20000000-0000-0000-0000-0000000093a1',
  '[{"op":"x"}]', array['• 4'], '{}')) ->> 'id')::uuid;
update assistant_pending set expires_at = now() - interval '1 minute' where id = (select id from t93 where k = 'p4');
select t_expect_fail('אחרי 15 דקות השינוי לא נתפס',
  $$select app.assistant_pending_claim((select id from t93 where k = 'p4'), '20000000-0000-0000-0000-0000000093a1')$$);
select t_eq('ומה שפג אינו "ממתין"',
  app.assistant_pending_open('20000000-0000-0000-0000-0000000093a1'), null::jsonb);
select t_eq('והוא מסומן כפג',
  (select status from assistant_pending where id = (select id from t93 where k = 'p4')), 'expired');

select t_expect_fail('שינוי בלי פעולות לא נשמר',
  $$select app.assistant_pending_put('20000000-0000-0000-0000-0000000093a1', '[]', '{}', '{}')$$);

select '--- 4. יומן השימוש והתקרה ---';

select app.assistant_usage_log('20000000-0000-0000-0000-0000000093a1', 'turn', 'claude-haiku-5-5',
  '{"input": 1200, "output": 80, "cacheRead": 900, "cacheWrite": 0}', 2, array['schedule'], 'end', 0, 1500, null)
  from generate_series(1, 3);
select app.assistant_usage_log('20000000-0000-0000-0000-0000000093a1', 'confirm', null, '{}', 0, '{}', null, 0, 300, null);

select t_eq('נרשם בלי טקסט: מודל, טוקנים וכלים',
  (select model || ':' || input_tokens || ':' || cache_read || ':' || array_to_string(tools, ',')
     from assistant_usage where profile_id = '20000000-0000-0000-0000-0000000093a1' and kind = 'turn' limit 1),
  'claude-haiku-5-5:1200:900:schedule');
select t_eq('בתקרה של 3 — ההודעה הרביעית נחסמת',
  app.assistant_turn_allowed('20000000-0000-0000-0000-0000000093a1', 3), false);
select t_eq('אישורים לא נספרים בתקרה',
  app.assistant_turn_allowed('20000000-0000-0000-0000-0000000093a1', 4), true);
select t_eq('ההודעות של אדם אחד לא נספרות לאחר',
  app.assistant_turn_allowed('20000000-0000-0000-0000-0000000093a2', 1), true);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a1', false);
select t_eq('מנהל מערכת קורא את יומן השימוש',
  (select count(*)::int from assistant_usage where profile_id = '20000000-0000-0000-0000-0000000093a1'), 4);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a2', false);
select t_eq('איש צוות לא',
  (select count(*)::int from assistant_usage), 0);
reset role;

select '--- 5. השאילתה החופשית ---';

select t_eq('הבעלים של הפונקציה הוא authenticated — לא postgres',
  (select proowner::regrole::text from pg_proc where oid = 'app.assistant_query(text, int)'::regprocedure),
  'authenticated');
select t_eq('והיא security definer, כדי שאי אפשר יהיה להחליף בתוכה תפקיד',
  (select prosecdef from pg_proc where oid = 'app.assistant_query(text, int)'::regprocedure), true);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a1', false);
select t_expect_fail('מחוץ לטרנזקציה לקריאה בלבד — לא רצה',
  $$select app.assistant_query('select 1')$$);

begin transaction read only;
select t_eq('שורה אחת חוזרת כ-json',
  app.assistant_query('select 1 as n') -> 'rows', '[{"n": 1}]'::jsonb);
select t_eq('נקודה-פסיק ורווחים בסוף נחתכים',
  app.assistant_query(E'select 2 as n ;  \n') -> 'rows', '[{"n": 2}]'::jsonb);
select t_eq('הערה בסוף השורה לא בולעת את העטיפה',
  app.assistant_query('select 3 as n -- הערה') -> 'rows', '[{"n": 3}]'::jsonb);
select t_eq('התקרה חותכת ומסמנת שיש עוד',
  app.assistant_query('select g from generate_series(1, 5) g', 2),
  '{"rows": [{"g": 1}, {"g": 2}], "truncated": true}'::jsonb);
select t_eq('בלי עוד — לא מסומן',
  app.assistant_query('select g from generate_series(1, 2) g', 2) -> 'truncated', 'false'::jsonb);
select t_eq('התקרה לא עוברת 200',
  jsonb_array_length(app.assistant_query('select g from generate_series(1, 500) g', 5000) -> 'rows'), 200);
select t_eq('רץ עם ה-RLS של מי ששאל: המנהל רואה את הלקוח',
  app.assistant_query($q$select name from customers where id = '10000000-0000-0000-0000-000000000093'$q$) -> 'rows',
  '[{"name": "לקוח עוזר 93"}]'::jsonb);
select t_eq('ורץ כ-authenticated',
  app.assistant_query('select current_user::text as u') -> 'rows', '[{"u": "authenticated"}]'::jsonb);
select t_expect_fail('שתי פקודות — לא',
  $$select app.assistant_query('select 1; select 2')$$);
select t_expect_fail('החלפת תפקיד ב-set_config — לא',
  $$select app.assistant_query('select set_config(''role'', ''postgres'', false)')$$);
select t_expect_fail('גם לא session_authorization',
  $$select app.assistant_query('select set_config(''session_authorization'', ''postgres'', false)')$$);
select t_expect_fail('פקודת set — לא',
  $$select app.assistant_query('reset role')$$);
select t_expect_fail('כתיבה בתוך WITH — לא',
  $$select app.assistant_query('with d as (delete from customers where id = ''10000000-0000-0000-0000-000000000093'' returning 1) select * from d')$$);
select t_expect_fail('כתיבה דרך פונקציה של המערכת — לא (טרנזקציה לקריאה בלבד)',
  $$select app.assistant_query('select assistant_digest_seen()')$$);
select t_expect_fail('טבלה סגורה נשארת סגורה',
  $$select app.assistant_query('select * from assistant_pending')$$);
select t_expect_fail('וגם פונקציה פנימית',
  $$select app.assistant_query('select app.assistant_digest_targets()')$$);
select t_expect_fail('שאילתה ריקה — לא',
  $$select app.assistant_query('  ;  ')$$);
rollback;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a2', false);
begin transaction read only;
select t_expect_fail('איש צוות — גם עם הרשאה אישית — לא מריץ שאילתה',
  $$select app.assistant_query('select 1')$$);
rollback;
reset role;

select t_eq('הלקוח לא נמחק',
  (select count(*)::int from customers where id = '10000000-0000-0000-0000-000000000093'), 1);

select '--- 6. הסיכום היומי ---';

select t_eq('ברירת המחדל: פעיל, 07:30',
  app.assistant_digest_settings(), '{"enabled": true, "time": "07:30"}'::jsonb);

-- השעה של עכשיו בישראל: הסיכום בתוך החלון
update app_settings set value = jsonb_build_object('enabled', true,
  'time', to_char(date_trunc('minute', now() at time zone 'Asia/Jerusalem'), 'HH24:MI'))
 where key = 'assistant.digest';
select t_eq('כשהשעה הגיעה — המנהל ברשימה',
  exists (select 1 from app.assistant_digest_targets() x(id) where x.id = '20000000-0000-0000-0000-0000000093a1'), true);
select t_eq('איש הצוות לא',
  exists (select 1 from app.assistant_digest_targets() x(id) where x.id = '20000000-0000-0000-0000-0000000093a2'), false);

update app_settings set value = jsonb_build_object('enabled', true,
  'time', to_char((now() at time zone 'Asia/Jerusalem') - interval '5 hours', 'HH24:MI'))
 where key = 'assistant.digest';
select t_eq('חמש שעות אחרי השעה שנקבעה — כבר לא שולחים',
  (select count(*)::int from app.assistant_digest_targets()), 0);

update app_settings set value = jsonb_build_object('enabled', false,
  'time', to_char(date_trunc('minute', now() at time zone 'Asia/Jerusalem'), 'HH24:MI'))
 where key = 'assistant.digest';
select t_eq('כבוי — אף אחד',
  (select count(*)::int from app.assistant_digest_targets()), 0);

update app_settings set value = jsonb_build_object('enabled', true,
  'time', to_char(date_trunc('minute', now() at time zone 'Asia/Jerusalem'), 'HH24:MI'))
 where key = 'assistant.digest';

select t_expect_fail('סיכום בלי כותרת לא נשמר',
  $$select app.assistant_digest_store('20000000-0000-0000-0000-0000000093a1', app.assistant_digest_day(), '[]', ' ', 'x')$$);
select t_expect_fail('ולא בלי רשימה',
  $$select app.assistant_digest_store('20000000-0000-0000-0000-0000000093a1', app.assistant_digest_day(), '{}', 'x', 'x')$$);
select t_eq('הסיכום נשמר',
  app.assistant_digest_store('20000000-0000-0000-0000-0000000093a1', app.assistant_digest_day(),
    '[{"id":"a","tone":"danger"},{"id":"b","tone":"warning"},{"id":"c","tone":"warning"},{"id":"d","tone":"info"}]',
    'הסיכום היומי: דבר אחד דחוף · 2 לטיפול', 'חוסר בצוות'), true);
select t_eq('ריצה שנייה באותו יום — לא שוב',
  app.assistant_digest_store('20000000-0000-0000-0000-0000000093a1', app.assistant_digest_day(), '[]', 'שוב', 'שוב'), false);
select t_eq('נספרו דחוף ולטיפול',
  (select danger || ':' || warning from assistant_digests
    where profile_id = '20000000-0000-0000-0000-0000000093a1' and day = app.assistant_digest_day()), '1:2');
select t_eq('התראה אחת, והיא פותחת את החלונית',
  (select string_agg(title || '|' || link, ',') from notifications
    where recipient_id = '20000000-0000-0000-0000-0000000093a1' and type = 'assistant_daily_digest'),
  'הסיכום היומי: דבר אחד דחוף · 2 לטיפול|/?assistant=open');
select t_eq('ומי שקיבל — כבר לא ברשימה',
  exists (select 1 from app.assistant_digest_targets() x(id) where x.id = '20000000-0000-0000-0000-0000000093a1'), false);
select t_expect_ok('בלי כתובת וסוד ההפעלה לא יוצאת החוצה ולא נכשלת',
  'select app.assistant_digest_kick()');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a1', false);
select t_eq('החלונית רואה את הסיכום של היום',
  (select (d -> 'digest' ->> 'danger') || ':' || jsonb_array_length(d -> 'digest' -> 'items') || ':'
          || coalesce(d -> 'digest' ->> 'seen_at', 'לא נפתח')
     from (select assistant_digest_today() d) x), '1:4:לא נפתח');
select assistant_digest_seen();
select t_eq('ואחרי שנפתח — מסומן',
  (assistant_digest_today() -> 'digest' ->> 'seen_at') is not null, true);
select t_expect_fail('לא קורא את הטבלה ישירות',
  'select * from assistant_digests');
select t_expect_fail('ולא שומר סיכום בעצמו',
  $$select app.assistant_digest_store('20000000-0000-0000-0000-0000000093a1', current_date + 1, '[]', 'x', 'x')$$);
select t_expect_fail('ולא שואל מי ברשימה',
  'select app.assistant_digest_targets()');
select t_expect_fail('שעה בלי אפס מוביל — לא',
  $$select assistant_digest_settings_save(true, '7:30')$$);
select t_expect_fail('שעה שאינה קיימת — לא',
  $$select assistant_digest_settings_save(true, '24:10')$$);
select t_expect_fail('בלי ערך — לא',
  $$select assistant_digest_settings_save(null, '07:30')$$);
select t_eq('שעה חדשה נשמרת',
  assistant_digest_settings_save(false, '06:45'), '{"enabled": false, "time": "06:45"}'::jsonb);
select t_eq('והחלונית רואה אותה',
  assistant_digest_today() -> 'settings', '{"enabled": false, "time": "06:45"}'::jsonb);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000093a2', false);
select t_expect_fail('איש צוות לא קורא את הסיכום',
  'select assistant_digest_today()');
select t_expect_fail('ולא משנה את השעה',
  $$select assistant_digest_settings_save(true, '08:00')$$);
reset role;

update app_settings set value = '{"enabled": true, "time": "07:30"}' where key = 'assistant.digest';
