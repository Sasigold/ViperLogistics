-- 0249: לאירוע יש מחיר סופי, ולצדו מה שהחישוב אמר
--
-- הבקשה, במילים של הבעלים: "אני רוצה שתהיה לי אופציה לשנות את המחיר באירועים
-- של שיא עיצובים — את המחיר הסופי, כמה אני אמור לקבל. וגם שתהיה לי השוואה בין
-- מה שיוצא — ריהוט ישן, ריהוט חדש, יש סכום שיוצא סופי — לבין מה שאני ערכתי.
-- ואז אני אוכל לדעת, לדוגמה: היה אמור להגיע לי 20,000, קיבלתי בפועל 10,000."
--
-- ההכרעות (שאלות ותשובות עם הבעלים, דצמבר 2026):
--
--   1. **המחיר הסופי הוא מספר אחד על האירוע**, במקום "סך הכול מגיע" של כרטיס
--      התשלומים (0205): לוגיסטיקה + החלק של וייפר מההכנסות + חיובים ידניים.
--      הוא אינו נוגע באף אחד מהם — הפירוט נשאר כמו שהוא, והחישוב נשמר לצדו
--      (`calculated`). טבלה משלו, `event_final_prices`, סגורה כמו
--      `app.event_payment_dues`: נקראת רק מתוך פונקציות definer, ומשתמש לקוח
--      אינו מגיע אליה (CLAUDE.md §2.7). "האירועים של שיא עיצובים" הם הדגל
--      `event_payments_enabled` (0205 §1), לא השם.
--
--   2. **היתרה נספרת מול המחיר הסופי.** ‏`due` של `app.event_payment_dues` הוא
--      המחיר הסופי כשנקבע, ומשם — היתרה, "שולם במלואו", מסך התשלומים וכרטיסי
--      שולם/לא שולם — בלי שאף אחד מהם צריך לדעת על 0249. אירוע שבוטל אינו חייב
--      דבר גם עם מחיר סופי (0114); המחיר נשמר, ואם האירוע חוזר — גם הוא.
--
--   3. **שינוי בהזמנה אינו מוחק את המחיר הסופי, אלא מסמן אותו** (אותו דפוס של
--      העמלה הידנית, 0212 §4): הקביעה שומרת את הסכום המחושב שעליו נקבעה
--      (`basis`). כל עוד החישוב זז ממנו, הכרטיס ומסך התשלומים אומרים זאת עם
--      שני המספרים. קביעה חוזרת — גם באותו סכום — מאשרת את הבסיס החדש.
--
--   4. **ההפרש נספר בהכנסות וברווח של הדשבורד — מתוך הריהוט.** בסיכום הרווח
--      (`app.profit_summary_core`, וממנו גם מסך הקיר, 0241) ההכנסה זזה בדיוק
--      בהפרש (סופי − מחושב) של כל אירוע. בפילוח ההכנסות (`income.mix`) ההפרש
--      מתחלק בין הריהוט החדש לריהוט הישן של אותו אירוע לפי החלק של כל אחד;
--      הובלות, לוגיסטיקה והעמלות הידניות (כיסאות, פריטים חופשיים) אינם זזים.
--      אירוע בלי ריהוט חדש או ישן — ההפרש שלו בשורה משלו, "התאמת מחיר סופי".
--      ההפרש נמדד מול החישוב של כרטיס התשלומים, ולכן הרווח זז בדיוק במספר
--      שההשוואה מראה. ‏"הכנסות לשיא עיצובים" (`finance.client_share` — החלק של
--      הלקוח, 80%/30%) אינו משתנה.
--
--   5. **ההשוואה** — בכרטיס האירוע (מחושב, סופי, הפרש), במסך התשלומים
--      (`event_payments_list`: המחושב והמחיר הסופי לכל אירוע) ובסיכום
--      (`event_payments_dashboard`: כמה אירועים במחיר סופי, וסך ההפרש בטווח).
--
--   6. **מי**: `finance.income_edit` (‏`app.can_edit_event_income`, 0212) — אותו
--      מפתח שעורך את הסכומים ואת העמלות, כי המחיר הסופי משנה הכנסה. אין מפתח
--      חדש.
--
-- הכסף אינו נכנס ליומן האירוע (ראש צוות קורא אותו, 0082): השורה אומרת שנקבע
-- או בוטל מחיר סופי, לא כמה.

-- ===== 1. הטבלה ===========================================================

create table event_final_prices (
  event_id uuid primary key references events(id) on delete cascade,
  amount   numeric(12,2) not null check (amount >= 0),
  basis    numeric(12,2) not null,
  note     text check (note is null or char_length(note) <= 500),
  set_at   timestamptz not null default now(),
  set_by   uuid references profiles(id) on delete set null
);

comment on table event_final_prices is
  'המחיר הסופי של אירוע — כמה מגיע לוייפר, כפי שנקבע ביד, במקום הסכום המחושב (0249). '
  'נקרא ונכתב רק דרך פונקציות definer.';
comment on column event_final_prices.basis is
  'הסכום המחושב (app.event_payment_dues.calculated) ברגע הקביעה. חישוב ששונה ממנו = '
  '"החישוב השתנה אחרי שנקבע המחיר הסופי" (0249).';

-- סגורה: בלי פוליסות ובלי הרשאות — כמו `app.event_payment_dues`.
alter table event_final_prices enable row level security;
revoke all on event_final_prices from anon, authenticated, public;

-- ===== 2. "מגיע" הוא המחיר הסופי כשנקבע ==================================
--
-- גוף 0212 §12, ועוד: ‏`due` = המחיר הסופי (אם האירוע חי), והחישוב עצמו
-- בעמודה חדשה בסוף (`create or replace view` מוסיף עמודות רק בסוף).

create or replace view app.event_payment_dues with (security_invoker = true) as
select e.id            as event_id,
       e.customer_id,
       e.event_date,
       e.end_client_name,
       e.event_number,
       cx.cancelled,
       coalesce(lg.total, 0)                             as logistics,
       coalesce(inc.share, 0)                            as income_share,
       (case when cx.cancelled or fp.amount is null then calc.total
             else fp.amount end)::numeric                as due,
       coalesce(pd.paid, 0)                              as paid,
       (case when cx.cancelled or fp.amount is null then calc.total
             else fp.amount end)::numeric
         - coalesce(pd.paid, 0)                          as balance,
       coalesce(pd.cnt, 0)                               as payments_count,
       pd.last_at                                        as last_paid_at,
       coalesce(ch.total, 0)                             as charges,
       calc.total                                        as calculated,
       fp.amount::numeric                                as final_price,
       fp.basis::numeric                                 as final_basis,
       fp.set_at                                         as final_set_at
  from events e
  join customers c on c.id = e.customer_id and c.event_payments_enabled
  cross join lateral (
    select not exists (select 1 from app.live_events le where le.id = e.id) as cancelled) cx
  left join lateral (
    select sum(tr.price) as total
      from app.live_tasks t
      join app.task_revenue tr on tr.task_id = t.id
     where t.event_id = e.id) lg on true
  left join lateral (
    select sum(app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount)) as share
      from event_income ei
      join app.live_events le on le.id = ei.event_id
     where ei.event_id = e.id) inc on true
  left join lateral (
    select sum(ec.amount) as total
      from event_charges ec
      join app.live_events le on le.id = ec.event_id
     where ec.event_id = e.id and ec.deleted_at is null) ch on true
  left join lateral (
    select sum(r.amount) as paid, count(*) as cnt, max(r.received_at) as last_at
      from receipts r
     where r.event_id = e.id and r.deleted_at is null) pd on true
  left join event_final_prices fp on fp.event_id = e.id
  cross join lateral (
    select (coalesce(lg.total, 0) + coalesce(inc.share, 0) + coalesce(ch.total, 0))::numeric as total) calc
 where e.deleted_at is null;

comment on view app.event_payment_dues is
  'לכל אירוע של לקוח שתשלומי אירועים פתוחים לו: כמה מגיע לוייפר — המחיר הסופי כשנקבע '
  '(0249), אחרת החישוב: משימות + חלק וייפר מההכנסות (עמלה ידנית או אחוז) + חיובים ידניים '
  '— כמה שולם וכמה נשאר (0205, 0207, 0212, 0249). נקרא רק מתוך פונקציות definer.';

revoke all on app.event_payment_dues from anon, authenticated, public;

-- ===== 3. ההפרש של כל אירוע, לדשבורד =====================================
--
-- ליבה בלי שער (נשללת מכולם — `app.profit_summary_core` ומסך הקיר קוראים לה
-- כבעלים), ועטיפה עם השער ל-`dashboard_sections`, שהיא security invoker
-- (CLAUDE.md §2.4). השער — אותו של `event_income_read` (0068): מי שרואה את
-- סכומי ההכנסות רואה גם את ההפרש שזז מהם.

