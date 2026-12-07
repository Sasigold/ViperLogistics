-- 0248: התראת היציאה מגיעה רחוק יותר — עוד נמענים, עובדי קבלן, והסימן בלו״ז
--
-- הבקשה (בעל המערכת), על 0247/0246:
--   1. "שיהיה ניתן להגדיר שעוד עובדים יקבלו התרעה על רכב שלא יצא" — רשימת
--      אנשים בהגדרות, שמקבלים את ההתראה בנוסף למנהלי המערכת.
--   2. "שהוא יציג את הבדיקה גם על עובדי קבלן — לדוגמה מחמוד" — עובד קבלן
--      יכול להיות הנהג הקבוע של רכב, עם משתמש כניסה או בלעדיו ("לחלק יש
--      ולחלק אין"). הבדיקה, ההתראה וסימן הרכב בלו״ז עובדים גם עליו.
--   3. "מ-5 שעות לפני שאראה כבר את האייקון הכחול" — וניתן להגדרה: סימן
--      הרכב בלו״ז (0246 שלב 3) מופיע מ-N שעות לפני תחילת המשימה ועד סופה
--      (ברירת מחדל 5). עד כאן הוא הופיע לכל משימה של היום מחצות, ולא הופיע
--      בערב שלפני משימה של לפנות בוקר.
--
-- איך:
--   1. ‏**ההגדרות** — `app_settings['fleet.departure_alert']` מקבלות
--      `recipients` (מזהי פרופילים של צוות פעיל; מי שאינו כזה נופל בשמירה)
--      ו-`board_hours_before`
--      (1..24). ‏`fleet_departure_settings_save` חדשה עם שישה פרמטרים; הישנה
--      (ארבעה) נשארת כעטיפה ששומרת את השניים החדשים — לשונית פתוחה מלפני
--      העדכון ממשיכה לשמור בלי למחוק את הרשימה.
--   2. ‏**נהג שהוא עובד קבלן** — `vehicle_driver_assignments.contractor_worker_id`
--      לצד `profile_id` (בדיוק אחד מהם), ו-`vehicles.current_contractor_worker_id`
--      לצד `current_driver_id`, מדונרמל באותו טריגר ומוגן באותו שומר (0089 §5).
--      הצמדה דרך `assign_vehicle_contractor_driver` (אותו מפתח
--      `fleet.drivers_manage`); הרשימה לבחירה מ-`vehicle_driver_candidates()`.
--      רישיון נהיגה (0240) נשאר לפרופילים בלבד.
--   3. ‏**המשמרת של עובד קבלן** — `app.contractor_worker_shift_starts` (פנימית):
--      אותה גזירה של `app.planned_shifts_many` (0178) — התחלה לפי מחסן/שטח,
--      הקדמת המחסן לערב שלפני (0163), איחוד משימות לפי `merge_gap_minutes`,
--      רק `assigned` — אבל לפי שורת הסגל ולא לפי פרופיל, כי לרובם אין משתמש.
--   4. ‏**הבדיקה** — `fleet_departure_checks.contractor_worker_id` לצד
--      `profile_id` (אחד מהם), והייחוד על ארבעתם (`nulls not distinct`).
--      ‏`fleet_departure_due` מחזיר גם `contractor_worker_id`; פונקציית הקצה
--      מעבירה כל שדה כמו שהוא (`...c`), ולכן אינה צריכה פריסה מחדש.
--   5. ‏**הנמענים** — `app.fleet_departure_notify` שולחת למנהלים הפעילים
--      ולרשימה מההגדרות (צוות פעיל בלבד, כל אחד פעם אחת). הקהל של סוגי
--      ההתראות נשאר `admin` (0247): הקהל קובע רק מה מוצג במסך ההתראות של כל
--      אחד, לא מי מקבל (`app.notification_enabled`, 0086) — ובלי זה כל איש
--      צוות היה רואה שם שני סוגים שאינם מגיעים אליו.
--   6. ‏`fleet_location_targets` מחזירה גם `current_contractor_worker_id` —
--      כדי שסימן הרכב יופיע ליד עובד הקבלן בלו״ז.

-- ===== 1. ההגדרות ==========================================================

create or replace function app.fleet_departure_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled',            coalesce((s.value ->> 'enabled')::boolean, false),
    'minutes_before',     coalesce((s.value ->> 'minutes_before')::int, 30),
    'min_meters',         coalesce((s.value ->> 'min_meters')::int, 300),
    'lookback_minutes',   coalesce((s.value ->> 'lookback_minutes')::int, 120),
    'recipients',         coalesce(case when jsonb_typeof(s.value -> 'recipients') = 'array'
                                        then s.value -> 'recipients' end, '[]'::jsonb),
    'board_hours_before', coalesce((s.value ->> 'board_hours_before')::int, 5))
  from (select (select value from app_settings where key = 'fleet.departure_alert') as value) s
