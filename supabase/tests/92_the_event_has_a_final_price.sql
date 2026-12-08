\pset tuples_only on
\pset format unaligned

-- ===========================================================================
-- ‏92: לאירוע יש מחיר סופי, ולצדו מה שהחישוב אמר (0249).
--
-- החבילה מקימה שני לקוחות (אחד שתשלומי אירועים פתוחים לו ואחד שלא), שלושה
-- אירועים וחמש דמויות משלה ב-`current_date + 1400`, מעבר לכל טווח אחר. היא
-- משאירה אחריה אירועים, משימות, הכנסות ותקבולים שאינם מנוקים.
--
-- ‏E1 (כמו 58): הקמה 1,500 + פירוק 1,500 + תוספת 200 = לוגיסטיקה 3,200;
-- הובלות 2,500 (100%), ריהוט ישן 1,000 (70% → 700), ריהוט חדש 2,000 (20% →
-- 400). מחושב: 6,800. ‏E2: לוגיסטיקה בלבד, 1,000. ‏E3: לקוח בלי תשלומי
-- אירועים, משימה של 800.
--
--   92a1 כספים  — הכנסות (צפייה ועריכה), תשלומי אירועים (צפייה וניהול).
--   92a2 צופה   — הכנסות ותשלומים בצפייה, אינו עורך הכנסות.
--   92a3 מנהל מערכת.
--   92a4 תשלומים בלבד — רואה תשלומים, אינו רואה סכומי הכנסות.
--   92c1 משתמש לקוח.
-- ===========================================================================

-- ה-seed מעניק הכול ל-authenticated; ההרשאות של 0249 נאמרות שוב
revoke all on event_final_prices from anon, authenticated, public;
revoke execute on function app.final_price_deltas_core(date, date) from public, anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000092a1', 'fp92-finance@vl.test'),
  ('00000000-0000-0000-0000-0000000092a2', 'fp92-viewer@vl.test'),
  ('00000000-0000-0000-0000-0000000092a3', 'fp92-admin@vl.test'),
  ('00000000-0000-0000-0000-0000000092a4', 'fp92-payments@vl.test'),
  ('00000000-0000-0000-0000-0000000092c1', 'fp92-customer@vl.test');

insert into customers (id, name, event_payments_enabled) values
  ('10000000-0000-0000-0000-000000000092', 'לקוח מחיר סופי 92', true),
  ('10000000-0000-0000-0000-00000000092b', 'לקוח בלי תשלומים 92', false);

insert into profiles (id, user_id, user_kind, is_admin, full_name, customer_id) values
  ('20000000-0000-0000-0000-0000000092a1', '00000000-0000-0000-0000-0000000092a1', 'staff', false, 'כספים 92', null),
  ('20000000-0000-0000-0000-0000000092a2', '00000000-0000-0000-0000-0000000092a2', 'staff', false, 'צופה 92', null),
  ('20000000-0000-0000-0000-0000000092a3', '00000000-0000-0000-0000-0000000092a3', 'staff', true,  'מנהל 92', null),
  ('20000000-0000-0000-0000-0000000092a4', '00000000-0000-0000-0000-0000000092a4', 'staff', false, 'תשלומים 92', null),
  ('20000000-0000-0000-0000-0000000092c1', '00000000-0000-0000-0000-0000000092c1', 'customer_user', false, 'לקוח 92',
   '10000000-0000-0000-0000-000000000092');

insert into user_permission_grants (profile_id, permission_key, allowed) values
  ('20000000-0000-0000-0000-0000000092a1', 'finance.income_view', true),
  ('20000000-0000-0000-0000-0000000092a1', 'finance.income_edit', true),
  ('20000000-0000-0000-0000-0000000092a1', 'finance.event_payments_view', true),
  ('20000000-0000-0000-0000-0000000092a1', 'finance.event_payments_manage', true),
  ('20000000-0000-0000-0000-0000000092a2', 'finance.income_view', true),
  ('20000000-0000-0000-0000-0000000092a2', 'finance.income_edit', false),
  ('20000000-0000-0000-0000-0000000092a2', 'finance.event_payments_view', true),
  ('20000000-0000-0000-0000-0000000092a4', 'finance.event_payments_view', true),
  ('20000000-0000-0000-0000-0000000092a4', 'finance.income_view', false),
  ('20000000-0000-0000-0000-0000000092a4', 'finance.income_edit', false),
  ('20000000-0000-0000-0000-0000000092c1', 'finance.income_edit', true),
  ('20000000-0000-0000-0000-0000000092c1', 'finance.event_payments_view', true);

