-- 0244: אישור לביצוע פר משימה, ו"לא מאושר לביצוע"
--
-- הבקשה (בעל המערכת, 2.12.2026): **"בכל משימה ספציפית אוכל לאשר אותה לביצוע,
-- או ללחוץ למעלה כמו היום וזה יחול על כל המשימות. ועוד אופציה: לא מאושר
-- לביצוע — פר משימה או לכל האירוע. משימה שלא אישרתי: ארקו מקבלים התראה,
-- ואני כוייפר לא רואה אותה (או את האירוע, אם לא אישרתי את כולו). ארקו
-- יכולים אחר כך להחזיר לי אותה, והיא קופצת לי חזרה."**
--
-- ההכרעות (בעל המערכת):
--   * "לא מאושר" **הוא** מעבר לארקו — ‏`performed_by = 'arko'` (0120) עם תיוג
--     שוייפר לא אישרה. אין מצב הסתרה שני: כל מה שמעבר לארקו כבר עושה (מחיר 0,
--     השיבוצים יורדים, המשימה והאירוע נעלמים מוייפר — 0120/0135/0139) נכון
--     כאן מילה במילה, וההחזרה היא אותו בורר "בוצע ע"י" שארקו כבר מחזיקים.
--   * ההתראה הולכת למשתמשי ארקו במערכת, אותם נמענים של "האירוע אושר" (0216).
--   * לכל משימה שלושה מצבים: ממתין (null) / מאושר / לא מאושר.
--   * משימה שארקו החזירו חוזרת **ממתינה לאישור**.
--
-- המודל:
--   1. ‏`tasks.approval` ∈ `approved | declined`, ‏null = ממתין; ‏`approval_at`,
--      ‏`approval_by` (בלי FK, כמו שמחיקת משתמש לא תיתקע עליו). כתיבה רק דרך
--      ה-RPC-ים — שומר כמו `events_approval_guard` (0109). מעבר של
--      `performed_by` שלא נגע בעמודה מאפס אותה: משימה שחזרה מארקו ממתינה,
--      ומשימה שעברה לארקו אינה "מאושרת" של וייפר.
--   2. ‏`events.approved_at` (0109) נשאר — הלקוח קורא אותו בלוח השנה ובדף —
--      ומשמעותו עכשיו "כל משימות וייפר החיות של האירוע מאושרות" (לפחות אחת).
--      ‏`app.event_approval_sync` שומרת אותו כך אחרי כל שינוי (אישור, מעבר
--      ביצוע, מחיקה, משימה חדשה). אירוע בלי משימות חיות כלל — כמו קודם, ידני.
--   3. "האישור יורד כשמה שאושר משתנה" (0115/0125) ממשיך לעבוד בלי לגעת ב-
--      `update_event`: כשהאישור יורד מהאירוע מבחוץ (עריכת לקוח), טריגר על
--      `events` מוריד את אישורי המשימות. הסנכרון עצמו מסמן את עצמו
--      (`app.approval_sync`) כדי שלא יפיל את מה שהוא בא לשמור.
--   4. ‏`set_task_approval(task, state)` ו-`set_event_approval(event, state)` —
--      מנהל מערכת בלבד, כמו 0109. "לא מאושר" רק אצל לקוח עם
--      `performed_by_enabled`. ‏`set_event_approved` (0216) נשאר לתאימות
--      (טאב פתוח / PWA ישן) ועובר דרך החדשה.
--   5. התראה חדשה `execution_declined` למשתמשי הלקוח (מאולצת בתוך המערכת,
--      קופצת למכשיר). מנהלי המערכת ממשיכים לקבל את המעבר (0136/0235), עם
--      כותרת שאומרת מה קרה: "לא אושר לביצוע" / "ארקו החזירו משימה שלא אושרה".
--   6. אירועים שכבר מאושרים: משימות וייפר החיות שלהם מסומנות מאושרות.