$$;

revoke execute on function app.fleet_departure_settings() from anon, authenticated, public;

create or replace function fleet_departure_settings_save(
  p_enabled boolean, p_minutes_before int, p_min_meters int, p_lookback_minutes int,
  p_recipients uuid[], p_board_hours_before int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_recipients uuid[];
begin
  perform app.require('fleet.settings');
  if p_enabled is null or p_minutes_before is null or p_min_meters is null
     or p_lookback_minutes is null or p_board_hours_before is null then
    raise exception 'כל השדות נדרשים' using errcode = '22023';
  end if;
  if p_minutes_before not between 5 and 180 then
    raise exception 'כמה דקות לפני המשמרת: בין 5 ל-180' using errcode = '22023';
  end if;
  if p_min_meters not between 50 and 5000 then
    raise exception 'מרחק התזוזה: בין 50 ל-5,000 מטר' using errcode = '22023';
  end if;
  if p_lookback_minutes not between 15 and 480 then
    raise exception 'מאיזו נקודה סופרים תזוזה: בין 15 ל-480 דקות לפני המשמרת' using errcode = '22023';
  end if;
  if p_lookback_minutes < p_minutes_before + 5 then
    raise exception 'הנקודה שממנה סופרים תזוזה צריכה להיות לפחות 5 דקות לפני רגע הבדיקה'
      using errcode = '22023';
  end if;
  if p_board_hours_before not between 1 and 24 then
    raise exception 'סימן הרכב בלו״ז: בין שעה ל-24 שעות לפני המשימה' using errcode = '22023';
  end if;

  -- רק אנשי צוות פעילים, כל אחד פעם אחת. מי שעזב בינתיים נופל מהרשימה
  -- בשקט — אחרת שמירה של שדה אחר הייתה נכשלת בגללו.
  select coalesce(array_agg(distinct p.id order by p.id), '{}') into v_recipients
    from profiles p
   where p.id = any(coalesce(p_recipients, '{}'))
     and p.user_kind = 'staff' and p.is_active and p.deleted_at is null;
  if cardinality(v_recipients) > 50 then
    raise exception 'עד 50 נמענים נוספים' using errcode = '22023';
  end if;

  insert into app_settings (key, value, updated_at)
  values ('fleet.departure_alert', jsonb_build_object(
            'enabled', p_enabled, 'minutes_before', p_minutes_before,
            'min_meters', p_min_meters, 'lookback_minutes', p_lookback_minutes,
            'recipients', to_jsonb(v_recipients),
            'board_hours_before', p_board_hours_before), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return app.fleet_departure_settings();
end $$;

revoke execute on function fleet_departure_settings_save(boolean, int, int, int, uuid[], int) from anon, public;
grant  execute on function fleet_departure_settings_save(boolean, int, int, int, uuid[], int) to authenticated;

-- הישנה (0247): עטיפה ששומרת את הנמענים ואת שעות הסימן כפי שהם.
create or replace function fleet_departure_settings_save(
  p_enabled boolean, p_minutes_before int, p_min_meters int, p_lookback_minutes int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_set jsonb := app.fleet_departure_settings();
begin
  return fleet_departure_settings_save(
    p_enabled, p_minutes_before, p_min_meters, p_lookback_minutes,
    array(select jsonb_array_elements_text(v_set -> 'recipients')::uuid),
    (v_set ->> 'board_hours_before')::int);
end $$;

revoke execute on function fleet_departure_settings_save(boolean, int, int, int) from anon, public;
grant  execute on function fleet_departure_settings_save(boolean, int, int, int) to authenticated;

-- ===== 2. נהג שהוא עובד קבלן ===============================================

alter table vehicle_driver_assignments alter column profile_id drop not null;
alter table vehicle_driver_assignments
  add column if not exists contractor_worker_id uuid references contractor_workers(id) on delete cascade;
alter table vehicle_driver_assignments drop constraint if exists vda_one_driver;
alter table vehicle_driver_assignments
  add constraint vda_one_driver check (num_nonnulls(profile_id, contractor_worker_id) = 1);
create index if not exists vda_contractor_worker_idx
  on vehicle_driver_assignments (contractor_worker_id, from_date desc)
  where deleted_at is null and contractor_worker_id is not null;

alter table vehicles
  add column if not exists current_contractor_worker_id uuid references contractor_workers(id) on delete set null;
create index if not exists vehicles_contractor_driver_idx
  on vehicles (current_contractor_worker_id) where deleted_at is null and current_contractor_worker_id is not null;

-- 0089 §5, עם הנהג מסגל הקבלן לצד הפרופיל.
create or replace function app.sync_vehicle_driver()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_vehicles uuid[];
  v_id       uuid;
  v_driver   uuid;
  v_cw       uuid;
  v_name     text;
begin
  if tg_op = 'DELETE' then
    v_vehicles := array[old.vehicle_id];
  elsif tg_op = 'UPDATE' and new.vehicle_id is distinct from old.vehicle_id then
    v_vehicles := array[old.vehicle_id, new.vehicle_id];
  else
    v_vehicles := array[new.vehicle_id];
  end if;

  foreach v_id in array v_vehicles loop
    v_driver := null; v_cw := null; v_name := null;
    select a.profile_id, a.contractor_worker_id, coalesce(a.driver_name, p.full_name, cw.full_name)
      into v_driver, v_cw, v_name
      from vehicle_driver_assignments a
      left join profiles p on p.id = a.profile_id
      left join contractor_workers cw on cw.id = a.contractor_worker_id
     where a.vehicle_id = v_id and a.to_date is null and a.deleted_at is null
     order by a.from_date desc
     limit 1;

    perform app.system_write(true);
    update vehicles
       set current_driver_id = v_driver, current_contractor_worker_id = v_cw,
           current_driver_name = v_name
     where id = v_id
       and (current_driver_id is distinct from v_driver
            or current_contractor_worker_id is distinct from v_cw
            or current_driver_name is distinct from v_name);
    perform app.system_write(false);
  end loop;

  return coalesce(new, old);
end $$;

create or replace function app.vehicle_driver_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if app.in_system_write() then return new; end if;
  if tg_op = 'INSERT' then
    new.current_driver_id            := null;
    new.current_contractor_worker_id := null;
    new.current_driver_name          := null;
  else
    new.current_driver_id            := old.current_driver_id;
    new.current_contractor_worker_id := old.current_contractor_worker_id;
    new.current_driver_name          := old.current_driver_name;
  end if;
  return new;
end $$;

-- כמו `assign_vehicle_driver` (0089), לעובד מסגל קבלן.
create or replace function assign_vehicle_contractor_driver(
  p_vehicle uuid, p_contractor_worker uuid,
  p_from date default current_date, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app.profile_id();
  v_open  vehicle_driver_assignments;
  v_name  text;
  v_id    uuid;
begin
  perform app.require('fleet.drivers_manage', 'אין לך הרשאה להצמיד נהג לרכב');

  if not exists (select 1 from vehicles where id = p_vehicle and deleted_at is null) then
    raise exception 'הרכב לא נמצא';
  end if;
  select w.full_name into v_name
    from contractor_workers w
    join contractors c on c.id = w.contractor_id and c.deleted_at is null
   where w.id = p_contractor_worker and w.is_active and w.deleted_at is null;
  if v_name is null then
    raise exception 'עובד הקבלן לא נמצא';
  end if;

  select * into v_open from vehicle_driver_assignments
   where vehicle_id = p_vehicle and to_date is null and deleted_at is null
   for update;

  if v_open.id is not null and v_open.contractor_worker_id = p_contractor_worker then
    return v_open.id;
  end if;

  if v_open.id is not null then
    update vehicle_driver_assignments
       set to_date = greatest(p_from - 1, v_open.from_date)
     where id = v_open.id;
  end if;

  insert into vehicle_driver_assignments
    (vehicle_id, contractor_worker_id, driver_name, from_date, note, created_by, creator_name)
  values (p_vehicle, p_contractor_worker, v_name,
          coalesce(p_from, current_date), p_note, v_actor,
          (select full_name from profiles where id = v_actor))
  returning id into v_id;

  return v_id;
end $$;

revoke execute on function assign_vehicle_contractor_driver(uuid, uuid, date, text) from anon, public;
grant  execute on function assign_vehicle_contractor_driver(uuid, uuid, date, text) to authenticated;

-- עובדי הקבלן שאפשר להצמיד לרכב — רק למי שמצמיד נהגים.
create or replace function vehicle_driver_candidates()
returns table (contractor_worker_id uuid, full_name text, contractor_name text, has_login boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require('fleet.drivers_manage', 'אין לך הרשאה להצמיד נהג לרכב');
  return query
  select w.id, w.full_name, c.name,
         exists (select 1 from profiles p
                  where p.contractor_worker_id = w.id and p.deleted_at is null)
    from contractor_workers w
    join contractors c on c.id = w.contractor_id and c.deleted_at is null
   where w.is_active and w.deleted_at is null
   order by c.name, w.full_name;
end $$;

revoke execute on function vehicle_driver_candidates() from anon, public;
grant  execute on function vehicle_driver_candidates() to authenticated;

-- ===== 3. המשמרת של עובד קבלן ==============================================

-- ‏`app.planned_shifts_many` (0178) לפי שורת הסגל: רק מה שהבדיקה צריכה —
-- תחילת המשמרת, מחסן/שטח, והמשימה הראשונה. פנימית.
create or replace function app.contractor_worker_shift_starts(
  p_ids uuid[], p_from date, p_to date)
returns table (contractor_worker_id uuid, shift_start timestamptz, work_site text, first_task_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_gap interval;
begin
  v_gap := make_interval(mins => coalesce(
    (app.attendance_config('attendance.clock') ->> 'merge_gap_minutes')::int, 120));

  return query
  with mine as (
    select w.contractor_worker_id as wid, w.task_id as tid,
           bool_or(w.work_site = 'warehouse') as is_wh
      from task_contractor_workers w
     where w.contractor_worker_id = any(p_ids)
     group by w.contractor_worker_id, w.task_id
  ),
  base as (
    select m.wid, t.id as tid,
           case when m.is_wh then 'warehouse' else 'field' end as site,
           case when m.is_wh and t.warehouse_start_time is not null
                then app.warehouse_start_at(t.task_date, t.warehouse_start_time, t.onsite_start_time)
                else ((t.task_date + coalesce(t.onsite_start_time, t.warehouse_start_time))
                        at time zone 'Asia/Jerusalem') end as b_start,
           ((t.task_date + coalesce(t.onsite_start_time, t.warehouse_start_time))
             at time zone 'Asia/Jerusalem')
             + make_interval(mins => round(coalesce(t.hours_count, 0) * 60)::int) as b_end
      from mine m
      join tasks t on t.id = m.tid
      join statuses st on st.id = t.status_id
     where t.deleted_at is null
       and (t.task_date between p_from and p_to
            or (t.task_date = p_to + 1 and m.is_wh
                and t.warehouse_start_time is not null
                and t.onsite_start_time is not null
                and t.warehouse_start_time > t.onsite_start_time))
       and coalesce(t.onsite_start_time, t.warehouse_start_time) is not null
       and st.code = 'assigned'
  ),
  ordered as (
    select b.*, max(b.b_end) over (
             partition by b.wid order by b.b_start, b.tid
             rows between unbounded preceding and 1 preceding) as prev_end
      from base b
  ),
  grouped as (
    select o.*, sum(case when o.prev_end is null or o.b_start - o.prev_end > v_gap then 1 else 0 end)
             over (partition by o.wid order by o.b_start, o.tid
                   rows between unbounded preceding and current row) as grp
      from ordered o
  )
  select g.wid, min(g.b_start),
         (array_agg(g.site order by g.b_start, g.tid))[1],
         (array_agg(g.tid  order by g.b_start, g.tid))[1]
    from grouped g
   group by g.wid, g.grp;
end $$;

revoke execute on function app.contractor_worker_shift_starts(uuid[], date, date) from anon, authenticated, public;

-- ===== 4. הבדיקה ===========================================================

alter table fleet_departure_checks alter column profile_id drop not null;
alter table fleet_departure_checks
  add column if not exists contractor_worker_id uuid references contractor_workers(id) on delete cascade;
alter table fleet_departure_checks drop constraint if exists fleet_departure_checks_one_driver;
alter table fleet_departure_checks
  add constraint fleet_departure_checks_one_driver check (num_nonnulls(profile_id, contractor_worker_id) = 1);
alter table fleet_departure_checks
  drop constraint if exists fleet_departure_checks_profile_id_vehicle_id_shift_start_key;
alter table fleet_departure_checks drop constraint if exists fleet_departure_checks_driver_uk;
alter table fleet_departure_checks
  add constraint fleet_departure_checks_driver_uk
  unique nulls not distinct (profile_id, contractor_worker_id, vehicle_id, shift_start);

comment on table fleet_departure_checks is
  'בדיקת יציאה לפני משמרת (0247/0248): שורה לכל נהג (פרופיל או עובד קבלן)+רכב+תחילת משמרת. כן/לא בלבד — לא מיקום.';

create or replace function fleet_departure_due(p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_set      jsonb := app.fleet_departure_settings();
  v_before   interval := make_interval(mins => (v_set ->> 'minutes_before')::int);
  v_lookback interval := make_interval(mins => (v_set ->> 'lookback_minutes')::int);
  v_drivers  uuid[];
  v_workers  uuid[];
  v_today    date := (p_now at time zone 'Asia/Jerusalem')::date;
  v_checks   jsonb;
begin
  if not (v_set ->> 'enabled')::boolean then
    return jsonb_build_object('settings', v_set, 'checks', '[]'::jsonb);
  end if;

  select array_agg(distinct v.current_driver_id) filter (where v.current_driver_id is not null),
         array_agg(distinct v.current_contractor_worker_id) filter (where v.current_contractor_worker_id is not null)
    into v_drivers, v_workers
    from vehicles v
   where v.deleted_at is null and v.fleet_device_id is not null;

  if v_drivers is null and v_workers is null then
    return jsonb_build_object('settings', v_set, 'checks', '[]'::jsonb);
  end if;

  with linked as (
    select v.id as vehicle_id, v.fleet_device_id,
           v.current_driver_id as profile_id, v.current_contractor_worker_id as worker_id
      from vehicles v
     where v.deleted_at is null and v.fleet_device_id is not null
       and (v.current_driver_id is not null or v.current_contractor_worker_id is not null)
  ),
  -- היום ומחר: משמרת מחסן מוקדמת של מחר יכולה להתחיל הערב (0163)
  shifts as (
    select s.profile_id, null::uuid as worker_id, s.shift_start, s.work_site, s.first_task_id
      from app.planned_shifts_many(coalesce(v_drivers, '{}'), v_today, v_today + 1) s
    union all
    select null::uuid, w.contractor_worker_id, w.shift_start, w.work_site, w.first_task_id
      from app.contractor_worker_shift_starts(coalesce(v_workers, '{}'), v_today, v_today + 1) w
  ),
  firsts as (
    select l.profile_id, l.worker_id, l.vehicle_id, l.fleet_device_id, s.shift_start, s.work_site,
           s.first_task_id, least(s.shift_start - v_lookback, p_now - interval '1 minute') as since,
           'first'::text as phase
      from shifts s
      join linked l on (l.profile_id = s.profile_id or l.worker_id = s.worker_id)
     where p_now >= s.shift_start - v_before
       and p_now <  s.shift_start + interval '15 minutes'
       and not exists (select 1 from fleet_departure_checks c
                        where c.profile_id is not distinct from l.profile_id
                          and c.contractor_worker_id is not distinct from l.worker_id
                          and c.vehicle_id = l.vehicle_id
                          and c.shift_start = s.shift_start)
  ),
  follows as (
    select c.profile_id, c.contractor_worker_id, c.vehicle_id, v.fleet_device_id, c.shift_start,
           c.work_site, c.first_task_id, c.since, 'follow'::text as phase
      from fleet_departure_checks c
      join vehicles v on v.id = c.vehicle_id and v.deleted_at is null and v.fleet_device_id is not null
     where c.status = 'alerted'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'profile_id', x.profile_id, 'contractor_worker_id', x.worker_id,
           'vehicle_id', x.vehicle_id,
           'fleet_device_id', x.fleet_device_id, 'shift_start', x.shift_start,
           'work_site', x.work_site, 'first_task_id', x.first_task_id,
           'since', x.since, 'phase', x.phase)
         order by x.shift_start), '[]'::jsonb)
    into v_checks
    from (select f.profile_id, f.worker_id, f.vehicle_id, f.fleet_device_id, f.shift_start,
                 f.work_site, f.first_task_id, f.since, f.phase from firsts f
          union all
          select w.profile_id, w.contractor_worker_id, w.vehicle_id, w.fleet_device_id, w.shift_start,
                 w.work_site, w.first_task_id, w.since, w.phase from follows w) x;

  return jsonb_build_object('settings', v_set, 'checks', v_checks);
end $$;

revoke execute on function fleet_departure_due(timestamptz) from anon, authenticated, public;
grant  execute on function fleet_departure_due(timestamptz) to service_role;

-- ===== 5. הנמענים ==========================================================

-- מנהלים פעילים + הנמענים מההגדרות (צוות פעיל), כל אחד פעם אחת. פנימית.
create or replace function app.fleet_departure_notify(
  p_type text, p_title text, p_body text, p_task uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  r     record;
  v_n   int := 0;
  v_ids uuid[] := array(
    select jsonb_array_elements_text(app.fleet_departure_settings() -> 'recipients')::uuid);
begin
  for r in
    select p.id from profiles p
     where p.is_active and p.deleted_at is null
       and (p.is_admin or (p.user_kind = 'staff' and p.id = any(v_ids)))
  loop
    perform app.notify(r.id, p_type, p_title, p_body, 'task', p_task);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function app.fleet_departure_notify(text, text, text, uuid) from anon, authenticated, public;

-- ===== 6. התשובה מוייפר פליט ===============================================

create or replace function fleet_departure_report(p_results jsonb, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r          jsonb;
  v_profile  uuid;
  v_worker   uuid;
  v_vehicle  uuid;
  v_start    timestamptz;
  v_moved    boolean;
  v_first    timestamptz;
  v_last     timestamptz;
  v_task     uuid;
  v_site     text;
  v_name     text;
  v_car      text;
  v_where    text;
  v_label    text;
  v_status   text;
  v_row      fleet_departure_checks;
  v_alerts   int := 0;
  v_started  int := 0;
  v_ok       int := 0;
  v_closed   int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('fleet_departure_report', 0));

  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb))
  loop
    v_profile := nullif(r ->> 'profile_id', '')::uuid;
    v_worker  := nullif(r ->> 'contractor_worker_id', '')::uuid;
    v_vehicle := (r ->> 'vehicle_id')::uuid;
    v_start   := (r ->> 'shift_start')::timestamptz;
    v_moved   := coalesce((r ->> 'moved')::boolean, false);
    v_first   := nullif(r ->> 'first_moved_at', '')::timestamptz;
    v_last    := nullif(r ->> 'last_report_at', '')::timestamptz;
    v_task    := nullif(r ->> 'first_task_id', '')::uuid;
    v_site    := case when r ->> 'work_site' = 'warehouse' then 'warehouse' else 'field' end;
    continue when num_nonnulls(v_profile, v_worker) <> 1 or v_vehicle is null or v_start is null;

    if v_profile is not null then
      select p.full_name into v_name from profiles p where p.id = v_profile;
    else
      select w.full_name into v_name from contractor_workers w where w.id = v_worker;
    end if;
    select v.name || coalesce(' (' || nullif(v.plate_number, '') || ')', '') into v_car
      from vehicles v where v.id = v_vehicle;

    select * into v_row from fleet_departure_checks
     where profile_id is not distinct from v_profile
       and contractor_worker_id is not distinct from v_worker
       and vehicle_id = v_vehicle and shift_start = v_start
       for update;

    if not found then
      v_status := case when v_moved then 'ok' else 'alerted' end;
      insert into fleet_departure_checks (
        profile_id, contractor_worker_id, vehicle_id, shift_start, work_site, first_task_id, since,
        status, checked_at, alerted_at, first_moved_at, last_report_at, reports_since)
      values (
        v_profile, v_worker, v_vehicle, v_start, v_site, v_task,
        coalesce((r ->> 'since')::timestamptz, v_start), v_status,
        p_now, case when v_moved then null else p_now end, v_first, v_last,
        nullif(r ->> 'reports_since', '')::int)
      on conflict on constraint fleet_departure_checks_driver_uk do nothing;

      if v_moved then
        v_ok := v_ok + 1;
      else
        if v_site = 'warehouse' then
          select coalesce(' — מחסן ' || wh.name, ' — מחסן') into v_where
            from tasks t left join customers c on c.id = t.customer_id
            left join warehouses wh on wh.id = coalesce(t.warehouse_id, c.warehouse_id)
           where t.id = v_task;
          v_where := coalesce(v_where, ' — מחסן');
        else
          select ' — ' || coalesce(nullif(e.end_client_name, ''), nullif(t.title, ''), cu.name, 'שטח')
            into v_where
            from tasks t left join events e on e.id = t.event_id
            left join customers cu on cu.id = t.customer_id
           where t.id = v_task;
          v_where := coalesce(v_where, '');
        end if;
        v_label := case
          when v_last is null or coalesce(nullif(r ->> 'reports_since', '')::int, 0) = 0
            then 'המכשיר לא דיווח' || coalesce(' מאז ' || app.jlm_hhmi(v_last), '')
                 || ' — אולי כבוי או בלי קליטה.'
          else 'בלי תזוזה מאז ' || app.jlm_hhmi(coalesce((r ->> 'since')::timestamptz, v_start)) || '.'
        end;
        perform app.fleet_departure_notify('vehicle_not_started',
          coalesce(v_name, 'עובד') || ' — הרכב עוד לא יצא',
          'משמרת ב-' || app.jlm_hhmi(v_start) || v_where || ' · ' || coalesce(v_car, 'רכב') || '. ' || v_label,
          v_task);
        v_alerts := v_alerts + 1;
      end if;

    elsif v_row.status = 'alerted' then
      if v_moved then
        update fleet_departure_checks
           set status = 'moved_late', first_moved_at = v_first, last_report_at = v_last,
               checked_at = p_now, closed_at = p_now
         where id = v_row.id;
        perform app.fleet_departure_notify('vehicle_started',
          coalesce(v_name, 'עובד') || ' יצא לדרך',
          coalesce(v_car, 'הרכב') || ' זז ב-' || app.jlm_hhmi(coalesce(v_first, p_now))
            || ' · המשמרת ב-' || app.jlm_hhmi(v_start) || '.',
          v_row.first_task_id);
        v_started := v_started + 1;
      else
        update fleet_departure_checks
           set last_report_at = v_last, checked_at = p_now,
               reports_since = nullif(r ->> 'reports_since', '')::int
         where id = v_row.id;
      end if;
    end if;
  end loop;

  update fleet_departure_checks
     set status = 'never_moved', closed_at = p_now
   where status = 'alerted' and shift_start + interval '2 hours' <= p_now;
  get diagnostics v_closed = row_count;

  return jsonb_build_object('alerts', v_alerts, 'started', v_started, 'ok', v_ok, 'closed', v_closed);
end $$;

revoke execute on function fleet_departure_report(jsonb, timestamptz) from anon, authenticated, public;
grant  execute on function fleet_departure_report(jsonb, timestamptz) to service_role;

-- התזמון יוצא גם כשהנהג היחיד הוא עובד קבלן.
create or replace function app.fleet_departure_kick()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url    text := app.server_setting('fleet_departure_url');
  v_secret text := app.server_setting('fleet_departure_secret');
begin
  if v_url is null or v_secret is null then return; end if;
  if to_regproc('net.http_post') is null then return; end if;
  if not (app.fleet_departure_settings() ->> 'enabled')::boolean then return; end if;
  if not exists (select 1 from vehicles
                  where deleted_at is null and fleet_device_id is not null
                    and (current_driver_id is not null or current_contractor_worker_id is not null)) then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
  using v_url,
        jsonb_build_object('Content-Type', 'application/json', 'x-sweep-secret', v_secret),
        '{}'::jsonb;
exception when others then
  raise notice 'fleet departure kick failed: %', sqlerrm;
end $$;

revoke execute on function app.fleet_departure_kick() from anon, authenticated, public;

-- ===== 7. על מה מותר לשאול — עם הנהג מסגל הקבלן ==============================

drop function if exists fleet_location_targets(uuid[]);

create function fleet_location_targets(p_vehicle_ids uuid[] default null)
returns table (
  vehicle_id                   uuid,
  fleet_device_id              integer,
  name                         text,
  plate_number                 text,
  current_driver_id            uuid,
  current_contractor_worker_id uuid,
  current_driver_name          text
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require('fleet.location_view');
  return query
  select v.id, v.fleet_device_id, v.name, v.plate_number, v.current_driver_id,
         v.current_contractor_worker_id, v.current_driver_name
    from vehicles v
   where v.deleted_at is null
     and v.fleet_device_id is not null
     and (p_vehicle_ids is null or v.id = any (p_vehicle_ids))
   order by v.name, v.plate_number;
end $$;

revoke execute on function fleet_location_targets(uuid[]) from anon, public;
grant execute on function fleet_location_targets(uuid[]) to authenticated;
