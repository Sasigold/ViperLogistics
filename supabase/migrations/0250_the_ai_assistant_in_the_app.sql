-- 0250: עוזר ה-AI בתוך האפליקציה — למנהלי מערכת בלבד
--
-- בקשת הבעלים: צ'אט AI שעונה על שאלות ("מי עבד ביום שלישי?", "מתי צפוי לי
-- עומס כבד?", "איזה משימות היו?"), נותן סיכום עם תובנות, ומבצע עבודה ("תשבץ
-- לי עובדים לשבוע הקרוב", "תיקח את השעות של שלומי ותחיל אותן על איציק"). זמין
-- רק למנהלי מערכת, ועובד על Claude Haiku.
--
-- המנוע הוא של עוזר הוואטסאפ (0236): אותם כלים, כל כלי רץ בשם המשתמש (RLS,
-- ‏`app.has`, ‏`app.require` והטריגרים פוסקים כמו בדפדפן), וכל שינוי מוכן קודם,
-- נבדק בהרצת ניסיון שמתבטלת, ורץ רק אחרי "אשר". הקוד בפונקציית הקצה
-- `assistant-chat` ‏(`docs/ASSISTANT.md`). כאן רק מה שהמסד צריך:
--
--   1. **המפתח** `assistant.chat` עם `applies_to` ריק — כמו `command.view`
--      ו-`invoices.manage` (0227, ‏0233): מאז 0214 מפתח שאינו חל על אף סוג
--      משתמש נפתח רק למנהלי מערכת, ואין שכבה (תפקיד, הרשאה אישית) שמעניקה אותו.
--   2. **השינוי שממתין לאישור** (`assistant_pending`, סגורה): מה שהמשתמש ראה
--      בחלונית הוא מה שירוץ — הפעולות נשמרות בשרת, ולא נשלחות חזרה מהדפדפן.
--      אחת פתוחה לכל משתמש (חדשה מחליפה), 15 דקות, נתפסת פעם אחת.
--   3. **יומן השימוש** (`assistant_usage`): מודל, טוקנים, כלים, סבבים, זמן —
--      **בלי טקסט**. השיחה עצמה נשמרת בדפדפן בלבד (בחירת הבעלים). משמש לתקרה
--      של הודעות לשעה ולמעקב עלות; מנהלי מערכת קוראים אותו.
--   4. **שאילתה חופשית** (`app.assistant_query`): "כל שאלה על המערכת" — מה
--      שאין לו כלי מוכן נענה בשאילתת SELECT אחת שהעוזר כותב, בשם המשתמש,
--      בקריאה בלבד. הבעלים של הפונקציה הוא authenticated, ובתוך security
--      definer אי אפשר לשנות role — כך השאילתה לא יוצאת מההרשאות של המשתמש.
--   5. **הסיכום היומי** (`assistant_digests`, הגדרות `assistant.digest`):
--      בשעה קבועה (ברירת מחדל 07:30) כל מנהל מקבל התראה עם מה שדחוף — צוות
--      ושיבוץ, נוכחות, כסף, רכבים ואינטגרציות. pg_cron → פונקציית הקצה
--      `assistant-digest` → שורה אחת למנהל ליום + `app.notify`.
--
-- הפונקציות של 2–3 ושל התזמון פנימיות: רק החיבור של פונקציית הקצה (service)
-- קורא להן. לחלונית: `assistant_digest_today/seen/settings_save` (מנהלים).
-- ‏`app.notification_link` מוגדרת מחדש (0236 + שורה). אין כאן `drop` ואין
-- `delete`.

-- ===== 1. המפתח ============================================================

select app.register_permission('assistant.chat', 'assistant', 'עוזר AI',
  'צ''אט ה-AI שבתוך האפליקציה: שאלות, תובנות ושינויים שמחכים לאישור. פתוח למנהלי מערכת בלבד — '
  'אין שכבה שמעניקה אותו לאחרים',
  'access', false, false, array[]::user_kind[], null, 20);

