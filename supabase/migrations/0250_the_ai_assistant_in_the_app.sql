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
--
-- כל הפונקציות כאן פנימיות: רק החיבור של פונקציית הקצה (service) קורא להן.
-- אין כאן `drop` ואין `delete`.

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