create temp table t92 as
select current_date + 1400 as d;
grant select on t92 to authenticated;

insert into events (id, customer_id, end_client_name, event_number, event_date, status_id)
select v.id, v.customer, v.name, v.num, (select d from t92),
       (select id from statuses where entity = 'event' and code = 'planned' and deleted_at is null)
from (values
  ('30000000-0000-0000-0000-0000000092e1'::uuid, '10000000-0000-0000-0000-000000000092'::uuid, 'משפחת כהן 92', 'EV-92-1'),
  ('30000000-0000-0000-0000-0000000092e2'::uuid, '10000000-0000-0000-0000-000000000092'::uuid, 'משפחת לוי 92', 'EV-92-2'),
  ('30000000-0000-0000-0000-0000000092e3'::uuid, '10000000-0000-0000-0000-00000000092b'::uuid, 'אירוע אחר 92', 'EV-92-3')
) v(id, customer, name, num);

-- המשימות האוטומטיות של 0009 נמחקות; המשימות של החבילה נזרעות עם מחיר.
delete from tasks where event_id in ('30000000-0000-0000-0000-0000000092e1',
                                     '30000000-0000-0000-0000-0000000092e2',
                                     '30000000-0000-0000-0000-0000000092e3');

insert into tasks (id, event_id, customer_id, task_type_id, task_date, status_id, title, hours_count, worker_count)
select v.id, v.event, v.customer, (select id from task_types where code = v.code limit 1),
       (select d from t92), (select id from statuses where entity = 'task' and code = 'assigned' and deleted_at is null),
       v.title, 4, 2
from (values
  ('31000000-0000-0000-0000-0000000092a1'::uuid, '30000000-0000-0000-0000-0000000092e1'::uuid, '10000000-0000-0000-0000-000000000092'::uuid, 'setup',    'הקמה 92'),
  ('31000000-0000-0000-0000-0000000092a2'::uuid, '30000000-0000-0000-0000-0000000092e1'::uuid, '10000000-0000-0000-0000-000000000092'::uuid, 'teardown', 'פירוק 92'),
  ('31000000-0000-0000-0000-0000000092b1'::uuid, '30000000-0000-0000-0000-0000000092e2'::uuid, '10000000-0000-0000-0000-000000000092'::uuid, 'setup',    'הקמה 92 ב'),
  ('31000000-0000-0000-0000-0000000092c1'::uuid, '30000000-0000-0000-0000-0000000092e3'::uuid, '10000000-0000-0000-0000-00000000092b'::uuid, 'setup',    'הקמה 92 ג')
) v(id, event, customer, code, title);

insert into task_pricing (task_id, price, is_manual) values
  ('31000000-0000-0000-0000-0000000092a1', 1500, true),
  ('31000000-0000-0000-0000-0000000092a2', 1500, true),
  ('31000000-0000-0000-0000-0000000092b1', 1000, true),
  ('31000000-0000-0000-0000-0000000092c1',  800, true);

insert into task_price_addons (task_id, amount, note) values
  ('31000000-0000-0000-0000-0000000092a1', 200, 'המתנה בשער');

insert into event_income (event_id, category_id, amount, viper_share_pct)
select '30000000-0000-0000-0000-0000000092e1', id,
       case name when 'ריהוט ישן' then 1000 when 'ריהוט חדש' then 2000 else 2500 end,
       case name when 'ריהוט ישן' then 70 when 'ריהוט חדש' then 20 else 100 end
  from income_categories where name in ('ריהוט ישן', 'ריהוט חדש', 'הובלות');

-- הדשבורד לפני מחיר סופי: הרווח והפילוח, כבסיס להשוואה
create temp table t92_before as
select (app.profit_summary_core((select d from t92), (select d from t92)) ->> 'revenue')::numeric as revenue;
grant select on t92_before to authenticated;


\echo '--- 1. מי ---'

select t_eq('anon אינו רשאי לקבוע מחיר סופי',
  (select anon from t_pre_seed.function_acl
    where schema = 'public' and name = 'event_final_price_set'), false);