-- ===== 1. העמודות והשומר ==================================================

alter table tasks
  add column if not exists approval    text,
  add column if not exists approval_at timestamptz,
  add column if not exists approval_by uuid;

alter table tasks drop constraint if exists tasks_approval_check;
alter table tasks add constraint tasks_approval_check
  check (approval is null or approval in ('approved', 'declined'));

comment on column tasks.approval is
  'אישור לביצוע (0244): approved / declined (= הועבר לארקו כי וייפר לא אישרה) / null = ממתין. '
  'נכתב רק דרך set_task_approval / set_event_approval.';

create or replace function app.in_approval_sync() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_setting('app.approval_sync', true), 'off') = 'on'
$$;

create or replace function app.approval_sync_flag(p_on boolean)
returns void language plpgsql set search_path = public as $$
begin
  perform set_config('app.approval_sync', case when p_on then 'on' else 'off' end, true);
end $$;

revoke execute on function app.in_approval_sync() from anon, public;
revoke execute on function app.approval_sync_flag(boolean) from anon, public;
grant execute on function app.in_approval_sync() to authenticated;
grant execute on function app.approval_sync_flag(boolean) to authenticated;

create or replace function app.tasks_approval_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- מעבר בין וייפר לארקו שלא קבע אישור בעצמו מאפס אותו: משימה שחזרה מארקו
  -- ממתינה לאישור, ומשימה שעברה לארקו אינה "מאושרת" של וייפר.
  if new.performed_by is distinct from old.performed_by
     and new.approval is not distinct from old.approval then
    new.approval := null;
    new.approval_at := null;
    new.approval_by := null;
    return new;
  end if;
  if app.in_system_write() then return new; end if;
  if new.approval is distinct from old.approval
     or new.approval_at is distinct from old.approval_at then
    raise exception 'אישור משימה לביצוע נעשה דרך set_task_approval בלבד'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists tasks_approval_guard on tasks;
create trigger tasks_approval_guard before update on tasks
  for each row execute function app.tasks_approval_guard();

-- ===== 2. הסנכרון של האירוע ===============================================