create or replace function app.final_price_deltas_core(p_from date, p_to date)
returns table (event_id uuid, final_price numeric, calculated numeric, delta numeric)
language sql stable security definer set search_path = public as $$
  select d.event_id, d.final_price, d.calculated, d.final_price - d.calculated
    from app.event_payment_dues d
   where d.final_price is not null
     and not d.cancelled
     and d.event_date between p_from and p_to
$$;

comment on function app.final_price_deltas_core(date, date) is
  'אירועים חיים בטווח שנקבע להם מחיר סופי: המחיר, החישוב וההפרש (0249). בלי שער.';

revoke execute on function app.final_price_deltas_core(date, date)
  from public, anon, authenticated, service_role;

create or replace function app.final_price_deltas(p_from date, p_to date)
returns table (event_id uuid, final_price numeric, calculated numeric, delta numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (app.is_admin()
          or (app.user_kind() = 'staff'
              and (app.has('finance.income_view') or app.has('finance.income_edit')))) then
    return;
  end if;
  return query select * from app.final_price_deltas_core(p_from, p_to);
end $$;

comment on function app.final_price_deltas(date, date) is
  'app.final_price_deltas_core למי שרואה סכומי הכנסות (0249); לאחרים — ריק.';

revoke execute on function app.final_price_deltas(date, date) from anon, public;
grant  execute on function app.final_price_deltas(date, date) to authenticated;

-- ===== 4. קביעת המחיר הסופי ===============================================
--
-- ‏null מבטל: האירוע חוזר לסכום המחושב. כל קביעה — גם באותו סכום — מצלמת את
-- החישוב הנוכחי כבסיס (סעיף 3). אפס מותר: "לא קיבלתי כלום על האירוע הזה" היא
-- הכרעה. אירוע שבוטל אינו מקבל מחיר חדש — אין עליו מה לגבות.

create or replace function event_final_price_set(
  p_event_id uuid,
  p_amount   numeric,
  p_note     text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event   events;
  v_enabled boolean;
  v_row     app.event_payment_dues;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_actor   uuid := app.profile_id();
  v_had     boolean;
begin
  if not app.can_edit_event_income() then
    raise exception 'אין לך הרשאה לקבוע מחיר סופי' using errcode = '42501';
  end if;

  select * into v_event from events where id = p_event_id and deleted_at is null for update;
  if v_event.id is null then raise exception 'אירוע לא נמצא'; end if;

  select event_payments_enabled into v_enabled from customers where id = v_event.customer_id;
  if not coalesce(v_enabled, false) then
    raise exception 'מחיר סופי נקבע רק באירועים של לקוח שתשלומי אירועים פתוחים לו';
  end if;

  v_had := exists (select 1 from event_final_prices where event_id = p_event_id);

  if p_amount is null then
    if v_had then
      delete from event_final_prices where event_id = p_event_id;
      insert into event_activity (event_id, kind, actor_profile_id, actor_name, note)
      values (p_event_id, 'note', v_actor, (select full_name from profiles where id = v_actor),
              'המחיר הסופי בוטל — האירוע חוזר לסכום המחושב');
    end if;
    select * into v_row from app.event_payment_dues where event_id = p_event_id;
    return jsonb_build_object('final_price', null, 'calculated', round(v_row.calculated, 2),
                              'due', round(v_row.due, 2));
  end if;

  select * into v_row from app.event_payment_dues where event_id = p_event_id;
  if v_row.cancelled then
    raise exception 'האירוע בוטל — אין עליו סכום לגבייה';
  end if;
  if p_amount < 0 then raise exception 'מחיר סופי שלילי אינו חוקי'; end if;
  if round(p_amount, 2) <> p_amount then
    raise exception 'המחיר הסופי — עד שתי ספרות אחרי הנקודה';
  end if;
  if p_amount >= 10000000000 then raise exception 'המחיר הסופי גבוה מדי'; end if;
  if char_length(v_note) > 500 then raise exception 'ההערה ארוכה מדי — עד 500 תווים'; end if;

  insert into event_final_prices (event_id, amount, basis, note, set_at, set_by)
  values (p_event_id, p_amount, round(v_row.calculated, 2), v_note, now(), v_actor)
  on conflict (event_id) do update set
    amount = excluded.amount,
    basis  = excluded.basis,
    note   = excluded.note,
    set_at = excluded.set_at,
    set_by = excluded.set_by;

  insert into event_activity (event_id, kind, actor_profile_id, actor_name, note)
  values (p_event_id, 'note', v_actor, (select full_name from profiles where id = v_actor),
          case when v_had then 'המחיר הסופי של האירוע עודכן' else 'נקבע מחיר סופי לאירוע' end);

  return jsonb_build_object(
    'final_price', p_amount,
    'calculated',  round(v_row.calculated, 2),
    'delta',       p_amount - round(v_row.calculated, 2));
end $$;

comment on function event_final_price_set(uuid, numeric, text) is
  'קובע (או מבטל, ב-null) את המחיר הסופי של אירוע — finance.income_edit (0249).';

revoke execute on function event_final_price_set(uuid, numeric, text) from anon, public;
grant  execute on function event_final_price_set(uuid, numeric, text) to authenticated;

-- ===== 5. הכרטיס: מחושב, סופי, ומה זז =====================================
--
-- גוף 0242 §5, ועוד: ‏`calculated` (החישוב, תמיד) ו-`final_price` (null, או
-- הסכום, הבסיס, ההערה, מי ומתי, ו-`stale` — החישוב זז מאז הקביעה). ‏`due`
-- ו-`balance` כבר נספרים מול המחיר הסופי (סעיף 2).

create or replace function event_payment_summary(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_event   events;
  v_enabled boolean;
  v_row     app.event_payment_dues;
  v_lines   jsonb;
  v_pays    jsonb;
  v_link    viperflow_links;
  v_synced  boolean;
  v_can     boolean := app.can_edit_event_income();
  v_cats    jsonb;
  v_fp      event_final_prices;
begin
  if not app.can_view_event_payments() then
    raise exception 'אין לך הרשאה לצפות בתשלומי אירועים' using errcode = '42501';
  end if;

  select * into v_event from events where id = p_event_id and deleted_at is null;
  if v_event.id is null then raise exception 'אירוע לא נמצא'; end if;

  select event_payments_enabled into v_enabled from customers where id = v_event.customer_id;
  if not coalesce(v_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;

  select * into v_row from app.event_payment_dues where event_id = p_event_id;
  select * into v_fp from event_final_prices where event_id = p_event_id;

  select * into v_link from viperflow_links where event_id = p_event_id;
  v_synced := v_link.event_id is not null and v_link.sync_locked_at is null;

  select coalesce(jsonb_agg(x.line order by x.sort, x.at), '[]'::jsonb) into v_lines from (
    select 0 as sort, null::timestamptz as at, jsonb_build_object(
             'key', 'logistics', 'label', 'לוגיסטיקה',
             'amount', round(v_row.logistics, 2), 'gross', null, 'pct', null) as line
     where v_row.logistics <> 0
    union all
    select (case when ei.commission_amount is null and not ic.manual_commission
                      and ei.viper_share_pct >= 100 then 1000 else 2000 end) + ic.sort_order, null,
           jsonb_build_object(
             'key', ic.id, 'label', ic.name, 'category_id', ic.id,
             'amount', app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount),
             'gross', ei.amount,
             'pct', case when ic.manual_commission or ei.commission_amount is not null
                         then null else ei.viper_share_pct end,
             'manual_commission', ic.manual_commission,
             'commission', ei.commission_amount,
             'commission_basis', ei.commission_basis,
             'commission_set_at', ei.commission_set_at,
             'commission_stale', ei.commission_amount is not null
                                 and ei.commission_basis is distinct from ei.amount,
             -- ‏0242: שורה שנעולה בעריכה ידנית אינה "מגיעה מ-ViperFlow"
             -- יותר — היא כן ממשיכה לדעת מה הסכום שהגיע משם.
             'synced', v_synced and ic.viperflow_income_source is not null
                       and not ei.is_manual,
             'manual_override', ic.manual_override,
             'is_manual', ei.is_manual,
             'synced_amount', ei.synced_amount,
             'manual_set_at', ei.manual_set_at)
      from event_income ei
      join app.live_events le on le.id = ei.event_id
      join income_categories ic on ic.id = ei.category_id
     where ei.event_id = p_event_id
       and (ei.amount <> 0 or ei.commission_amount is not null)
    union all
    select 3000, ec.created_at,
           jsonb_build_object(
             'key', ec.id, 'label', ec.label, 'amount', ec.amount,
             'gross', null, 'pct', null, 'charge_id', ec.id, 'note', ec.note)
      from event_charges ec
      join app.live_events le on le.id = ec.event_id
     where ec.event_id = p_event_id and ec.deleted_at is null) x;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'amount', r.amount, 'received_at', r.received_at,
           'method', r.method, 'note', r.note, 'created_at', r.created_at,
           'created_by_name', p.full_name)
           order by r.received_at desc, r.created_at desc), '[]'::jsonb)
    into v_pays
    from receipts r
    left join profiles p on p.id = r.created_by
   where r.event_id = p_event_id and r.deleted_at is null;

  if v_can then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', ic.id, 'name', ic.name, 'family', ic.family,
             'amount', ei.amount,
             'manual_commission', ic.manual_commission,
             'source', ic.viperflow_income_source,
             'manual_override', ic.manual_override,
             -- ‏`ei` הוא left join: קטגוריה שאין עליה שורה אינה ידנית.
             'is_manual', coalesce(ei.is_manual, false),
             'synced_amount', ei.synced_amount,
             'editable', not (v_synced and ic.viperflow_income_source is not null
                              and not ic.manual_override))
             order by ic.sort_order, ic.name), '[]'::jsonb)
      into v_cats
      from customer_income_splits s
      join income_categories ic on ic.id = s.category_id
                               and ic.is_active and ic.deleted_at is null
      left join event_income ei on ei.event_id = p_event_id and ei.category_id = ic.id
     where s.customer_id = v_event.customer_id;
  end if;

  return jsonb_build_object(
    'enabled',   true,
    'cancelled', v_row.cancelled,
    'lines',     v_lines,
    'due',       round(v_row.due, 2),
    'paid',      round(v_row.paid, 2),
    'balance',   round(v_row.balance, 2),
    -- ‏0249: מה שהחישוב אומר, גם כשנקבע מחיר סופי
    'calculated', round(v_row.calculated, 2),
    'final_price', case when v_fp.event_id is not null then jsonb_build_object(
        'amount',      v_fp.amount,
        'basis',       v_fp.basis,
        'note',        v_fp.note,
        'set_at',      v_fp.set_at,
        'set_by_name', (select full_name from profiles where id = v_fp.set_by),
        'stale',       not v_row.cancelled
                       and v_fp.basis is distinct from round(v_row.calculated, 2)) end,
    'payments',  v_pays,
    'can_manage', app.can_manage_event_payments(),
    'can_edit_income', v_can,
    'viperflow', case when v_link.event_id is not null
                      then jsonb_build_object('locked', v_link.sync_locked_at is not null) end,
    'income_categories', v_cats);