select t_eq('authenticated רשאי (השער בפנים)',
  (select authenticated from t_pre_seed.function_acl
    where schema = 'public' and name = 'event_final_price_set'), true);
select t_eq('הליבה של ההפרשים סגורה ל-authenticated',
  (select authenticated from t_pre_seed.function_acl
    where schema = 'app' and name = 'final_price_deltas_core'), false);
select t_eq('וגם ל-service_role',
  (select service_role from t_pre_seed.function_acl
    where schema = 'app' and name = 'final_price_deltas_core'), false);
select t_eq('העטיפה פתוחה ל-authenticated (dashboard_sections היא invoker)',
  (select authenticated from t_pre_seed.function_acl
    where schema = 'app' and name = 'final_price_deltas'), true);
select t_eq('RLS דלוק על הטבלה',
  (select relrowsecurity from pg_class where oid = 'public.event_final_prices'::regclass), true);
select t_eq('ואין עליה אף פוליסה',
  (select count(*)::int from pg_policies where tablename = 'event_final_prices'), 0);

set role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a2', false);
select t_expect_fail('צופה שאינו עורך הכנסות אינו קובע מחיר סופי',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', 5000)$$);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092c1', false);
select t_expect_fail('משתמש לקוח אינו קובע מחיר סופי — גם עם המפתח ביד',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', 5000)$$);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a1', false);
select t_expect_fail('הטבלה סגורה לקריאה ישירה',
  $$select * from event_final_prices$$);
select t_expect_fail('והליבה של ההפרשים אינה נקראת מהדפדפן',
  $$select * from app.final_price_deltas_core(current_date, current_date)$$);
