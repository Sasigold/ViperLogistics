\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏93: עוזר ה-AI בתוך האפליקציה (0250) — המפתח פתוח למנהלי מערכת בלבד, השינוי
-- שממתין לאישור (אחד פתוח, נתפס פעם אחת, של מי שביקש, פג אחרי 15 דקות), יומן
-- השימוש והתקרה, וכל זה סגור ל-authenticated.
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

select t_eq('authenticated ו-anon לא מריצים אף פונקציה של העוזר',
  (select count(*)::int from t_pre_seed.function_acl
    where schema = 'app' and name like 'assistant\_%' and (authenticated or anon)), 0);
select t_eq('service_role מריץ את כל השבע',
  (select count(*)::int from t_pre_seed.function_acl
    where schema = 'app' and name like 'assistant\_%' and service_role), 7);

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
