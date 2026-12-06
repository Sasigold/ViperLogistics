-- 0246: הרכב מראה איפה הוא — קישור לוייפר פליט ומיקום חי
--
-- הבקשה (בעל המערכת): **"שיהיה לי מיקום של הרכבים, שזה יילקח מתוך וייפר
-- פליט. ברשימת הרכבים אני משייך רכב לרכב קיים בוייפר פליט, ורואה מיקום
-- והיסטוריה."**
--
-- המיקומים נשארים בוייפר פליט (Traccar). אנחנו לא שומרים אותם: כל צפייה
-- נשאלת מחדש דרך ה-API של וייפר פליט (נתיבי `locations`, מפתח עם הרשאת
-- `locations`), שמפעיל את כללי הפרטיות של הצי — אין מיקום מחוץ לשעות העבודה
-- או במצב פרטי — ורושם כל צפייה ביומן הצפייה שלו עם שם האדם מכאן. פונקציית
-- הקצה `fleet-locations` מחזיקה את המפתח כסוד, ולעולם לא הדפדפן.
--
--   1. ‏**ההרשאה** `fleet.location_view` — צוות משרד בלבד, כבויה כברירת מחדל,
--      מסוכנת (מיקום של עובד). אינה נגזרת מ-`fleet.view`: מי שמנהל מסמכי
--      רכב אינו בהכרח מי שרואה איפה הנהג נמצא.
--   2. ‏**הקישור** `vehicles.fleet_device_id` — מזהה המכשיר ב-Traccar
--      (`traccar_device_id` של `/v1/vehicles` בוייפר פליט). רכב אחד בפליט
--      משויך לרכב חי אחד כאן. נכתב בעריכת הרכב (`fleet.edit`, המדיניות
--      הקיימת של `vehicles`).
--   3. ‏**`fleet_location_targets(vehicle_ids)`** — התשובה היחידה לשאלה "על
--      אילו מכשירים מותר לפונקציה לשאול בשבילי": רכבים חיים ומקושרים בלבד,
--      ורק למי שמחזיק את המפתח. ‏definer, כי מי שרואה מיקום בלו״ז העבודה
--      (סדרן) אינו בהכרח מחזיק `fleet.view`, והשער כתוב בפנים. הפונקציה
--      שואלת אותה בשם המשתמש — ה-JWT שלו — ולכן הדפדפן אינו יכול לבקש
--      מכשיר שאינו מקושר.

-- ===== 1. ההרשאה ============================================================

select app.register_permission('fleet.location_view', 'fleet', 'צפייה במיקום רכבים',
  'מיקום חי, נסיעות ומסלול מתוך וייפר פליט, לפי כללי הפרטיות של הצי. כל צפייה נרשמת ביומן הצפייה שם',
  'action', false, true, array['staff']::user_kind[], null, 110);

-- ===== 2. הקישור ============================================================

alter table vehicles add column if not exists fleet_device_id integer
  check (fleet_device_id is null or fleet_device_id > 0);

comment on column vehicles.fleet_device_id is
  'מזהה המכשיר ב-Traccar של וייפר פליט (0246). null = הרכב אינו מקושר לאיתור.';

create unique index if not exists vehicles_fleet_device_uk on vehicles (fleet_device_id)
  where fleet_device_id is not null and deleted_at is null;

-- ===== 3. על מה מותר לשאול ===================================================

create or replace function fleet_location_targets(p_vehicle_ids uuid[] default null)
returns table (
  vehicle_id          uuid,
  fleet_device_id     integer,
  name                text,
  plate_number        text,
  current_driver_id   uuid,
  current_driver_name text
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require('fleet.location_view');
  return query
  select v.id, v.fleet_device_id, v.name, v.plate_number, v.current_driver_id, v.current_driver_name
    from vehicles v
   where v.deleted_at is null
     and v.fleet_device_id is not null
     and (p_vehicle_ids is null or v.id = any (p_vehicle_ids))
   order by v.name, v.plate_number;
end $$;

revoke execute on function fleet_location_targets(uuid[]) from anon, public;
grant execute on function fleet_location_targets(uuid[]) to authenticated;