select t_expect_fail('לקוח שתשלומי אירועים סגורים לו — אין מחיר סופי',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e3', 500)$$);
select t_expect_fail('מחיר סופי שלילי נדחה',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', -1)$$);
select t_expect_fail('ויותר משתי ספרות אחרי הנקודה',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', 100.123)$$);
select t_expect_fail('אירוע שאינו קיים',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092ff', 100)$$);


\echo '--- 2. לפני: מגיע = מחושב ---'

select t_eq('מחושב 6,800 ומגיע 6,800',
  (select (s ->> 'calculated') || '/' || (s ->> 'due')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') s) x),
  '6800.00/6800.00');
select t_eq('ואין מחיר סופי',
  (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') -> 'final_price'),
  'null'::jsonb);


\echo '--- 3. קביעה: מגיע = הסופי, והיתרה מולו ---'

select t_eq('קביעה מחזירה את ההפרש',
  (select (r ->> 'delta')::numeric
     from (select event_final_price_set('30000000-0000-0000-0000-0000000092e1', 6250,
                                        '  סוכם בטלפון  ') r) x),
  -550::numeric);

select t_eq('מגיע 6,250, המחושב נשאר 6,800, היתרה 6,250',
  (select (s ->> 'due') || '/' || (s ->> 'calculated') || '/' || (s ->> 'balance')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') s) x),
  '6250.00/6800.00/6250.00');
select t_eq('המחיר הסופי: סכום, בסיס, הערה מנוקה, מי קבע, ולא ישן',
  (select (f ->> 'amount') || '/' || (f ->> 'basis') || '/' || (f ->> 'note') || '/'
          || (f ->> 'set_by_name') || '/' || (f ->> 'stale')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') -> 'final_price' f) x),
  '6250.00/6800.00/סוכם בטלפון/כספים 92/false');
select t_eq('הפירוט אינו משתנה — עדיין שלוש שורות הכנסה ולוגיסטיקה',
  (select jsonb_array_length(event_payment_summary('30000000-0000-0000-0000-0000000092e1') -> 'lines')),
  4);

select t_expect_ok('E2 — לוגיסטיקה בלבד — מקבל מחיר סופי גבוה מהמחושב',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e2', 1200)$$);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a2', false);
select t_eq('צופה רואה את המחיר הסופי ואת המחושב',
  (select (s -> 'final_price' ->> 'amount') || '/' || (s ->> 'calculated')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') s) x),
  '6250.00/6800.00');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a1', false);
select t_expect_ok('תשלום של 6,250',
  $$select event_payment_add('30000000-0000-0000-0000-0000000092e1', 6250, 'other', 'העברה')$$);
select t_eq('שולם במלואו מול המחיר הסופי',
  (select (s ->> 'paid') || '/' || (s ->> 'balance')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') s) x),
  '6250.00/0.00');


\echo '--- 4. מסך התשלומים והסיכום ---'

select t_eq('הרשימה: מגיע, מחושב, סופי, לא ישן, יתרה',
  (select due || '/' || calculated || '/' || final_price || '/' || final_stale || '/' || balance
     from event_payments_list((select d from t92), (select d from t92))
    where event_id = '30000000-0000-0000-0000-0000000092e1'),
  '6250.00/6800.00/6250.00/false/0.00');
select t_eq('שני האירועים בטווח נושאים מחיר סופי (E3 אינו ברשימה)',
  (select count(*)::int from event_payments_list((select d from t92), (select d from t92))
    where final_price is null),
  0);

select t_eq('הסיכום: שני אירועים, מחושב 7,800 → סופי 7,450, הפרש −350',
  (select (v ->> 'final_events') || '/' || (v ->> 'final_calculated') || '/' || (v ->> 'final_total')
          || '/' || (v ->> 'final_delta') || '/' || (v ->> 'final_stale')
     from (select event_payments_dashboard((select d from t92), (select d from t92),
                                           '10000000-0000-0000-0000-000000000092') v) x),
  '2/7800.00/7450.00/-350.00/0');
select t_eq('"מגיע" בסיכום הוא המחיר הסופי, ו"מחושב" לצדו',
  (select (v ->> 'due') || '/' || (v ->> 'calculated')
     from (select event_payments_dashboard((select d from t92), (select d from t92),
                                           '10000000-0000-0000-0000-000000000092') v) x),
  '7450.00/7800.00');


\echo '--- 5. הדשבורד: ההפרש יורד מהריהוט ---'

select t_eq('הצופה (רואה הכנסות) מקבל את ההפרשים',
  (select count(*)::int from app.final_price_deltas((select d from t92), (select d from t92))),
  2);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a4', false);
select t_eq('מי שרואה תשלומים בלבד — לא',
  (select count(*)::int from app.final_price_deltas((select d from t92), (select d from t92))),
  0);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a3', false);
create temp table t92_mix as
select e ->> 'label' as label, (e ->> 'total')::numeric as total
  from jsonb_array_elements(dashboard_sections(array['income.mix'], (select d from t92), (select d from t92))
                            -> 'income.mix') e;

select t_eq('ריהוט חדש: 400 פחות 4/11 מ-550 = 200',
  (select total from t92_mix where label = 'ריהוט חדש'), 200.00);
select t_eq('ריהוט ישן: 700 פחות 7/11 מ-550 = 350',
  (select total from t92_mix where label = 'ריהוט ישן'), 350.00);
select t_eq('הלוגיסטיקה אינה זזה (3,200 + 1,000)',
  (select total from t92_mix where label = 'לוגיסטיקה לקוח מחיר סופי 92'), 4200.00);
select t_eq('אירוע בלי ריהוט — ההפרש שלו בשורה משלו',
  (select total from t92_mix where label = 'התאמת מחיר סופי'), 200.00);

reset role;

select t_eq('הרווח: ההכנסה זזה בדיוק בסך ההפרשים (−350)',
  (select (app.profit_summary_core((select d from t92), (select d from t92)) ->> 'revenue')::numeric
          - (select revenue from t92_before)),
  -350.00);
select t_eq('והתשובה אומרת כמה אירועים ובכמה',
  (select (v ->> 'final_price_events') || '/' || (v ->> 'final_price_delta')
     from (select app.profit_summary_core((select d from t92), (select d from t92)) v) x),
  '2/-350.00');
select t_eq('סך הפילוח שווה להכנסה של הרווח',
  (select sum(total) from t92_mix),
  (select (app.profit_summary_core((select d from t92), (select d from t92)) ->> 'revenue')::numeric));


\echo '--- 6. החישוב זז אחרי הקביעה ---'

select set_config('request.jwt.claim.sub', '', false);
update event_income set amount = 1100
 where event_id = '30000000-0000-0000-0000-0000000092e1'
   and category_id = (select id from income_categories where name = 'ריהוט ישן' limit 1);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a1', false);

select t_eq('המחיר הסופי נשאר, והכרטיס אומר שהחישוב זז (6,800 → 6,870)',
  (select (s ->> 'due') || '/' || (s ->> 'calculated') || '/' || (s -> 'final_price' ->> 'basis')
          || '/' || (s -> 'final_price' ->> 'stale')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') s) x),
  '6250.00/6870.00/6800.00/true');
select t_eq('וגם מסך התשלומים',
  (select final_stale from event_payments_list((select d from t92), (select d from t92))
    where event_id = '30000000-0000-0000-0000-0000000092e1'),
  true);
select t_eq('והסיכום סופר אותו',
  (select (event_payments_dashboard((select d from t92), (select d from t92),
                                    '10000000-0000-0000-0000-000000000092') ->> 'final_stale')::int),
  1);
select t_expect_ok('קביעה חוזרת באותו סכום מאשרת',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', 6250)$$);
select t_eq('הבסיס עכשיו 6,870, ההערה הקודמת ירדה, ואין התראה',
  (select (f ->> 'basis') || '/' || coalesce(f ->> 'note', '-') || '/' || (f ->> 'stale')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') -> 'final_price' f) x),
  '6870.00/-/false');


\echo '--- 7. אירוע שבוטל ---'

reset role;
select set_config('request.jwt.claim.sub', '', false);
update events set status_id = (select id from statuses where entity = 'event' and code = 'cancelled' and deleted_at is null)
 where id = '30000000-0000-0000-0000-0000000092e2';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a1', false);

select t_eq('אירוע שבוטל אינו חייב דבר — גם עם מחיר סופי',
  (select (s ->> 'due') || '/' || (s -> 'final_price' ->> 'stale')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e2') s) x),
  '0.00/false');
select t_eq('ואינו נספר בהפרשים',
  (select (event_payments_dashboard((select d from t92), (select d from t92),
                                    '10000000-0000-0000-0000-000000000092') ->> 'final_events')::int),
  1);
select t_expect_fail('ואינו מקבל מחיר סופי חדש',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e2', 900)$$);

reset role;
select set_config('request.jwt.claim.sub', '', false);
update events set status_id = (select id from statuses where entity = 'event' and code = 'planned' and deleted_at is null)
 where id = '30000000-0000-0000-0000-0000000092e2';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000092a1', false);

select t_eq('כשהאירוע חוזר — המחיר הסופי חוזר איתו',
  (select event_payment_summary('30000000-0000-0000-0000-0000000092e2') ->> 'due'),
  '1200.00');


\echo '--- 8. אפס, וביטול ---'

select t_expect_ok('מחיר סופי אפס: "לא קיבלתי כלום"',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e2', 0)$$);
select t_eq('האירוע נשאר בסיכום, וההפרש הוא כל המחושב',
  (select (v ->> 'final_events') || '/' || (v ->> 'final_delta')
     from (select event_payments_dashboard((select d from t92), (select d from t92),
                                           '10000000-0000-0000-0000-000000000092') v) x),
  '2/-1620.00');

select t_expect_ok('ביטול המחיר הסופי',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', null)$$);
select t_eq('האירוע חוזר למחושב, והתשלום שהתקבל משאיר יתרה',
  (select (s ->> 'due') || '/' || (s ->> 'balance') || '/' || coalesce(s ->> 'final_price', 'none')
     from (select event_payment_summary('30000000-0000-0000-0000-0000000092e1') s) x),
  '6870.00/620.00/none');
select t_expect_ok('ביטול כשאין מחיר סופי — אינו שגיאה',
  $$select event_final_price_set('30000000-0000-0000-0000-0000000092e1', null)$$);

reset role;

select t_eq('יומן האירוע: נקבע, עודכן, בוטל — שלוש שורות',
  (select count(*)::int from event_activity
    where event_id = '30000000-0000-0000-0000-0000000092e1'
      and (note like '%מחיר הסופי%' or note like '%מחיר סופי%')),
  3);
select t_eq('ובלי סכומים (ראש צוות קורא את היומן)',
  (select count(*)::int from event_activity
    where event_id in ('30000000-0000-0000-0000-0000000092e1', '30000000-0000-0000-0000-0000000092e2')
      and (note like '%מחיר הסופי%' or note like '%מחיר סופי%')
      and note ~ '[0-9]'),
  0);