-- ===== 2. השינוי שממתין לאישור ==============================================

create table assistant_pending (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id),
  ops         jsonb not null,
  preview     text[] not null default '{}',
  links       text[] not null default '{}',
  status      text not null default 'pending'
              check (status in ('pending', 'running', 'done', 'failed', 'cancelled', 'superseded', 'expired')),
  result      jsonb,
  error       text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '15 minutes',
  finished_at timestamptz,
  constraint assistant_pending_ops_array check (jsonb_typeof(ops) = 'array' and jsonb_array_length(ops) > 0)
);

create index assistant_pending_open on assistant_pending (profile_id) where status = 'pending';

alter table assistant_pending enable row level security;
-- סגורה: אין מדיניות, ואין הרשאה ל-anon או ל-authenticated
revoke all on assistant_pending from anon, authenticated, public;

comment on table assistant_pending is
  'עוזר ה-AI (0250): השינויים שהוכנו ומחכים ל"אשר" בחלונית. נכתבת ונקראת רק דרך '
  'app.assistant_pending_* מחיבור השירות של assistant-chat.';

/* שינוי חדש מחליף את מה שחיכה: בחלונית יש תמיד לכל היותר אחד. */
create or replace function app.assistant_pending_put(
  p_profile uuid, p_ops jsonb, p_preview text[], p_links text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_superseded uuid[];
  v_row assistant_pending;
begin
  with s as (
    update assistant_pending
       set status = 'superseded', finished_at = now()
     where profile_id = p_profile and status = 'pending'
    returning id)
  select coalesce(array_agg(id), '{}') into v_superseded from s;

  insert into assistant_pending (profile_id, ops, preview, links)
  values (p_profile, p_ops, coalesce(p_preview, '{}'), coalesce(p_links, '{}'))
  returning * into v_row;

  return jsonb_build_object('id', v_row.id, 'expires_at', v_row.expires_at, 'superseded', to_jsonb(v_superseded));
end $$;

/* מה שממתין עכשיו (להקשר של ההודעה הבאה), או null. מה שפג — מסומן. */
create or replace function app.assistant_pending_open(p_profile uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_row assistant_pending;
begin
  update assistant_pending
     set status = 'expired', finished_at = now()
   where profile_id = p_profile and status = 'pending' and expires_at <= now();

  select * into v_row from assistant_pending
   where profile_id = p_profile and status = 'pending'
   order by created_at desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('id', v_row.id, 'preview', to_jsonb(v_row.preview), 'links', to_jsonb(v_row.links),
                            'expires_at', v_row.expires_at);
end $$;

/*
 * "אשר": תופס את השינוי פעם אחת ומחזיר את הפעולות שלו. הקריאה רצה באותה
 * טרנזקציה של הביצוע: לחיצה כפולה מחכה לנעילה של השורה ואז רואה שכבר טופל.
 * השגיאות (בעברית) הן מה שהמשתמש רואה; הקוד מבחין ביניהן ב-errcode.
 */
create or replace function app.assistant_pending_claim(p_id uuid, p_profile uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_row assistant_pending;
begin
  select * into v_row from assistant_pending
   where id = p_id and profile_id = p_profile
   for update;
  if not found then
    raise exception 'השינוי לא נמצא' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'השינוי הזה כבר טופל' using errcode = '55000';
  end if;
  if v_row.expires_at <= now() then
    update assistant_pending set status = 'expired', finished_at = now() where id = p_id;
    raise exception 'עברו יותר מ-15 דקות, והשינוי כבר לא בתוקף. בקש אותו שוב' using errcode = '55000';
  end if;
  update assistant_pending set status = 'running' where id = p_id;
  return jsonb_build_object('ops', v_row.ops, 'preview', to_jsonb(v_row.preview));
end $$;

/* הסוף של "אשר": הצליח (עם מה שבוצע) או נכשל (עם הסיבה). */
create or replace function app.assistant_pending_finish(p_id uuid, p_ok boolean, p_result jsonb, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update assistant_pending
     set status = case when p_ok then 'done' else 'failed' end,
         result = p_result,
         error = case when p_ok then null else left(p_error, 2000) end,
         finished_at = now()
   where id = p_id and status in ('pending', 'running');
end $$;

/* "בטל" — רק של מי שביקש, ורק מה שעוד ממתין. */
create or replace function app.assistant_pending_cancel(p_id uuid, p_profile uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update assistant_pending
     set status = 'cancelled', finished_at = now()
   where id = p_id and profile_id = p_profile and status = 'pending';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ===== 3. יומן השימוש =======================================================

create table assistant_usage (
  id            bigint generated always as identity primary key,
  profile_id    uuid not null references profiles(id),
  at            timestamptz not null default now(),
  kind          text not null check (kind in ('turn', 'confirm', 'brief')),
  model         text,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  cache_read    int not null default 0,
  cache_write   int not null default 0,
  rounds        int not null default 0,
  tools         text[] not null default '{}',
  stop          text,
  prepared      int not null default 0,
  ms            int,
  error         text
);

create index assistant_usage_recent on assistant_usage (profile_id, at desc);

alter table assistant_usage enable row level security;
revoke all on assistant_usage from anon, authenticated, public;
grant select on assistant_usage to authenticated;

create policy assistant_usage_read on assistant_usage
  for select to authenticated
  using ((select app.is_admin()));

comment on table assistant_usage is
  'עוזר ה-AI (0250): שורה לכל הודעה, אישור או כרטיס פתיחה — מודל, טוקנים, כלים וזמן, '
  'בלי טקסט. נכתבת מחיבור השירות; מנהלי מערכת קוראים.';

/* התקרה: עד 120 הודעות לשעה לאדם (וואטסאפ: 60). אישורים וכרטיסים לא נספרים. */
create or replace function app.assistant_turn_allowed(p_profile uuid, p_limit int default 120)
returns boolean language sql stable security definer set search_path = public as $$
  select count(*) < p_limit
    from assistant_usage
   where profile_id = p_profile and kind = 'turn' and at > now() - interval '1 hour'
$$;

create or replace function app.assistant_usage_log(
  p_profile uuid, p_kind text, p_model text, p_usage jsonb, p_rounds int, p_tools text[],
  p_stop text, p_prepared int, p_ms int, p_error text)
returns void language sql security definer set search_path = public as $$
  insert into assistant_usage (profile_id, kind, model, input_tokens, output_tokens, cache_read, cache_write,
                               rounds, tools, stop, prepared, ms, error)
  values (p_profile, p_kind, p_model,
          coalesce((p_usage ->> 'input')::int, 0), coalesce((p_usage ->> 'output')::int, 0),
          coalesce((p_usage ->> 'cacheRead')::int, 0), coalesce((p_usage ->> 'cacheWrite')::int, 0),
          coalesce(p_rounds, 0), coalesce(p_tools, '{}'), p_stop, coalesce(p_prepared, 0), p_ms, left(p_error, 2000))
$$;

-- ===== 4. מי מריץ ===========================================================
--
-- כולן פנימיות. ‏authenticated לא מריץ אף אחת: מי שמשתמש בעוזר עובר דרך
-- פונקציית הקצה, שבודקת את `assistant.chat` בשם המשתמש ומדברת עם הטבלאות האלה
-- בחיבור השירות.

revoke execute on function app.assistant_pending_put(uuid, jsonb, text[], text[]) from anon, authenticated, public;
revoke execute on function app.assistant_pending_open(uuid) from anon, authenticated, public;
revoke execute on function app.assistant_pending_claim(uuid, uuid) from anon, authenticated, public;
revoke execute on function app.assistant_pending_finish(uuid, boolean, jsonb, text) from anon, authenticated, public;
revoke execute on function app.assistant_pending_cancel(uuid, uuid) from anon, authenticated, public;
revoke execute on function app.assistant_turn_allowed(uuid, int) from anon, authenticated, public;
revoke execute on function app.assistant_usage_log(uuid, text, text, jsonb, int, text[], text, int, int, text)
  from anon, authenticated, public;

grant execute on function app.assistant_pending_put(uuid, jsonb, text[], text[]) to service_role;
grant execute on function app.assistant_pending_open(uuid) to service_role;
grant execute on function app.assistant_pending_claim(uuid, uuid) to service_role;
grant execute on function app.assistant_pending_finish(uuid, boolean, jsonb, text) to service_role;
grant execute on function app.assistant_pending_cancel(uuid, uuid) to service_role;
grant execute on function app.assistant_turn_allowed(uuid, int) to service_role;
grant execute on function app.assistant_usage_log(uuid, text, text, jsonb, int, text[], text, int, int, text)
  to service_role;

-- ===== 5. שאילתה חופשית ======================================================
--
-- בחירת הבעלים: "עוזר שאפשר לשאול אותו כל שאלה על המערכת". הכלים המוכנים
-- עונים על השאלות הנפוצות (וכל מה שנוגע בכסף — שם הכללים של 0186/0249);
-- לכל השאר העוזר כותב שאילתת SELECT אחת, והיא רצה כאן.
--
-- למה פונקציה, ולמה הבעלים שלה הוא `authenticated`:
--   * פונקציית הקצה מתחברת כ-postgres ועוברת ל-authenticated (`set local
--     role`). שאילתה שהמודל כתב, אילו רצה ישירות, יכלה לחזור ל-postgres
--     (`set_config('role', ...)` — ‏SET ROLE נבדק מול משתמש החיבור) ולקרוא כל
--     דבר, כולל Vault. בתוך פונקציית security definer ‏PostgreSQL אוסר לשנות
--     את `role` ואת `session_authorization` — זה המחסום.
--   * הבעלים הוא authenticated, ולכן בתוכה רצים בדיוק כמו בדפדפן: RLS,
--     ההרשאות על הטבלאות, `auth.uid()` של המשתמש.
--   * `for ... in execute` פותח cursor, ו-cursor מקבל פקודה אחת בלבד — אין
--     "; פקודה נוספת" (‏`execute` רגיל מריץ כמה). העטיפה `select * from (...)`
--     גם פוסלת כל מה שאינו שאילתה, ו-WITH שמשנה נתונים אסור בתוך תת-שאילתה.
--   * הטרנזקציה לקריאה בלבד (נבדק כאן; פונקציית הקצה פותחת אותה כך), עם
--     statement_timeout של פונקציית הקצה. מקסימום 200 שורות.
--   * רק מי שמחזיק `assistant.chat` (מנהלי מערכת).

create or replace function app.assistant_query(p_sql text, p_limit int default 100)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_sql   text := regexp_replace(btrim(coalesce(p_sql, '')), '[;[:space:]]+$', '');
  v_limit int  := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_rows  jsonb := '[]'::jsonb;
  r       record;
begin
  if not app.has('assistant.chat') then
    raise exception 'העוזר זמין למנהלי מערכת בלבד' using errcode = '42501';
  end if;
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'שאילתה חופשית רצה רק בטרנזקציה לקריאה בלבד' using errcode = '25006';
  end if;
  if v_sql = '' then
    raise exception 'השאילתה ריקה' using errcode = '22023';
  end if;
  if length(v_sql) > 8000 then
    raise exception 'השאילתה ארוכה מדי' using errcode = '22023';
  end if;

  -- ירידת השורה לפני הסוגר: הערת "--" בסוף השאילתה לא תבלע אותו
  for r in execute format(
    'select coalesce(jsonb_agg(to_jsonb(q)), ''[]''::jsonb) as rows from (select * from (%s%s) q0 limit %s) q',
    v_sql, E'\n', v_limit + 1)
  loop
    v_rows := r.rows;
  end loop;

  return jsonb_build_object(
    'rows',      case when jsonb_array_length(v_rows) > v_limit then v_rows - v_limit else v_rows end,
    'truncated', jsonb_array_length(v_rows) > v_limit);
end $$;

comment on function app.assistant_query(text, int) is
  'שאילתת SELECT אחת של עוזר ה-AI, בשם המשתמש ובקריאה בלבד (0250 §5). '
  'הבעלים authenticated: בתוך security definer אי אפשר לשנות role.';

revoke execute on function app.assistant_query(text, int) from anon, public;
grant  execute on function app.assistant_query(text, int) to authenticated;

-- העברת בעלות דורשת שלבעלים החדש תהיה CREATE על הסכמה (כשמי שמריץ אינו
-- superuser, כמו postgres בשרת). ניתנת לרגע ונלקחת — אם לא הייתה קודם.
do $$
declare v_had boolean := has_schema_privilege('authenticated', 'app', 'create');
begin
  if not v_had then execute 'grant create on schema app to authenticated'; end if;
  execute 'alter function app.assistant_query(text, int) owner to authenticated';
  if not v_had then execute 'revoke create on schema app from authenticated'; end if;
end $$;

-- ===== 6. הסיכום היומי ======================================================
--
-- בחירת הבעלים: "סיכום יומי בשעה קבועה + בחלונית". פעם ביום, בשעה שנקבעה
-- (ברירת מחדל 07:30, שעון ישראל), כל מנהל מערכת מקבל התראה (פעמון + דחיפה)
-- עם מה שדחוף ומה שדורש טיפול: צוות ושיבוץ, נוכחות, כסף, רכבים ואינטגרציות.
--
-- המספרים נאספים בפונקציית הקצה — אותו מנוע של כרטיס "מה חשוב היום" בחלונית
-- (מתכנן הצוות, מפת העומסים), כדי שלא יהיו שתי הגדרות של "חסר צוות". המסד
-- מחזיק את התזמון, ההגדרות, השורה היומית וההתראה:
--
--   pg_cron כל רבע שעה → app.assistant_digest_kick() → pg_net (רק כשמישהו
--   עוד לא קיבל את הסיכום של היום והשעה הגיעה) → פונקציית הקצה
--   assistant-digest (‏x-digest-secret) → app.assistant_digest_targets()
--   → לכל מנהל: איסוף בשמו → app.assistant_digest_store() → app.notify.
--
-- הכתובת והסוד ב-Vault (או GUC): `assistant_digest_url`,
-- `assistant_digest_secret` דרך `app.server_setting` (0238) — אין כתובת בקוד.
-- שורה אחת לכל מנהל ליום (`assistant_digests`, סגורה); החלונית קוראת אותה
-- דרך `assistant_digest_today()` כדי לסמן נקודה על הכפתור עד שנפתחה.

insert into app_settings (key, value)
values ('assistant.digest', '{"enabled": true, "time": "07:30"}'::jsonb)
on conflict (key) do nothing;

create or replace function app.assistant_digest_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce((s.value ->> 'enabled')::boolean, true),
    'time',    coalesce(case when s.value ->> 'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                             then s.value ->> 'time' end, '07:30'))
  from (select (select value from app_settings where key = 'assistant.digest') as value) s
$$;

-- היום בישראל — היום שהסיכום שייך לו
create or replace function app.assistant_digest_day()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Jerusalem')::date
$$;

create or replace function assistant_digest_settings_save(p_enabled boolean, p_time text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform app.require('assistant.chat');
  if p_enabled is null or p_time is null then
    raise exception 'כל השדות נדרשים' using errcode = '22023';
  end if;
  if p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'השעה צריכה להיות בפורמט 07:30' using errcode = '22023';
  end if;
  insert into app_settings (key, value, updated_at)
  values ('assistant.digest', jsonb_build_object('enabled', p_enabled, 'time', p_time), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return app.assistant_digest_settings();
end $$;

create table assistant_digests (
  profile_id  uuid not null references profiles(id),
  day         date not null,
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  danger      int not null default 0,
  warning     int not null default 0,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  primary key (profile_id, day)
);

comment on table assistant_digests is
  'הסיכום היומי של עוזר ה-AI, שורה למנהל ליום (0250 §6). סגורה: נכתבת רק דרך '
  'app.assistant_digest_store, נקראת דרך assistant_digest_today().';

alter table assistant_digests enable row level security;
revoke all on assistant_digests from anon, authenticated, public;

-- מי עוד לא קיבל את הסיכום של היום, אם השעה הגיעה. חלון של 4 שעות: שרת
-- שהתעורר בצהריים לא ישלח "סיכום בוקר".
create or replace function app.assistant_digest_targets()
returns setof uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_set jsonb := app.assistant_digest_settings();
  v_now time  := (now() at time zone 'Asia/Jerusalem')::time;
  v_at  time;
begin
  if not (v_set ->> 'enabled')::boolean then return; end if;
  v_at := (v_set ->> 'time')::time;
  if v_now < v_at or v_now - v_at >= interval '4 hours' then return; end if;
  return query
    select p.id
      from app.profiles_with('assistant.chat') w(id)
      join profiles p on p.id = w.id
     where p.is_active and p.deleted_at is null and p.user_id is not null
       and not exists (select 1 from assistant_digests d
                        where d.profile_id = p.id and d.day = app.assistant_digest_day())
     order by p.id;
end $$;

-- שומר את הסיכום ושולח התראה — פעם אחת למנהל ליום (ריצה כפולה לא מכפילה)
create or replace function app.assistant_digest_store(
  p_profile uuid, p_day date, p_items jsonb, p_title text, p_body text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  if p_profile is null or p_day is null or jsonb_typeof(p_items) is distinct from 'array'
     or coalesce(btrim(p_title), '') = '' then
    raise exception 'סיכום לא תקין' using errcode = '22023';
  end if;
  insert into assistant_digests (profile_id, day, items, danger, warning)
  values (p_profile, p_day, p_items,
          (select count(*) from jsonb_array_elements(p_items) x where x ->> 'tone' = 'danger'),
          (select count(*) from jsonb_array_elements(p_items) x where x ->> 'tone' = 'warning'))
  on conflict do nothing
  returning true into v_ok;
  if v_ok is null then return false; end if;
  perform app.notify(p_profile, 'assistant_daily_digest', left(p_title, 200), left(p_body, 1000),
                     'assistant_digest', null);
  return true;
end $$;

-- לחלונית: ההגדרות והסיכום של היום שלי (אם נשלח)
create or replace function assistant_digest_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r assistant_digests;
begin
  perform app.require('assistant.chat');
  select * into r from assistant_digests
   where profile_id = app.profile_id() and day = app.assistant_digest_day();
  return jsonb_build_object(
    'settings', app.assistant_digest_settings(),
    'digest', case when r.profile_id is null then null else jsonb_build_object(
      'day', r.day, 'danger', r.danger, 'warning', r.warning, 'items', r.items,
      'created_at', r.created_at, 'seen_at', r.seen_at) end);
end $$;

create or replace function assistant_digest_seen()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require('assistant.chat');
  update assistant_digests set seen_at = now()
   where profile_id = app.profile_id() and day = app.assistant_digest_day() and seen_at is null;
end $$;

select app.register_notification_type('assistant_daily_digest', 'הסיכום היומי של עוזר ה-AI',
  'פעם ביום, בשעה שנקבעה בחלונית העוזר: מה דחוף ומה דורש טיפול — צוות ושיבוץ, נוכחות, כסף, רכבים ואינטגרציות',
  'עוזר AI', array['admin'], 'assistant_digest', 'opt_out', 'off', 'opt_out', 320);

-- הקישור של ההתראה פותח את החלונית (0236 + שורה אחת)
create or replace function app.notification_link(
  p_recipient uuid, p_type text, p_entity_type text, p_entity_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare v_date date; v_event uuid;
begin
  if p_type = 'whatsapp_linked' then
    return '/my/notifications';
  end if;

  -- ‏0250: הסיכום היומי פותח את חלונית העוזר מעל דף הבית
  if p_type = 'assistant_daily_digest' then
    return '/?assistant=open';
  end if;

  if p_entity_type = 'admin_mission' then
    return '/command' || coalesce('?m=' || p_entity_id, '');
  end if;

  if p_entity_id is null then return '/'; end if;

  if p_entity_type = 'event' then
    return '/events/' || p_entity_id;
  end if;

  -- ‏0235: המעבר בין ארקו לוייפר מוביל לדף האירוע של המשימה
  if p_entity_type = 'task' and p_type = 'task_performed_by_changed' then
    select event_id into v_event from tasks where id = p_entity_id;
    if v_event is not null then
      return '/events/' || v_event;
    end if;
  end if;

  if p_entity_type = 'task' then
    select task_date into v_date from tasks where id = p_entity_id;
    return '/board?task=' || p_entity_id
           || coalesce('&date=' || to_char(v_date, 'YYYY-MM-DD'), '');
  end if;

  if p_entity_type = 'attendance_entry' then
    if p_type in ('attendance_submitted', 'attendance_clock_in', 'attendance_clock_out') then
      select work_date into v_date from attendance_entries where id = p_entity_id;
      return '/attendance?entry=' || p_entity_id
             || coalesce('&date=' || to_char(v_date, 'YYYY-MM-DD'), '');
    end if;
    return '/my/attendance?entry=' || p_entity_id;
  end if;

  if p_entity_type = 'vehicle' then
    return '/vehicles/' || p_entity_id;
  end if;

  if p_entity_type = 'payslip' then
    return '/my/payslips';
  end if;

  return '/';
end $$;

-- התזמון: רבע שעה; יוצא החוצה רק כשיש למי לשלוח
create or replace function app.assistant_digest_kick()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url    text := app.server_setting('assistant_digest_url');
  v_secret text := app.server_setting('assistant_digest_secret');
begin
  if v_url is null or v_secret is null then return; end if;
  if to_regproc('net.http_post') is null then return; end if;
  if not exists (select 1 from app.assistant_digest_targets()) then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
  using v_url,
        jsonb_build_object('Content-Type', 'application/json', 'x-digest-secret', v_secret),
        '{}'::jsonb;
exception when others then
  raise notice 'assistant digest kick failed: %', sqlerrm;
end $$;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('assistant-digest-15min', '*/15 * * * *', 'select app.assistant_digest_kick()');
exception when others then
  raise warning '0250: pg_cron אינו זמין (%) — הסיכום היומי לא תוזמן. בשרת: cron.schedule(''assistant-digest-15min'', ''*/15 * * * *'', ''select app.assistant_digest_kick()'').', sqlerrm;
end $$;

-- פנימיות: פונקציית הקצה (service) והתזמון בלבד
revoke execute on function app.assistant_digest_settings() from anon, authenticated, public;
revoke execute on function app.assistant_digest_day() from anon, authenticated, public;
revoke execute on function app.assistant_digest_targets() from anon, authenticated, public;
revoke execute on function app.assistant_digest_store(uuid, date, jsonb, text, text) from anon, authenticated, public;
revoke execute on function app.assistant_digest_kick() from anon, authenticated, public;
grant  execute on function app.assistant_digest_targets() to service_role;
grant  execute on function app.assistant_digest_store(uuid, date, jsonb, text, text) to service_role;

-- לחלונית: מנהלי מערכת (השער בפנים)
revoke execute on function assistant_digest_today() from anon, public;
revoke execute on function assistant_digest_seen() from anon, public;
revoke execute on function assistant_digest_settings_save(boolean, text) from anon, public;
grant  execute on function assistant_digest_today() to authenticated;
grant  execute on function assistant_digest_seen() to authenticated;
grant  execute on function assistant_digest_settings_save(boolean, text) to authenticated;