create or replace function app.event_approval_sync(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ok      boolean;
  v_sys     boolean := app.in_system_write();
  v_flag    boolean := app.in_approval_sync();
begin
  if p_event_id is null then return; end if;
  -- אירוע בלי משימות חיות כלל: האישור שלו ידני, כמו לפני 0244.
  if not exists (select 1 from tasks
                  where event_id = p_event_id and deleted_at is null) then
    return;
  end if;

  select count(*) > 0 and bool_and(approval is not distinct from 'approved')
    into v_ok
    from tasks
   where event_id = p_event_id and deleted_at is null
     and coalesce(performed_by, 'viper') <> 'arko';

  perform app.approval_sync_flag(true);
  perform app.system_write(true);
  if coalesce(v_ok, false) then
    -- "מי אישר" הוא מי שאישר את המשימה האחרונה, ולא מי שגרם לסנכרון (למשל
    -- ארקו, שהעבירו אליהם את המשימה האחרונה שהמתינה).
    update events
       set approved_at = now(),
           approved_by = (select approval_by from tasks
                           where event_id = p_event_id and deleted_at is null
                             and approval = 'approved'
                           order by approval_at desc nulls last limit 1)
     where id = p_event_id and approved_at is null;
  else
    update events
       set approved_at = null, approved_by = null
     where id = p_event_id and approved_at is not null;
  end if;
  perform app.system_write(v_sys);
  perform app.approval_sync_flag(v_flag);
end $$;

revoke execute on function app.event_approval_sync(uuid) from anon, authenticated, public;

comment on function app.event_approval_sync(uuid) is
  'events.approved_at = כל משימות וייפר החיות מאושרות (לפחות אחת) — 0244. '
  'אירוע בלי משימות חיות אינו נוגע.';

-- משימה שאישורה, ביצועה או חייה השתנו — או משימה חדשה — מסנכרנת את האירוע.
create or replace function app.tasks_approval_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app.in_approval_sync() then return null; end if;
  perform app.event_approval_sync(new.event_id);
  if tg_op = 'UPDATE' and old.event_id is distinct from new.event_id then
    perform app.event_approval_sync(old.event_id);
  end if;
  return null;
end $$;

drop trigger if exists tasks_zz_approval_sync on tasks;
create trigger tasks_zz_approval_sync
  after insert or update of approval, performed_by, deleted_at, event_id on tasks
  for each row execute function app.tasks_approval_sync();

-- האישור ירד מהאירוע מבחוץ (עריכת לקוח, 0115/0125) — יורד גם מהמשימות.
create or replace function app.events_unapprove_tasks()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_sys  boolean := app.in_system_write();
  v_flag boolean := app.in_approval_sync();
begin
  if v_flag then return null; end if;
  if old.approved_at is null or new.approved_at is not null then return null; end if;

  perform app.approval_sync_flag(true);
  perform app.system_write(true);
  update tasks
     set approval = null, approval_at = null, approval_by = null
   where event_id = new.id and approval = 'approved';
  perform app.system_write(v_sys);
  perform app.approval_sync_flag(v_flag);
  return null;
end $$;

drop trigger if exists events_unapprove_tasks on events;
create trigger events_unapprove_tasks after update of approved_at on events
  for each row execute function app.events_unapprove_tasks();

revoke execute on function app.tasks_approval_guard() from anon, authenticated, public;
revoke execute on function app.tasks_approval_sync() from anon, authenticated, public;
revoke execute on function app.events_unapprove_tasks() from anon, authenticated, public;

-- ===== 3. ההתראה ===========================================================

select app.register_notification_type('execution_declined', 'וייפר לא אישרה לביצוע',
  'מנהל המערכת סימן משימה או אירוע כלא מאושרים לביצוע, והם עברו לביצוע שלכם',
  'אירועים', array['customer_user'], 'event',
  'forced', 'opt_out', 'opt_out', 43);

-- נמעני הלקוח של אירוע — הסינון של `set_event_approved` (0214/0216) כפי שהוא.
create or replace function app.event_customer_recipients(p_event_id uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id
    from events e
    join profiles p on p.customer_id = e.customer_id
   where e.id = p_event_id
     and p.user_kind = 'customer_user'
     and p.is_active and p.deleted_at is null
     and p.id is distinct from app.profile_id()
     and (p.id in (select app.profiles_with('events.view'))
          or exists (select 1 from tasks t
                       join task_customer_workers w on w.task_id = t.id
                       join customer_workers cuw on cuw.id = w.customer_worker_id
                      where t.event_id = e.id and t.deleted_at is null
                        and cuw.customer_id = e.customer_id
                        and p.customer_worker_id = w.customer_worker_id))
     and app.event_in_scope_of(p.id, e.id)
$$;

revoke execute on function app.event_customer_recipients(uuid) from anon, authenticated, public;

create or replace function app.notify_event_customers(
  p_event_id uuid, p_type text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid;
  r record;
begin
  select customer_id into v_customer from events where id = p_event_id;
  if v_customer is null
     or not app.notification_in_scope(p_type, 'customer', v_customer) then
    return;
  end if;
  for r in select id from app.event_customer_recipients(p_event_id) as id loop
    perform app.notify(r.id, p_type, p_title, p_body, 'event', p_event_id);
  end loop;
end $$;

revoke execute on function app.notify_event_customers(uuid, text, text, text) from anon, authenticated, public;

-- מועתקת מ-0235; השינוי הוא בכותרת בלבד: אי-אישור והחזרה אחריו נקראים בשמם.
create or replace function app.notify_performed_by_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_dir text; v_label text; v_title text;
begin
  if new.performed_by is not distinct from old.performed_by then return new; end if;
  if not app.notification_in_scope('task_performed_by_changed', 'customer', new.customer_id) then
    return new;
  end if;
  v_dir := case when new.performed_by = 'arko' then 'וייפר ← ארקו' else 'ארקו ← וייפר' end;
  v_title := case
    when new.approval = 'declined' then 'לא אושר לביצוע — עבר לארקו'
    when old.approval = 'declined' and new.performed_by <> 'arko'
      then 'ארקו החזירו משימה שלא אושרה'
    else 'המשימה עברה: ' || v_dir
  end;
  v_label := concat_ws(' — ', app.event_notify_label(new.event_id), app.task_notify_label(new));
  for r in select id from profiles
    where is_admin and is_active and deleted_at is null
      and id is distinct from app.profile_id()
  loop
    perform app.notify(r.id, 'task_performed_by_changed', v_title, v_label, 'task', new.id);
  end loop;
  return new;
end $$;

comment on function app.notify_performed_by_changed() is
  'מעבר משימה בין זרועות הביצוע מודיע למנהלי המערכת (0136), לשני הכיוונים; הגוף נוקב באירוע (0235); '
  'אי-אישור והחזרה אחריו נקראים בשמם (0244).';

-- ===== 4. ה-RPC-ים ==========================================================

-- המשימה: approved / declined / null (= ממתין).
create or replace function public.set_task_approval(p_task_id uuid, p_state text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t        tasks;
  v_before timestamptz;
  v_after  timestamptz;
  v_label  text;
begin
  if not app.is_admin() then
    raise exception 'אישור משימה לביצוע שמור למנהל המערכת' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('approved', 'declined') then
    raise exception 'מצב אישור לא חוקי';
  end if;
  select * into t from tasks where id = p_task_id and deleted_at is null;
  if t.id is null then raise exception 'המשימה לא נמצאה'; end if;
  if coalesce(t.performed_by, 'viper') = 'arko' then
    raise exception 'המשימה בביצוע ארקו — רק ארקו יכולים להחזיר אותה';
  end if;
  if p_state = 'declined' and not coalesce(
       (select performed_by_enabled from customers where id = t.customer_id), false) then
    raise exception 'אי-אישור לביצוע אפשרי רק אצל לקוח שמבצע בעצמו';
  end if;
  if t.approval is not distinct from p_state then return; end if;

  select approved_at into v_before from events where id = t.event_id;

  perform app.system_write(true);
  if p_state = 'declined' then
    update tasks
       set performed_by = 'arko', approval = 'declined',
           approval_at = now(), approval_by = app.profile_id()
     where id = p_task_id;
  else
    update tasks
       set approval = p_state,
           approval_at = case when p_state is not null then now() end,
           approval_by = case when p_state is not null then app.profile_id() end
     where id = p_task_id;
  end if;
  perform app.system_write(false);

  select approved_at into v_after from events where id = t.event_id;
  v_label := app.event_notify_label(t.event_id);

  if p_state = 'declined' then
    perform app.notify_event_customers(t.event_id, 'execution_declined',
      'וייפר לא אישרה משימה לביצוע',
      concat_ws(' — ', v_label, app.task_notify_label(t)) || ' · עברה לביצוע שלכם');
  end if;
  if v_before is null and v_after is not null then
    perform app.notify_event_customers(t.event_id, 'event_approved',
      'האירוע אושר לביצוע', v_label);
  end if;
end $$;

revoke execute on function public.set_task_approval(uuid, text) from anon, public;
grant execute on function public.set_task_approval(uuid, text) to authenticated;

-- כל האירוע: כל משימות וייפר החיות שלו. מחזיר את approved_at החדש.
create or replace function public.set_event_approval(p_event_id uuid, p_state text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_event  events;
  v_after  timestamptz;
  v_label  text;
  v_count  int;
begin
  if not app.is_admin() then
    raise exception 'אישור אירוע לביצוע שמור למנהל המערכת' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('approved', 'declined') then
    raise exception 'מצב אישור לא חוקי';
  end if;
  select * into v_event from events where id = p_event_id and deleted_at is null;
  if v_event.id is null then
    raise exception 'האירוע לא נמצא' using errcode = '42501';
  end if;

  select count(*) into v_count from tasks
   where event_id = p_event_id and deleted_at is null
     and coalesce(performed_by, 'viper') <> 'arko';

  if p_state = 'declined' then
    if not coalesce((select performed_by_enabled from customers
                      where id = v_event.customer_id), false) then
      raise exception 'אי-אישור לביצוע אפשרי רק אצל לקוח שמבצע בעצמו';
    end if;
    if v_count = 0 then
      raise exception 'אין באירוע משימות של וייפר';
    end if;
  end if;

  perform app.approval_sync_flag(true);
  perform app.system_write(true);
  if p_state = 'approved' then
    update tasks
       set approval = 'approved', approval_at = now(), approval_by = app.profile_id()
     where event_id = p_event_id and deleted_at is null
       and coalesce(performed_by, 'viper') <> 'arko'
       and approval is distinct from 'approved';
  elsif p_state = 'declined' then
    update tasks
       set performed_by = 'arko', approval = 'declined',
           approval_at = now(), approval_by = app.profile_id()
     where event_id = p_event_id and deleted_at is null
       and coalesce(performed_by, 'viper') <> 'arko';
  else
    update tasks
       set approval = null, approval_at = null, approval_by = null
     where event_id = p_event_id and deleted_at is null
       and coalesce(performed_by, 'viper') <> 'arko'
       and approval is not null;
  end if;

  -- אירוע בלי משימות חיות: האישור ידני, כמו לפני 0244.
  if not exists (select 1 from tasks where event_id = p_event_id and deleted_at is null) then
    update events
       set approved_at = case when p_state = 'approved' then coalesce(approved_at, now()) end,
           approved_by = case when p_state = 'approved' then coalesce(approved_by, app.profile_id()) end
     where id = p_event_id;
  end if;
  perform app.system_write(false);
  perform app.approval_sync_flag(false);

  perform app.event_approval_sync(p_event_id);

  select approved_at into v_after from events where id = p_event_id;
  v_label := app.event_notify_label(p_event_id);

  if p_state = 'declined' then
    perform app.notify_event_customers(p_event_id, 'execution_declined',
      'וייפר לא אישרה את האירוע לביצוע',
      v_label || ' · כל המשימות עברו לביצוע שלכם');
  end if;
  if v_event.approved_at is null and v_after is not null then
    perform app.notify_event_customers(p_event_id, 'event_approved',
      'האירוע אושר לביצוע', v_label);
  end if;

  return v_after;
end $$;

revoke execute on function public.set_event_approval(uuid, text) from anon, public;
grant execute on function public.set_event_approval(uuid, text) to authenticated;

-- תאימות: טאב פתוח או PWA ישן ממשיכים לקרוא לזו (0109/0216).
create or replace function public.set_event_approved(p_event_id uuid, p_on boolean default true)
returns timestamptz language plpgsql security definer set search_path = public as $$
begin
  return public.set_event_approval(p_event_id, case when p_on then 'approved' end);
end $$;

revoke execute on function public.set_event_approved(uuid, boolean) from anon, public;
grant execute on function public.set_event_approved(uuid, boolean) to authenticated;

-- ===== 5. אירועים שכבר מאושרים ============================================

select app.system_write(true);
select app.approval_sync_flag(true);
update tasks t
   set approval = 'approved', approval_at = e.approved_at, approval_by = e.approved_by
  from events e
 where e.id = t.event_id and e.approved_at is not null
   and t.deleted_at is null and coalesce(t.performed_by, 'viper') <> 'arko'
   and t.approval is null;
select app.approval_sync_flag(false);
select app.system_write(false);
