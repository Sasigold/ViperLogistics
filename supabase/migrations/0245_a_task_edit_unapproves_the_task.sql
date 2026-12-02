-- 0245: עריכת לקוח בפרט של משימה מורידה מאישור את המשימה הזו בלבד
--
-- הבקשה (בעל המערכת, על 0244): **"עריכה של לקוח לדברים שקשורים למשימה
-- ספציפית — שעות, כמות עובדים, משאיות, זמן המשימה — תוציא מאישור את המשימה
-- הספציפית. שאר הדברים — את כל האירוע."**
--
-- עד כאן (0115/0125, ו-0244 אחריהן) כל עריכת לקוח שנגעה במפרט הורידה את
-- האישור מהאירוע, ו-0244 הורידה איתו את אישורי כל המשימות. מעכשיו:
--
--   1. ‏`app.tasks_unapprove_event` (0115) — כשלקוח משנה עמודת תכנון של משימה
--      (תאריך, שעת שטח/מחסן, שעות, עובדים, אופן ביצוע, משאיות, מיקום) היא
--      מחזירה **את המשימה הזו** לממתין. ‏`events.approved_at` יורד מעצמו
--      (0244: האירוע מאושר רק כשכל משימות וייפר מאושרות), ושאר המשימות
--      נשארות מאושרות. הטריגר כבר אינו מדלג על `system_write`: שמירת טופס
--      האירוע כותבת את בלוקי ההקמה והפירוק תחתיו (`apply_event_task_block`),
--      וזו בדיוק העריכה שצריך לתפוס. הוא עדיין רק ללקוח (`customer_user`) —
--      קליטות ViperFlow/Arco רצות בלי משתמש ואינן נוגעות.
--   2. ‏`update_event` (הגוף החי, תיקון נקודתי כמו 0171) — גלאי האישור מחריג גם את שינויי
--      פרטי המשימה ביומן (`field_key` ‏task_*), כך ששמירת טופס שכל מה ששינתה
--      הוא שעות ההקמה אינה מורידה את הפירוק. כל שינוי אחר בטופס — תאריך
--      האירוע, מיקום, כמות המשאיות של האירוע, הערות, שדות מותאמים, הוספה או
--      הסרה של משימה — מוריד את האירוע כולו, כמו קודם.
--
-- "כמות משאיות" שבטופס האירוע היא של האירוע (`events.truck_count`), ולכן
-- היא בצד "כל האירוע"; המשאיות של משימה (`tasks.truck_ids`, בלו״ז) — של המשימה.

-- ===== 1. הטריגר על המשימה =================================================

create or replace function app.tasks_unapprove_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_sys boolean := app.in_system_write();
begin
  if auth.uid() is null then return null; end if;
  if app.user_kind() <> 'customer_user' then return null; end if;
  if new.event_id is null or new.deleted_at is not null then return null; end if;
  if new.approval is distinct from 'approved' then return null; end if;
  -- ‏`update of` נורה גם כשהערך נכתב מחדש זהה — וטופס האירוע שולח את כל
  -- הבלוק בכל שמירה. רק שינוי אמיתי מוריד את האישור.
  if (new.task_date, new.warehouse_start_time, new.onsite_start_time, new.hours_count,
      new.worker_count, new.execution_method_id, new.truck_ids, new.location_text)
     is not distinct from
     (old.task_date, old.warehouse_start_time, old.onsite_start_time, old.hours_count,
      old.worker_count, old.execution_method_id, old.truck_ids, old.location_text) then
    return null;
  end if;

  -- רק המשימה הזו חוזרת לממתין; הסנכרון של 0244 מוריד את האירוע.
  perform app.system_write(true);
  update tasks set approval = null, approval_at = null, approval_by = null
   where id = new.id and approval = 'approved';
  perform app.system_write(v_sys);
  return null;
end $$;

comment on function app.tasks_unapprove_event() is
  'עריכת לקוח בעמודת תכנון של משימה מחזירה את המשימה הזו לממתין לאישור (0245); '
  'האירוע יורד מאישור דרך app.event_approval_sync (0244). סטטוס אינו ברשימה.';

revoke execute on function app.tasks_unapprove_event() from anon, authenticated, public;

-- ===== 2. update_event ======================================================
-- הגוף החי (0170, פחות שורת `payment_terms` של 0171) נקרא ב-`pg_get_functiondef`,
-- והגלאי מוחלף בו — אותה טכניקה של 0171: עוגן שאינו נמצא פעם אחת בדיוק
-- מפיל את המיגרציה. הכתבה מחדש של 230 שורות הייתה מסוכנת יותר.

do $mig$
declare
  v_src  text;
  v_from text;
begin
  v_src := pg_get_functiondef('public.update_event(uuid, jsonb)'::regprocedure);

  v_from := $a$and not (kind = 'changed' and field_key = 'status_id'));$a$;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'update_event: עוגן גלאי האישור לא נמצא פעם אחת';
  end if;
  execute replace(v_src, v_from, $a$and not (kind = 'changed' and field_key = 'status_id')
                                 -- ‏0245: פרטי משימה מורידים את המשימה שלהם בלבד
                                 -- (app.tasks_unapprove_event), ולא את האירוע כולו.
                                 and not (kind = 'changed' and field_key in (
                                   'task_date', 'task_onsite_start_time',
                                   'task_warehouse_start_time', 'task_hours_count',
                                   'task_worker_count', 'task_execution_method',
                                   'task_performed_by')));$a$);
end $mig$;