end $$;

revoke execute on function event_payment_summary(uuid) from anon, public;
grant  execute on function event_payment_summary(uuid) to authenticated;

-- ===== 6. מסך התשלומים: המחושב והסופי לצד כל אירוע ========================
--
-- גוף 0205 §8, ועוד שלוש עמודות בסוף. טיפוס ההחזרה משתנה, ולכן הפונקציה
-- נמחקת ונבנית מחדש באותה טרנזקציה (קריאה מהדפדפן הישן מקבלת עמודות עודפות,
-- ואינה נשברת).

drop function event_payments_list(date, date);

create function event_payments_list(p_from date, p_to date)
returns table (
  event_id        uuid,
  event_date      date,
  end_client_name text,
  event_number    text,
  customer_id     uuid,
  customer_name   text,
  customer_color  text,
  cancelled       boolean,
  logistics       numeric,
  income_share    numeric,
  due             numeric,
  paid            numeric,
  balance         numeric,
  payments_count  int,
  last_paid_at    date,
  calculated      numeric,
  final_price     numeric,
  final_stale     boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.can_view_event_payments() then
    raise exception 'אין לך הרשאה לצפות בתשלומי אירועים' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'טווח תאריכים לא תקין' using errcode = '22023';
  end if;
  -- אותה תקרה של הדשבורד: המסך מציג את הסיכום שלו מ-`event_payments_dashboard`,
  -- ושני טווחים מותרים שונים היו נותנים טבלה בלי סיכום.
  if p_to - p_from > 400 then
    raise exception 'טווח גדול מדי — עד שנה' using errcode = '22023';
  end if;

  return query
    select d.event_id, d.event_date, d.end_client_name, d.event_number,
           d.customer_id, c.name, c.color, d.cancelled,
           round(d.logistics, 2), round(d.income_share, 2),
           round(d.due, 2), round(d.paid, 2), round(d.balance, 2),
           d.payments_count::int, d.last_paid_at,
           round(d.calculated, 2),
           -- אירוע שבוטל אינו נספר במחיר הסופי שלו (סעיף 2)
           case when d.cancelled then null else d.final_price end,
           d.final_price is not null and not d.cancelled
             and d.final_basis is distinct from round(d.calculated, 2)
      from app.event_payment_dues d
      join customers c on c.id = d.customer_id
     where d.event_date between p_from and p_to
       and (not d.cancelled or d.paid <> 0)
     order by d.event_date, d.end_client_name;
end $$;

revoke execute on function event_payments_list(date, date) from anon, public;
grant  execute on function event_payments_list(date, date) to authenticated;

-- ===== 7. הסיכום: כמה אירועים במחיר סופי, וכמה זה זז מהחישוב ==============
--
-- גוף 0208 §1, ועוד: ‏`calculated` (סך החישוב בטווח), ‏`final_events`,
-- ‏`final_calculated` / ‏`final_total` (החישוב והמחיר הסופי של אותם אירועים),
-- ‏`final_delta` (ההפרש) ו-`final_stale`. אירוע שהמחיר הסופי שלו אפס נשאר
-- בסיכום — "לא קיבלתי כלום" הוא בדיוק מה שההשוואה צריכה להראות.

create or replace function event_payments_dashboard(
  p_from date, p_to date, p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_start date;
  v_out   jsonb;
begin
  if not app.can_view_event_payments() then return null; end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'טווח תאריכים לא תקין' using errcode = '22023';
  end if;
  if p_to - p_from > 400 then
    raise exception 'טווח גדול מדי לדשבורד' using errcode = '22023';
  end if;

  v_start := least(p_from, (date_trunc('month', p_to) - interval '11 months')::date);

  with d as (
    select * from app.event_payment_dues
     where event_date between v_start and p_to
       and (due <> 0 or paid <> 0 or (final_price is not null and not cancelled))
       and (p_customer_id is null or customer_id = p_customer_id)
  ), r as (
    select * from d where event_date between p_from and p_to
  ), f as (
    select * from r where final_price is not null and not cancelled
  )
  select jsonb_build_object(
    'due',          round(coalesce((select sum(due) from r), 0), 2),
    'paid',         round(coalesce((select sum(paid) from r), 0), 2),
    'unpaid',       round(coalesce((select sum(greatest(balance, 0)) from r), 0), 2),
    'events',       (select count(*) from r),
    'paid_events',  (select count(*) from r where due > 0 and balance <= 0),
    'open_events',  (select count(*) from r where balance > 0),
    'calculated',   round(coalesce((select sum(calculated) from r), 0), 2),
    'final_events', (select count(*) from f),
    'final_calculated', round(coalesce((select sum(calculated) from f), 0), 2),
    'final_total',  round(coalesce((select sum(final_price) from f), 0), 2),
    'final_delta',  round(coalesce((select sum(final_price - calculated) from f), 0), 2),
    'final_stale',  (select count(*) from f where final_basis is distinct from round(calculated, 2)),
    'customers',    (select coalesce(jsonb_agg(c.name order by c.name), '[]'::jsonb)
                       from customers c
                      where c.event_payments_enabled and c.deleted_at is null
                        and (p_customer_id is null or c.id = p_customer_id)),
    'customer_options', (select coalesce(jsonb_agg(jsonb_build_object(
                              'id', c.id, 'name', c.name, 'color', c.color) order by c.name), '[]'::jsonb)
                       from customers c
                      where c.event_payments_enabled and c.deleted_at is null),
    'months', (select coalesce(jsonb_agg(row_to_json(m) order by m.month), '[]'::jsonb) from (
        select date_trunc('month', event_date)::date      as month,
               count(*)                                   as events,
               round(sum(due), 2)                         as due,
               round(sum(paid), 2)                        as paid,
               round(sum(greatest(balance, 0)), 2)        as unpaid
          from d group by 1) m))
    into v_out;

  return v_out;
end $$;

revoke execute on function event_payments_dashboard(date, date, uuid) from anon, public;
grant  execute on function event_payments_dashboard(date, date, uuid) to authenticated;

-- ===== 8. הרווח: ההכנסה זזה בהפרש =======================================
--
-- גוף 0241 §1 מילה במילה, ועוד: סך ההפרשים (סופי − מחושב) של האירועים בטווח
-- נוסף להכנסה, ו-`final_price_events` / `final_price_delta` בתשובה — כדי
-- שהכרטיס יאמר שהם בפנים. ‏`app.profit_summary` (העטיפה) אינה משתנה.

create or replace function app.profit_summary_core(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v     jsonb;
  v_m   jsonb;
  v_pct numeric;
  v_rev numeric;
  v_fp_delta  numeric;
  v_fp_events int;
begin
  v_m := app.margin_summary_core(p_from, p_to);
  v_pct := coalesce((select (value ->> 'pct')::numeric
                       from app_settings where key = 'finance.employer_cost'), 0);

  -- סך הכנסות לפי פילוח הכנסות
  with 
  trans_sia as (
    select coalesce(sum(ei.amount), 0) as total
      from event_income ei
      join app.live_events e on e.id = ei.event_id and e.deleted_at is null
           and e.event_date between p_from and p_to
      join customers c on c.id = e.customer_id
      join income_categories ic on ic.id = ei.category_id
     where c.name = 'שיא עיצובים' and ic.name = 'הובלות'
  ),
  event_tasks as (
    select e.id as event_id, e.customer_id, c.name as customer_name,
           coalesce(c.commission_pct, 0) as commission_pct,
           coalesce(c.commission_min_event, 0) as commission_min_event,
           coalesce(sum(tp.price), 0) as task_sum
      from app.live_events e
      join customers c on c.id = e.customer_id
      left join app.live_tasks t on t.event_id = e.id and t.deleted_at is null
      left join app.task_revenue tp on tp.task_id = t.id
     where e.deleted_at is null
       and e.event_date between p_from and p_to
     group by e.id, e.customer_id, c.name, c.commission_pct, c.commission_min_event
    union all
    select null as event_id, t.customer_id, c.name as customer_name,
           0 as commission_pct, 0 as commission_min_event,
           sum(tp.price) as task_sum
      from app.live_tasks t
      join app.task_revenue tp on tp.task_id = t.id
      join customers c on c.id = t.customer_id
     where t.event_id is null and t.deleted_at is null
       and t.task_date between p_from and p_to
     group by t.customer_id, c.name
  ),
  cust_logistics as (
    select coalesce(sum(
             case 
               when (et.commission_pct > 0 or et.customer_name = 'קיסר') and et.task_sum > coalesce(et.commission_min_event, 2000) then
                 et.task_sum - round(et.task_sum * (case when et.commission_pct > 0 then et.commission_pct else 10 end) / 100, 2)
               else
                 et.task_sum
             end
           ), 0) as total
      from event_tasks et
  ),
  furn_new as (
    select coalesce(sum(ei.amount * 0.20), 0) as total
      from event_income ei
      join app.live_events e on e.id = ei.event_id and e.deleted_at is null
           and e.event_date between p_from and p_to
      join income_categories ic on ic.id = ei.category_id
     where ic.name = 'ריהוט חדש'
  ),
  furn_old as (
    select coalesce(sum(ei.amount * 0.70), 0) as total
      from event_income ei
      join app.live_events e on e.id = ei.event_id and e.deleted_at is null
           and e.event_date between p_from and p_to
      join income_categories ic on ic.id = ei.category_id
     where ic.name = 'ריהוט ישן'
  ),
  -- ‏0212: הכיסאות — העמלה שנקבעה ביד, כולה של וייפר (ועד שנקבעה, האחוז)
  furn_manual as (
    select coalesce(sum(app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount)), 0) as total
      from event_income ei
      join app.live_events e on e.id = ei.event_id and e.deleted_at is null
           and e.event_date between p_from and p_to
      join income_categories ic on ic.id = ei.category_id
     where ic.manual_commission
  )
  select round((select total from trans_sia) + (select total from cust_logistics) + (select total from furn_new) + (select total from furn_old) + (select total from furn_manual), 2)
    into v_rev;

  -- ‏0249: אירוע שנקבע לו מחיר סופי — ההכנסה זזה בהפרש (סופי − מחושב)
  select coalesce(sum(f.delta), 0), count(*) into v_fp_delta, v_fp_events
    from app.final_price_deltas_core(p_from, p_to) f;
  v_rev := round(v_rev + v_fp_delta, 2);

  v := jsonb_build_object(
    'revenue',      v_rev,
    'payroll',      v_m -> 'payroll',
    'employer_pct', v_pct,
    'payroll_with_employer',
      round(coalesce((v_m ->> 'payroll')::numeric, 0) * (1 + v_pct / 100), 2),
    'contractor',   v_m -> 'contractor',
    'profit',
      round(coalesce(v_rev, 0)
            - coalesce((v_m ->> 'payroll')::numeric, 0) * (1 + v_pct / 100)
            - coalesce((v_m ->> 'contractor')::numeric, 0), 2),
    'pct', case when coalesce(v_rev, 0) > 0
                then round((coalesce(v_rev, 0)
                            - coalesce((v_m ->> 'payroll')::numeric, 0) * (1 + v_pct / 100)
                            - coalesce((v_m ->> 'contractor')::numeric, 0))
                           / v_rev * 100, 1) end,
    'unrated_shifts', v_m -> 'unrated_shifts',
    'final_price_events', v_fp_events,
    'final_price_delta',  round(v_fp_delta, 2),
    'excludes_overhead', true);

  return v;
end $$;

comment on function app.profit_summary_core(date, date) is
  'הסקשן "רווח" של הדשבורד (finance.profit_summary, 0213) בלי שער (0241): הכנסות לפי '
  'הפילוח ועוד ההפרש של מחירים סופיים (0249), פחות שכר × (1 + עלות מעביד %) ופחות '
  'קבלנים. נשללת מכולם: השער אצל הקורא — app.profit_summary למשתמש, ומסך הקיר מאחורי '
  'סוד ב-Vault.';

revoke execute on function app.profit_summary_core(date, date) from public, anon, authenticated, service_role;

-- ===== 9. הדשבורד: פילוח ההכנסות מחלק את ההפרש בריהוט =====================
--
-- גוף 0241 מילה במילה; רק הסקשן `income.mix` משתנה (סעיף 4 בראש הקובץ).

create or replace function dashboard_sections(
  p_sections text[], p_from date, p_to date, p_opts jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_key    text;
  v_out    jsonb := '{}'::jsonb;
  v_bucket text := case when p_opts ->> 'bucket' in ('day','week','month')
                        then p_opts ->> 'bucket' else 'week' end;
  v_limit  int  := greatest(1, least(coalesce((p_opts ->> 'limit')::int, 12), 50));
  v_val    jsonb;
  v_m      jsonb;
  v_pct    numeric;
  v_margin boolean := app.has_all(array['dashboard.margin','dashboard.payroll',
                                        'dashboard.contractor_cost','pricing.revenue']);
  v_scoped boolean := exists (select 1 from app.scope_rows('tasks') where scope_type <> 'all');
  v_com_pct numeric;
  v_com_min numeric;
  v_rev    numeric;
begin
  if p_from is null or p_to is null then
    raise exception 'חסר טווח תאריכים' using errcode = '22023';
  end if;
  if p_to < p_from then
    raise exception 'טווח תאריכים הפוך' using errcode = '22023';
  end if;
  if p_to - p_from > 400 then
    raise exception 'טווח גדול מדי לדשבורד' using errcode = '22023';
  end if;
  if coalesce(array_length(p_sections, 1), 0) > 60 then
    raise exception 'יותר מדי סקשנים בבקשה אחת' using errcode = '22023';
  end if;

  foreach v_key in array coalesce(p_sections, '{}'::text[]) loop
    v_val := null;

    if v_key = 'revenue.trend' and app.has('pricing.revenue') then
      select coalesce(jsonb_agg(row_to_json(x) order by x.bucket), '[]') into v_val from (
        select u.bucket, round(sum(u.total), 2) as total from (
          select date_trunc(v_bucket, t.task_date)::date as bucket, sum(tp.price) as total
            from app.task_revenue tp
            join app.live_tasks t on t.id = tp.task_id and t.deleted_at is null
           where t.task_date between p_from and p_to
           group by 1
          union all
          select date_trunc(v_bucket, e.event_date)::date, sum(ei.amount)
            from event_income ei
            join app.live_events e on e.id = ei.event_id and e.deleted_at is null
           where e.event_date between p_from and p_to
           group by 1) u
         group by u.bucket) x;

    elsif v_key = 'revenue.forecast' and app.has('pricing.revenue') then
      select jsonb_build_object(
        'total', round(coalesce(sum(tp.price), 0)
                       + coalesce((select sum(ei.amount)
                                     from event_income ei
                                     join app.live_events e on e.id = ei.event_id and e.deleted_at is null
                                    where e.event_date > current_date), 0), 2),
        'tasks', count(*),
        'by_month', (select coalesce(jsonb_agg(row_to_json(y) order by y.bucket), '[]') from (
            select u.bucket, round(sum(u.total), 2) as total from (
              select date_trunc('month', t2.task_date)::date as bucket, sum(tp2.price) as total
                from app.task_revenue tp2
                join app.live_tasks t2 on t2.id = tp2.task_id and t2.deleted_at is null
               where t2.task_date > current_date
                group by 1
              union all
              select date_trunc('month', e2.event_date)::date, sum(ei2.amount)
                from event_income ei2
                join app.live_events e2 on e2.id = ei2.event_id and e2.deleted_at is null
               where e2.event_date > current_date
                group by 1) u
             group by u.bucket) y))
        into v_val
        from app.task_revenue tp
        join app.live_tasks t on t.id = tp.task_id and t.deleted_at is null
       where t.task_date > current_date;

    elsif v_key = 'pricing.quality' and app.has('pricing.view') then
      select jsonb_build_object(
        'total',    count(*),
        'unpriced', count(*) filter (where tp.task_id is null or tp.price = 0),
        'manual',   count(*) filter (where tp.is_manual),
        'auto',     count(*) filter (where tp.task_id is not null and not tp.is_manual and tp.price > 0),
        'unpriced_list', (select coalesce(jsonb_agg(row_to_json(y)), '[]') from (
            select t2.id, t2.task_date, coalesce(c2.name, t2.title, tt2.name) as label
              from app.live_tasks t2
              left join task_pricing tp2 on tp2.task_id = t2.id
              left join customers c2 on c2.id = t2.customer_id
              left join task_types tt2 on tt2.id = t2.task_type_id
             where t2.deleted_at is null and t2.task_date between p_from and p_to
               and (tp2.task_id is null or tp2.price = 0)
             order by t2.task_date desc limit 8) y))
        into v_val
        from app.live_tasks t
        left join task_pricing tp on tp.task_id = t.id
       where t.deleted_at is null and t.task_date between p_from and p_to;

    elsif v_key = 'cost.contractor' and app.has('dashboard.contractor_cost') then
      select jsonb_build_object(
        'expected',   round(coalesce(sum(tct.price), 0), 2),
        'paid',       round(coalesce(sum(coalesce(tct.paid_amount, tct.price))
                              filter (where tct.paid_at is not null), 0), 2),
        'unpaid',     round(coalesce(sum(tct.price) filter (where tct.paid_at is null), 0), 2),
        'unpaid_rows', count(*) filter (where tct.paid_at is null),
        'zero_rows',   count(*) filter (where tct.price = 0),
        'rows',        count(*),
        'aging', jsonb_build_object(
          'd0_30',  round(coalesce(sum(tct.price) filter (
                      where tct.paid_at is null and t.task_date > current_date - 30), 0), 2),
          'd31_60', round(coalesce(sum(tct.price) filter (
                      where tct.paid_at is null and t.task_date between current_date - 60 and current_date - 30), 0), 2),
          'd60',    round(coalesce(sum(tct.price) filter (
                      where tct.paid_at is null and t.task_date < current_date - 60), 0), 2)))
        into v_val
        from task_contractor_terms tct
        join app.live_tasks t on t.id = tct.task_id and t.deleted_at is null
       where t.task_date between p_from and p_to;

    elsif v_key = 'cost.by_contractor' and app.has('dashboard.contractor_cost') and app.has('contractors.view') then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select ct.name,
               round(sum(tct.price), 2) as expected,
               round(sum(coalesce(tct.paid_amount, tct.price)) filter (where tct.paid_at is not null), 2) as paid
          from task_contractor_terms tct
          join app.live_tasks t on t.id = tct.task_id and t.deleted_at is null
          join contractors ct on ct.id = tct.contractor_id
         where t.task_date between p_from and p_to
         group by ct.name order by 2 desc limit v_limit) x;

    elsif v_key = 'cost.contractor_unpaid' and app.has('dashboard.contractor_cost')
          and app.has('contractors.view_pricing') then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select t.id as task_id, t.task_date, ct.name as contractor, tct.price
          from task_contractor_terms tct
          join app.live_tasks t on t.id = tct.task_id and t.deleted_at is null
          join contractors ct on ct.id = tct.contractor_id
         where tct.paid_at is null and tct.price > 0 and t.task_date between p_from and p_to
         order by t.task_date limit v_limit) x;

    elsif v_key = 'cost.payroll' and app.has('dashboard.payroll') then
      v_val := app.payroll_summary(p_from, p_to);

    elsif v_key = 'cost.payroll_by_worker' and app.has('dashboard.payroll')
          and app.has('dashboard.all_workers') then
      v_val := app.payroll_by_worker(p_from, p_to, v_limit);

    elsif v_key = 'cost.payroll_trend' and app.has('dashboard.payroll') then
      v_val := app.payroll_trend(p_from, p_to, v_bucket);

    -- ── עלות מעביד: שכר מאושר כפול האחוז הגלובלי ─────────────────────────
    elsif v_key = 'cost.payroll_employer' and app.has('dashboard.payroll') then
      v_m := app.payroll_summary(p_from, p_to);
      v_pct := coalesce((select (value ->> 'pct')::numeric
                           from app_settings where key = 'finance.employer_cost'), 0);
      v_val := jsonb_build_object(
        'base',  v_m -> 'total',
        'pct',   v_pct,
        'total', round(coalesce((v_m ->> 'total')::numeric, 0) * (1 + v_pct / 100), 2),
        'unrated_shifts', v_m -> 'unrated_shifts');

    -- ── רווח גולמי: מימוש אחד, שני קוראים ─────────────────────────────────
    elsif v_key = 'margin.summary' and v_margin and not v_scoped then
      v_val := app.margin_summary(p_from, p_to);

    elsif v_key = 'margin.trend' and v_margin and not v_scoped then
      v_val := app.margin_trend(p_from, p_to, v_bucket);

    elsif v_key = 'margin.by_customer' and v_margin and not v_scoped and app.has('customers.view') then
      v_val := app.margin_by_customer(p_from, p_to, v_limit);

    -- ── סיכום רווח: סך הכנסות מהאירועים לפי הפילוח פחות הוצאות (שכר×מעביד + קבלנים) ─────
    elsif v_key = 'finance.profit_summary' and v_margin and not v_scoped then
      -- ‏0241: אותו חישוב בדיוק, מפונקציה אחת — הדשבורד ומסך הקיר קוראים לה
      v_val := app.profit_summary(p_from, p_to);

    -- ── הכנסות לפי קטגוריה ────────────────────────────────────────────────
    elsif v_key = 'income.by_category' and app.has('finance.income_view') then
      with cat as (
        select ic.id, ic.name, ic.family, ic.color, ic.sort_order, ic.manual_commission,
               round(coalesce(sum(ei.amount) filter (where e.id is not null), 0), 2) as total,
               -- ‏0212: החלק של וייפר — העמלה שנקבעה ביד, ועד שנקבעה האחוז
               round(coalesce(sum(app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount))
                                filter (where e.id is not null), 0), 2) as viper_share
          from income_categories ic
          left join event_income ei on ei.category_id = ic.id
          left join app.live_events e on e.id = ei.event_id and e.deleted_at is null
               and e.event_date between p_from and p_to
         group by ic.id, ic.name, ic.family, ic.color, ic.sort_order, ic.manual_commission
        having (ic.deleted_at is null and ic.is_active)
            or coalesce(sum(ei.amount) filter (where e.id is not null), 0) <> 0)
      select jsonb_build_object(
        'rows', coalesce((select jsonb_agg(row_to_json(c) order by c.sort_order) from cat c), '[]'::jsonb),
        'furniture_total', round(coalesce((select sum(total) from cat where family = 'furniture'), 0), 2),
        'logistics_total', round(coalesce((select sum(total) from cat where family = 'logistics'), 0), 2),
        'total', round(coalesce((select sum(total) from cat), 0), 2),
        'manual_commission_total',
          round(coalesce((select sum(viper_share) from cat where manual_commission), 0), 2))
        into v_val;

    -- ── פילוח הכנסות: הובלות שיא עיצובים, לוגיסטיקה לפי לקוח, ריהוט חדש (20%), ריהוט ישן (70%) ──
    elsif v_key = 'income.mix' and app.has('finance.income_view') and app.has('customers.view') then
      with 
      -- 1. הובלות של שיא עיצובים (100% להכנסות)
      trans_sia as (
        select 'הובלות שיא עיצובים' as label, ic.color as color, round(sum(ei.amount), 2) as total
          from event_income ei
          join app.live_events e on e.id = ei.event_id and e.deleted_at is null
               and e.event_date between p_from and p_to
          join customers c on c.id = e.customer_id
          join income_categories ic on ic.id = ei.category_id
         where c.name = 'שיא עיצובים' and ic.name = 'הובלות'
         group by ic.color
      ),
      -- 2. הכנסה לוגיסטיקה לפי לקוח (סך משימות האירועים; עבור קיסר פחות 10% מעל 2000 ש"ח לאירוע)
      event_tasks as (
        select e.id as event_id, e.customer_id, c.name as customer_name, c.color as customer_color,
               coalesce(c.commission_pct, 0) as commission_pct,
               coalesce(c.commission_min_event, 0) as commission_min_event,
               coalesce(sum(tp.price), 0) as task_sum
          from app.live_events e
          join customers c on c.id = e.customer_id
          left join app.live_tasks t on t.event_id = e.id and t.deleted_at is null
          left join app.task_revenue tp on tp.task_id = t.id
         where e.deleted_at is null
           and e.event_date between p_from and p_to
         group by e.id, e.customer_id, c.name, c.color, c.commission_pct, c.commission_min_event
        union all
        select null as event_id, t.customer_id, c.name as customer_name, c.color as customer_color,
               0 as commission_pct, 0 as commission_min_event,
               sum(tp.price) as task_sum
          from app.live_tasks t
          join app.task_revenue tp on tp.task_id = t.id
          join customers c on c.id = t.customer_id
         where t.event_id is null and t.deleted_at is null
           and t.task_date between p_from and p_to
         group by t.customer_id, c.name, c.color
      ),
      cust_logistics as (
        select 'לוגיסטיקה ' || et.customer_name as label,
               et.customer_color as color,
               round(sum(
                 case 
                   when (et.commission_pct > 0 or et.customer_name = 'קיסר') and et.task_sum > coalesce(et.commission_min_event, 2000) then
                     et.task_sum - round(et.task_sum * (case when et.commission_pct > 0 then et.commission_pct else 10 end) / 100, 2)
                   else
                     et.task_sum
                 end
               ), 2) as total
          from event_tasks et
         group by et.customer_name, et.customer_color
        having sum(et.task_sum) > 0
      ),
      -- 3–4. ריהוט חדש (20% להכנסות) וריהוט ישן (70%), לכל אירוע לחוד: ‏0249 —
      -- ההפרש של מחיר סופי (סופי − מחושב) מתחלק בין השניים לפי החלק של כל
      -- אחד באותו אירוע. הובלות, לוגיסטיקה והעמלות הידניות אינם זזים.
      furn_rows as (
        select ei.event_id, ic.name, ic.color,
               sum(ei.amount * case when ic.name = 'ריהוט חדש' then 0.20 else 0.70 end) as share
          from event_income ei
          join app.live_events e on e.id = ei.event_id and e.deleted_at is null
               and e.event_date between p_from and p_to
          join income_categories ic on ic.id = ei.category_id
         where ic.name in ('ריהוט חדש', 'ריהוט ישן')
         group by ei.event_id, ic.name, ic.color
      ),
      furn_ev as (
        select event_id, sum(share) as share from furn_rows group by event_id
      ),
      final_delta as (
        select fd.event_id, fd.delta from app.final_price_deltas(p_from, p_to) fd
      ),
      furn_adj as (
        select r.name, r.color,
               r.share + case when fe.share > 0
                              then coalesce(fd.delta, 0) * r.share / fe.share
                              else 0 end as total
          from furn_rows r
          join furn_ev fe on fe.event_id = r.event_id
          left join final_delta fd on fd.event_id = r.event_id
      ),
      furn_new as (
        select 'ריהוט חדש' as label, color, round(sum(total), 2) as total
          from furn_adj where name = 'ריהוט חדש'
         group by color
      ),
      furn_old as (
        select 'ריהוט ישן' as label, color, round(sum(total), 2) as total
          from furn_adj where name = 'ריהוט ישן'
         group by color
      ),
      -- ‏0249: אירוע במחיר סופי שאין בו ריהוט חדש או ישן — ההפרש בשורה משלו
      final_rest as (
        select 'התאמת מחיר סופי' as label, '#64748b' as color, round(sum(fd.delta), 2) as total
          from final_delta fd
         where not exists (select 1 from furn_ev fe where fe.event_id = fd.event_id and fe.share > 0)
        having count(*) > 0
      ),
      -- 5. ‏0212: עמלה שנקבעה ביד (כיסאות) — 100% להכנסות (ועד שנקבעה, האחוז)
      furn_manual as (
        select 'עמלת ' || ic.name as label, ic.color as color,
               round(sum(app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount)), 2) as total
          from event_income ei
          join app.live_events e on e.id = ei.event_id and e.deleted_at is null
               and e.event_date between p_from and p_to
          join income_categories ic on ic.id = ei.category_id
         where ic.manual_commission
         group by ic.name, ic.color
      ),
      all_mix as (
        select label, color, total from trans_sia
        union all
        select label, color, total from cust_logistics
        union all
        select label, color, total from furn_new
        union all
        select label, color, total from furn_old
        union all
        select label, color, total from furn_manual
        union all
        select label, color, total from final_rest
      )
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select label, color, total
          from all_mix
         where total > 0
         order by total desc limit v_limit
      ) x;

    -- ── תשלום לוויפר: מה שהלקוחות חייבים, מה ששולם, והיתרה ───────────────
    elsif v_key = 'finance.receivables' and app.has('finance.receipts_view')
          and app.has('finance.income_view') then
      with rev as (
        select u.cid, sum(u.amount) as owed from (
          select e.customer_id as cid, ei.amount
            from event_income ei
            join app.live_events e on e.id = ei.event_id and e.deleted_at is null
           where e.event_date between p_from and p_to
          union all
          select t.customer_id, tp.price
            from app.task_revenue tp
            join app.live_tasks t on t.id = tp.task_id and t.deleted_at is null
           where t.task_date between p_from and p_to) u
         group by u.cid),
      rec as (
        select r.customer_id as cid, sum(r.amount) as paid, count(*) as cnt
          from receipts r
         where r.deleted_at is null and r.received_at between p_from and p_to
         group by r.customer_id)
      select jsonb_build_object(
        'owed',   round(coalesce((select sum(owed) from rev), 0), 2),
        'paid',   round(coalesce((select sum(paid) from rec), 0), 2),
        'unpaid', round(coalesce((select sum(owed) from rev), 0)
                        - coalesce((select sum(paid) from rec), 0), 2),
        'receipts_count', coalesce((select sum(cnt) from rec), 0),
        'by_customer', case when app.has('customers.view') then
          (select coalesce(jsonb_agg(row_to_json(y)), '[]') from (
             select c.name, c.color,
                    round(coalesce(v.owed, 0), 2) as owed,
                    round(coalesce(p.paid, 0), 2) as paid,
                    round(coalesce(v.owed, 0) - coalesce(p.paid, 0), 2) as unpaid
               from customers c
               left join rev v on v.cid = c.id
               left join rec p on p.cid = c.id
              where c.deleted_at is null and (v.cid is not null or p.cid is not null)
              order by 3 desc limit v_limit) y)
          else null end)
        into v_val;

    -- ── הכנסות לשיא עיצובים: 80% מריהוט חדש ו-30% מריהוט ישן עם פילוח ────
    elsif v_key = 'finance.client_share' and app.has('finance.income_view') then
      select jsonb_build_object(
        'total', round(coalesce(sum(case 
                    when ic.name = 'ריהוט חדש' then ei.amount * 0.80
                    when ic.name = 'ריהוט ישן' then ei.amount * 0.30
                    else ei.amount - app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount)
                  end), 0), 2),
        'furniture_new_share', round(coalesce(sum(case when ic.name = 'ריהוט חדש' then ei.amount * 0.80 else 0 end), 0), 2),
        'furniture_old_share', round(coalesce(sum(case when ic.name = 'ריהוט ישן' then ei.amount * 0.30 else 0 end), 0), 2),
        'furniture_new_raw', round(coalesce(sum(case when ic.name = 'ריהוט חדש' then ei.amount else 0 end), 0), 2),
        'furniture_old_raw', round(coalesce(sum(case when ic.name = 'ריהוט ישן' then ei.amount else 0 end), 0), 2),
        -- ‏0212: הכיסאות — הסכום, העמלה שנקבעה ביד, ומה שנשאר ללקוח
        'chairs_raw', round(coalesce(sum(case when ic.manual_commission then ei.amount else 0 end), 0), 2),
        'chairs_commission', round(coalesce(sum(case when ic.manual_commission
                                                      then app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount)
                                                      else 0 end), 0), 2),
        'chairs_share', round(coalesce(sum(case when ic.manual_commission
                                                 then ei.amount - app.income_viper_share(ei.amount, ei.viper_share_pct, ei.commission_amount)
                                                 else 0 end), 0), 2),
        -- ‏0213: אותו פירוט לכל קטגוריה ידנית בנפרד — כיסאות, פריטים חופשיים
        'manual_rows', (select coalesce(jsonb_agg(jsonb_build_object(
                           'name', m.name, 'raw', m.raw, 'commission', m.commission,
                           'share', m.raw - m.commission) order by m.sort_order), '[]'::jsonb)
                          from (select ic3.name, ic3.sort_order,
                                       round(sum(ei3.amount), 2) as raw,
                                       round(sum(app.income_viper_share(ei3.amount, ei3.viper_share_pct,
                                                                        ei3.commission_amount)), 2) as commission
                                  from event_income ei3
                                  join app.live_events e3 on e3.id = ei3.event_id and e3.deleted_at is null
                                       and e3.event_date between p_from and p_to
                                  join customers c3 on c3.id = e3.customer_id
                                  join income_categories ic3 on ic3.id = ei3.category_id
                                 where c3.name = 'שיא עיצובים' and ic3.manual_commission
                                 group by ic3.name, ic3.sort_order) m),
        'rows', case when app.has('customers.view') then
          (select coalesce(jsonb_agg(row_to_json(y)), '[]') from (
             select c.name, c.color,
                    round(sum(case 
                      when c.name = 'שיא עיצובים' and ic2.name = 'ריהוט חדש' then ei2.amount * 0.80
                      when c.name = 'שיא עיצובים' and ic2.name = 'ריהוט ישן' then ei2.amount * 0.30
                      else ei2.amount - app.income_viper_share(ei2.amount, ei2.viper_share_pct, ei2.commission_amount)
                    end), 2) as total
               from event_income ei2
               join app.live_events e2 on e2.id = ei2.event_id and e2.deleted_at is null
                    and e2.event_date between p_from and p_to
               join customers c on c.id = e2.customer_id
               join income_categories ic2 on ic2.id = ei2.category_id
              group by c.name, c.color
             having sum(case 
                      when c.name = 'שיא עיצובים' and ic2.name = 'ריהוט חדש' then ei2.amount * 0.80
                      when c.name = 'שיא עיצובים' and ic2.name = 'ריהוט ישן' then ei2.amount * 0.30
                      else ei2.amount - app.income_viper_share(ei2.amount, ei2.viper_share_pct, ei2.commission_amount)
                    end) <> 0
              order by 3 desc limit v_limit) y)
          else null end)
        into v_val
        from event_income ei
        join app.live_events e on e.id = ei.event_id and e.deleted_at is null
             and e.event_date between p_from and p_to
        join customers c on c.id = e.customer_id
        join income_categories ic on ic.id = ei.category_id
       where c.name = 'שיא עיצובים';

    -- ── עמלה לקיסר: 10% מאירועים של קיסר שסך כל המשימות של האירוע מעל 2000 ש"ח ──
    elsif v_key = 'finance.keisar_commission' and app.has('finance.income_view') then
      with ev as (
        select e.id,
               coalesce(sum(tp.price), 0) as task_sum
          from app.live_events e
          join customers c on c.id = e.customer_id
          left join app.live_tasks t on t.event_id = e.id and t.deleted_at is null
          left join app.task_revenue tp on tp.task_id = t.id
         where c.name = 'קיסר' and e.deleted_at is null
           and e.event_date between p_from and p_to
         group by e.id
      ),
      qualifying as (
        select ev.task_sum, round(ev.task_sum * 0.10, 2) as commission
          from ev
         where ev.task_sum > 2000
      )
      select jsonb_build_object(
        'total', round(coalesce(sum(commission), 0), 2),
        'events_count', count(*),
        'tasks_total', round(coalesce(sum(task_sum), 0), 2)
      ) into v_val from qualifying;

    elsif v_key = 'tasks.by_type' then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select tt.name, count(*) as cnt
          from app.live_tasks t join task_types tt on tt.id = t.task_type_id
         where t.deleted_at is null and t.task_date between p_from and p_to
         group by tt.name order by 2 desc limit v_limit) x;

    elsif v_key = 'tasks.by_method' then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select em.name, count(*) as cnt
          from app.live_tasks t join execution_methods em on em.id = t.execution_method_id
         where t.deleted_at is null and t.task_date between p_from and p_to
         group by em.name order by 2 desc limit v_limit) x;

    elsif v_key = 'tasks.trend' then
      select coalesce(jsonb_agg(row_to_json(x) order by x.bucket), '[]') into v_val from (
        select bucket, sum(tasks) as tasks, sum(events) as events from (
          select date_trunc(v_bucket, t.task_date)::date as bucket, count(*) as tasks, 0 as events
            from app.live_tasks t where t.deleted_at is null and t.task_date between p_from and p_to
           group by 1
          union all
          select date_trunc(v_bucket, e.event_date)::date, 0, count(*)
            from app.live_events e where e.deleted_at is null and e.event_date between p_from and p_to
           group by 1) u
         group by bucket) x;

    elsif v_key = 'tasks.understaffed'
          and (app.has('dashboard.all_workers') or app.has('tasks.assign.worker')) then
      select jsonb_build_object(
        'count', count(*),
        'rows', (select coalesce(jsonb_agg(row_to_json(y)), '[]') from (
            select t2.id, t2.task_date, coalesce(c2.name, t2.title) as label,
                   t2.worker_count as needed,
                   ((select count(*) from task_assignments a2
                      where a2.task_id = t2.id and a2.role = 'worker')
                    + (select count(*) from task_contractor_workers cw2
                        where cw2.task_id = t2.id)) as assigned
              from app.live_tasks t2
              left join customers c2 on c2.id = t2.customer_id
              join statuses s2 on s2.id = t2.status_id
             where t2.deleted_at is null and t2.task_date between p_from and p_to
               and not s2.is_terminal and t2.worker_count > 0
               and ((select count(*) from task_assignments a3
                      where a3.task_id = t2.id and a3.role = 'worker')
                    + (select count(*) from task_contractor_workers cw3
                        where cw3.task_id = t2.id)) < t2.worker_count
             order by t2.task_date limit 8) y))
        into v_val
        from app.live_tasks t
        join statuses s on s.id = t.status_id
       where t.deleted_at is null and t.task_date between p_from and p_to
         and not s.is_terminal and t.worker_count > 0
         and ((select count(*) from task_assignments a
                where a.task_id = t.id and a.role = 'worker')
              + (select count(*) from task_contractor_workers cw
                  where cw.task_id = t.id)) < t.worker_count;

    elsif v_key = 'tasks.no_truck' then
      select jsonb_build_object('count', count(*)) into v_val
        from app.live_tasks t join statuses s on s.id = t.status_id
       where t.deleted_at is null and t.task_date between p_from and p_to
         and not s.is_terminal
         and coalesce(cardinality(t.truck_ids), 0) = 0 and t.truck_free_text is null;

    elsif v_key = 'fleet.utilization' then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select tr.name,
               count(distinct t.task_date) as days,
               count(*) as tasks
          from app.live_tasks t
          cross join lateral unnest(t.truck_ids) as u(truck_id)
          join trucks tr on tr.id = u.truck_id
         where t.deleted_at is null and t.task_date between p_from and p_to
         group by tr.name order by 2 desc limit v_limit) x;

    elsif v_key = 'events.by_customer' and app.has('customers.view') then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select c.name, c.color, count(*) as cnt
          from app.live_events e join customers c on c.id = e.customer_id
         where e.deleted_at is null and e.event_date between p_from and p_to
         group by c.name, c.color order by 3 desc limit v_limit) x;

    elsif v_key = 'events.funnel' then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select s.name, s.color, count(*) as cnt
          from events e join statuses s on s.id = e.status_id
         where e.deleted_at is null and e.event_date between p_from and p_to
         group by s.name, s.color, s.sort_order order by s.sort_order) x;

    elsif v_key = 'events.volume' and app.has('customers.view') then
      select jsonb_build_object(
        'volume_m', round(coalesce(sum(e.volume_m), 0), 2),
        'trucks',   coalesce(sum(e.truck_count), 0),
        'events',   count(*),
        'by_customer', (select coalesce(jsonb_agg(row_to_json(y)), '[]') from (
            select c2.name, c2.color,
                   round(coalesce(sum(e2.volume_m), 0), 2) as volume_m,
                   coalesce(sum(e2.truck_count), 0) as trucks
              from app.live_events e2 join customers c2 on c2.id = e2.customer_id
             where e2.deleted_at is null and e2.event_date between p_from and p_to
             group by c2.name, c2.color order by 3 desc limit v_limit) y))
        into v_val
        from app.live_events e
        where e.deleted_at is null and e.event_date between p_from and p_to;

    elsif v_key = 'customers.leaderboard' and app.has('customers.view') then
      select coalesce(jsonb_agg(row_to_json(x) order by x.events desc), '[]') into v_val from (
        select c.name, c.color,
               count(distinct e.id) as events,
               count(distinct t.id) as tasks,
               case when app.has('pricing.revenue')
                    then round(coalesce(sum(distinct_price.price), 0)
                               + coalesce((select sum(ei.amount)
                                             from event_income ei
                                             join app.live_events e3 on e3.id = ei.event_id
                                              and e3.deleted_at is null
                                              and e3.event_date between p_from and p_to
                                            where e3.customer_id = c.id), 0), 2) end as revenue,
               max(e.event_date) as last_event
          from customers c
          left join app.live_events e on e.customer_id = c.id and e.deleted_at is null
               and e.event_date between p_from and p_to
          left join app.live_tasks t on t.customer_id = c.id and t.deleted_at is null
               and t.task_date between p_from and p_to
          left join lateral (
            select tp.price from app.task_revenue tp where tp.task_id = t.id) distinct_price on true
         where c.deleted_at is null
         group by c.id, c.name, c.color
        having count(distinct e.id) > 0 or count(distinct t.id) > 0
         limit v_limit) x;

    elsif v_key = 'customers.inactive' and app.has('customers.view') then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select c.name, c.color,
               (select max(e2.event_date) from app.live_events e2
                 where e2.customer_id = c.id and e2.deleted_at is null) as last_event
          from customers c
         where c.deleted_at is null and c.is_active
           and not exists (select 1 from app.live_events e where e.customer_id = c.id
                             and e.deleted_at is null and e.event_date between p_from and p_to)
         order by 3 desc nulls last limit v_limit) x;

    elsif v_key = 'attendance.hours' and app.has('attendance.view_all') then
      select jsonb_build_object(
        'actual_hours', round(coalesce(sum(e.actual_hours), 0), 2),
        'shifts',       count(*),
        'workers',      count(distinct e.profile_id))
        into v_val
        from attendance_entries e
       where e.deleted_at is null and e.status = 'approved'
         and e.work_date between p_from and p_to;

    elsif v_key = 'attendance.hours_by_worker' and app.has('attendance.view_all') then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select p.full_name as name, round(sum(e.actual_hours), 2) as hours
          from attendance_entries e join profiles p on p.id = e.profile_id
         where e.deleted_at is null and e.status = 'approved'
           and e.work_date between p_from and p_to
         group by p.full_name order by 2 desc nulls last limit v_limit) x;

    elsif v_key = 'attendance.pending' and app.has('attendance.approve_entry') then
      select jsonb_build_object(
        'count', count(*),
        'hours', round(coalesce(sum(e.actual_hours), 0), 2),
        'rows', (select coalesce(jsonb_agg(row_to_json(y)), '[]') from (
            select e2.id, e2.work_date, p2.full_name, e2.actual_hours
              from attendance_entries e2 join profiles p2 on p2.id = e2.profile_id
             where e2.deleted_at is null and e2.status = 'pending'
             order by e2.work_date limit 8) y))
        into v_val
        from attendance_entries e
       where e.deleted_at is null and e.status = 'pending';

    elsif v_key = 'attendance.flags' and app.has('attendance.view_all') then
      select coalesce(jsonb_agg(row_to_json(x)), '[]') into v_val from (
        select f as flag, count(*) as cnt
          from attendance_entries e, unnest(e.flags) as f
         where e.deleted_at is null and e.work_date between p_from and p_to
         group by f order by 2 desc) x;

    elsif v_key = 'attendance.active_and_recent' and (app.has('attendance.view_all') or exists (select 1 from profiles where user_id = auth.uid() and is_admin)) then
      select jsonb_build_object(
        'active_count', count(*) filter (where e.clock_out_at is null),
        'total_count', count(*),
        'shifts', coalesce(jsonb_agg(jsonb_build_object(
          'id', e.id,
          'profile_id', e.profile_id,
          'worker_name', p.full_name,
          'phone', p.phone,
          'work_site', e.work_site,
          'task_or_event', (
            select coalesce(ev.end_client_name, t.title, ev.location_text)
            from tasks t left join events ev on ev.id = t.event_id
            where t.id = e.task_ids[1] limit 1
          ),
          'clock_in_at', e.clock_in_at,
          'clock_out_at', e.clock_out_at,
          'is_active', (e.clock_out_at is null),
          'status', e.status,
          'actual_hours', e.actual_hours,
          'duration_minutes', case
            when e.clock_out_at is not null then round(extract(epoch from (e.clock_out_at - e.clock_in_at)) / 60)
            else round(extract(epoch from (now() - e.clock_in_at)) / 60)
          end
        ) order by
          (e.clock_out_at is null) desc,
          e.clock_in_at desc
        ), '[]'::jsonb)
      ) into v_val
      from (
        select * from attendance_entries
        where deleted_at is null
          and (clock_out_at is null or clock_out_at >= now() - interval '24 hours' or clock_in_at >= now() - interval '24 hours')
        order by (clock_out_at is null) desc, clock_in_at desc
        limit 50
      ) e
      join profiles p on p.id = e.profile_id;

    elsif v_key = 'hr.headcount' and app.has('dashboard.all_workers') then
      select jsonb_build_object(
        'active', count(*) filter (where p.is_active),
        'staff',  count(*) filter (where p.is_active and p.user_kind = 'staff'))
        into v_val
        from profiles p where p.deleted_at is null;

    elsif v_key = 'spend.summary' and app.has('finance.customer_spend') then
      select jsonb_build_object(
        'total', round(coalesce(sum(tp.price), 0), 2),
        'tasks', count(*),
        'by_event', (select coalesce(jsonb_agg(row_to_json(y) order by y.total desc), '[]') from (
            select e2.id, e2.event_date,
                   coalesce(nullif(e2.end_client_name, ''), 'אירוע ' || e2.event_number) as label,
                   round(sum(tp2.price), 2) as total
              from app.task_revenue tp2
              join app.live_tasks t2 on t2.id = tp2.task_id and t2.deleted_at is null
              join app.live_events e2 on e2.id = t2.event_id and e2.deleted_at is null
             where t2.task_date between p_from and p_to and tp2.price > 0
             group by e2.id, e2.event_date, e2.end_client_name, e2.event_number
             order by 4 desc limit v_limit) y),
        'by_bucket', (select coalesce(jsonb_agg(row_to_json(z) order by z.bucket), '[]') from (
            select date_trunc(v_bucket, t3.task_date)::date as bucket,
                   round(sum(tp3.price), 2) as total
              from app.task_revenue tp3
              join app.live_tasks t3 on t3.id = tp3.task_id and t3.deleted_at is null
             where t3.task_date between p_from and p_to
             group by 1) z))
        into v_val
        from app.task_revenue tp
        join app.live_tasks t on t.id = tp.task_id and t.deleted_at is null
       where t.task_date between p_from and p_to;

    elsif v_key = 'customer.monthly' and app.has('finance.customer_monthly')
          and app.customer_id() is not null then
      select c.commission_pct, coalesce(c.commission_min_event, 0)
        into v_com_pct, v_com_min
        from customers c where c.id = app.customer_id();

      with ev as (
        select e.id, e.event_date,
               date_trunc('month', e.event_date)::date as month,
               coalesce((select sum(tr.price)
                           from app.live_tasks t
                           join app.task_revenue tr on tr.task_id = t.id
                          where t.event_id = e.id and t.deleted_at is null), 0) as total
          from app.live_events e
         where e.deleted_at is null
           and e.event_date between
                 least(p_from, (date_trunc('month', p_to) - interval '11 months')::date) and p_to
      ), ec as (
        select ev.*,
               case when v_com_pct is null or ev.total <= v_com_min then 0
                    else round(ev.total * v_com_pct / 100, 2) end as commission,
               (v_com_pct is null or ev.total > 0) as billed
          from ev
      )
      select jsonb_build_object(
        'events',     (select count(*) from ec where billed and event_date between p_from and p_to),
        'total',      (select round(coalesce(sum(total), 0), 2)
                         from ec where billed and event_date between p_from and p_to),
        'commission', case when v_com_pct is null then null
                           else (select round(coalesce(sum(commission), 0), 2)
                                   from ec where event_date between p_from and p_to) end,
        'commission_pct', v_com_pct,
        'commission_min', v_com_min,
        'months', (select coalesce(jsonb_agg(row_to_json(m) order by m.month), '[]') from (
            select month,
                   count(*)             as events,
                   round(sum(total), 2) as total,
                   case when v_com_pct is null then null
                        else round(sum(commission), 2) end as commission
              from ec where billed group by month) m))
        into v_val;

    elsif v_key = 'fleet.status' and app.has('fleet.view') then
      select jsonb_build_object(
        'total',     count(*),
        'active',    count(*) filter (where status = 'active'),
        'in_garage', count(*) filter (where status = 'in_garage'),
        'inactive',  count(*) filter (where status = 'inactive'))
        into v_val
        from vehicles where deleted_at is null and status <> 'sold';

    elsif v_key = 'fleet.documents_expiring'
          and app.has('fleet.view') and app.has('fleet.docs_view') then
      select coalesce(jsonb_agg(row_to_json(x) order by x.expires_at), '[]') into v_val from (
        select v.id as vehicle_id, v.name, v.plate_number,
               s.kind_name, s.expires_at, s.days_left, s.status
          from vehicle_document_status s
          join vehicles v on v.id = s.vehicle_id
         where s.deleted_at is null and v.deleted_at is null and v.status <> 'sold'
           and s.status in ('expired', 'expiring')
         order by s.expires_at limit v_limit) x;

    end if;

    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;

  return v_out;
end $$;

revoke execute on function dashboard_sections(text[], date, date, jsonb) from anon, public;
grant  execute on function dashboard_sections(text[], date, date, jsonb) to authenticated;
