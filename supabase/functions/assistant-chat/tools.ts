// הכלים של עוזר ה-AI באפליקציה (0250).
//
// כל הכלים של עוזר הוואטסאפ זמינים כאן כמו שהם (`READ`/`PREPARE`/`execOp`
// מ-whatsapp-webhook/tools.ts), ועליהם הכלים של החלונית: נוכחות, עומס צפוי,
// התנגשויות וחוסרים, תובנות, ושלושה שינויים — שיבוץ הוגן לטווח, מחליף לעובד
// והעתקת שעות נוכחות. הכללים זהים: כל קריאה רצה בשם המשתמש (`asUser`), שינוי
// רק מוכן ונבדק בטרנזקציה שמתבטלת, והוא רץ רק אחרי "אשר", בטרנזקציה אחת.
//
// שיבוץ ומחליף נשענים על `_shared/crewPlanner.ts` (טהור, נבדק ב-vitest): כאן
// רק הקריאה מהמסד אל המספרים שהוא צריך, והחזרה מהצעה אל פעולות ושורות תצוגה.
// "פנוי" נמדד בחלון הרחב של המשימה (מהיציאה מהמחסן, `app.task_window(…,
// true)`), ומשימה בלי שעה או בלי שעות תופסת את כל היום שלה — זהירות יתרה מול
// `assignment_conflicts`, כך שהצעה לעולם אינה יוצרת התנגשות שהמערכת מכירה.

import type { Tx } from '../whatsapp-webhook/db.ts'
import { asUser, dbError } from '../whatsapp-webhook/db.ts'
import {
  BOARD_COLUMNS,
  execOp as waExecOp,
  json,
  likePattern,
  link,
  PREPARE as WA_PREPARE,
  range,
  rangeText,
  READ as WA_READ,
  taskTitle,
} from '../whatsapp-webhook/tools.ts'
import type { BoardRow, ExecResult, PendingOp, ToolCtx, ToolOutcome } from '../whatsapp-webhook/tools.ts'
import { ArgError, args, crewSize, lineAssign, roleHe } from '../_shared/assistant.ts'
import { webToolByName } from '../_shared/assistantWeb.ts'
import type { BriefInput } from '../_shared/assistantWeb.ts'
import { bestCandidate, CREW_ROLES, doubleBookings, planCrew } from '../_shared/crewPlanner.ts'
import type { CrewRole, Interval, PlanPerson, PlanTask } from '../_shared/crewPlanner.ts'
import { addDays, fmtDay, israelNow } from '../_shared/whatsapp.ts'
import { EXPLORE_READ, gatherMore } from './explore.ts'

type Input = Record<string, unknown>

/** משימה בלי שעות נספרת בחלוקה ההוגנת כיום עבודה */
const UNTIMED_HOURS = 8
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_LIST = 25

// ===== ההקשר של כלי בחלונית =================================================

/** ההקשר של כלי בחלונית (ושל הסיכום היומי): מנהל מערכת, צ'אט פרטי, קישורים יחסיים */
export function webToolCtx(me: { uid: string; profileId: string }, now: Date): ToolCtx {
  return {
    uid: me.uid,
    profileId: me.profileId,
    isAdmin: true,
    offered: new Set(),
    // אין כאן קבוצה ואין קובץ: הכלים של וואטסאפ רואים צ'אט פרטי
    chat: { id: 'web', isGroup: false, participants: [], botWid: '' },
    today: israelNow(now).date,
    now,
    // קישורים יחסיים: החלונית פותחת אותם בתוך האפליקציה
    appUrl: '',
    file: null,
    anthropicKey: Deno.env.get('ANTHROPIC_API_KEY') ?? '',
  }
}

// ===== עזרים =================================================================

/** טווח: period או date_from/date_to, ובלעדיהם `days` ימים שמתחילים היום */
function rangeOr(ctx: ToolCtx, i: Input, days: number, maxDays: number): { from: string; to: string } {
  if (i.period || i.date_from || i.date_to) return range(ctx, i, 'today', maxDays)
  return { from: ctx.today, to: addDays(ctx.today, days - 1) }
}

/** שיבוץ רק מהיום והלאה */
function fromToday(ctx: ToolCtx, r: { from: string; to: string }): { from: string; to: string } {
  if (r.to < ctx.today) throw new ArgError('this range is in the past — crew changes are prepared only from today on')
  return { from: r.from < ctx.today ? ctx.today : r.from, to: r.to }
}

/** החלון של משימה ב-SQL; יום שלם כשאין לה שעה או שעות */
const WIN = (id: string, date: string, fromWarehouse: string) =>
  `coalesce(nullif(app.task_window(${id}, ${fromWarehouse}), 'empty'::tstzrange),
            tstzrange((${date})::timestamp at time zone 'Asia/Jerusalem',
                      ((${date}) + 1)::timestamp at time zone 'Asia/Jerusalem', '[)'))`

/** טביעת האצבע של הצוות על משימה — "אשר" רץ רק אם היא לא השתנתה */
const CREW_FP = (taskExpr: string) =>
  `(select coalesce(string_agg(a.profile_id::text || ':' || a.role::text, ',' order by a.profile_id, a.role::text), '')
      from task_assignments a where a.task_id = ${taskExpr})`

interface Person {
  id: string
  name: string
}

/** איש צוות פעיל לפי שם (או חלק ממנו) או profile_id */
async function resolvePerson(tx: Tx, raw: unknown, what: string): Promise<Person> {
  if (typeof raw !== 'string' || !raw.trim()) throw new ArgError(`${what} is required`)
  const q = raw.trim().slice(0, 80)
  if (UUID_RE.test(q)) {
    const [p] = await tx`
      select id, full_name from profiles
       where id = ${q.toLowerCase()}::uuid and user_kind = 'staff' and is_active and deleted_at is null`
    if (!p) throw new ArgError(`${what}: no active staff member has this profile_id`)
    return { id: String(p.id), name: String(p.full_name) }
  }
  const rows = (await tx`
    select id, full_name from profiles
     where user_kind = 'staff' and is_active and deleted_at is null and full_name ilike ${likePattern(q)}
     order by full_name
     limit 8`) as unknown as { id: string; full_name: string }[]
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
  const exact = rows.filter((r) => norm(r.full_name) === norm(q))
  if (exact.length === 1) return { id: exact[0].id, name: exact[0].full_name }
  if (rows.length === 1) return { id: rows[0].id, name: rows[0].full_name }
  if (!rows.length) throw new ArgError(`${what}: no active staff member matches "${q}" — check the name with staff_lookup`)
  throw new ArgError(
    `${what}: "${q}" matches several people: ${rows.map((r) => `${r.full_name} (${r.id})`).join(', ')} — ask the user which one, then pass the profile_id`,
  )
}

function strings(i: Input, k: string, max: number): string[] {
  const v = i[k]
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) throw new ArgError(`${k} must be an array`)
  if (v.length > max) throw new ArgError(`${k}: at most ${max}`)
  return v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
}

function rolesArg(i: Input): CrewRole[] {
  const raw = strings(i, 'roles', 3)
  for (const r of raw) if (!CREW_ROLES.includes(r as CrewRole)) throw new ArgError(`roles: unknown role ${r}`)
  return raw as CrewRole[]
}

// ===== מה שהמתכנן צריך מהמסד ===================================================

interface CrewTaskRow extends BoardRow {
  contractor_id: string | null
  performed_by: string | null
  customer_self_performing: boolean | null
  status_is_terminal: boolean | null
  truck_need: number
  /** נדרש ראש צוות — הכלל של מפת העומסים (0181): אופן הביצוע, ובלעדיו כן; דריסה על המשימה רק מוסיפה */
  lead_required: boolean
  ws: number
  we: number
  fp: string
}

/** משימות הלו״ז בטווח, עם החלון (במילישניות) וטביעת האצבע של הצוות */
async function loadTasks(tx: Tx, from: string, to: string): Promise<CrewTaskRow[]> {
  return (await tx.unsafe(
    `select ${BOARD_COLUMNS},
            w.contractor_id, w.performed_by, w.customer_self_performing, w.status_is_terminal,
            coalesce(w.event_truck_count, cardinality(w.truck_ids), 0)::int as truck_need,
            (select coalesce(em.requires_team_lead, true) or coalesce(t.requires_team_lead, false)
               from tasks t left join execution_methods em on em.id = t.execution_method_id
              where t.id = w.id) as lead_required,
            (extract(epoch from lower(x.win)) * 1000)::float8 as ws,
            (extract(epoch from upper(x.win)) * 1000)::float8 as we,
            ${CREW_FP('w.id')} as fp
       from work_board_view w
      cross join lateral (select ${WIN('w.id', 'w.task_date', 'true')} as win) x
      where w.task_date between $1::date and $2::date
        and w.event_is_cancelled = false and w.hidden_on_board = false
      order by w.task_date, w.onsite_start_time nulls last
      limit 400`,
    [from, to],
  )) as unknown as CrewTaskRow[]
}

/** אנשי הצוות שיש להם תפקיד צוות, עם החלונות שהם כבר תפוסים בהם והשעות שלהם בטווח */
async function loadPeople(tx: Tx, from: string, to: string): Promise<PlanPerson[]> {
  const rows = (await tx.unsafe(
    `with people as (
       select p.id, p.full_name, array_agg(distinct sr.role::text) as roles
         from profiles p
         join staff_roles sr on sr.profile_id = p.id
        where p.user_kind = 'staff' and p.is_active and p.deleted_at is null
          and sr.role::text in ('worker', 'driver', 'team_lead')
        group by p.id, p.full_name),
     busy as (
       select distinct a.profile_id, t.id as task_id, t.task_date, t.hours_count
         from task_assignments a
         join tasks t on t.id = a.task_id
         left join events e on e.id = t.event_id
         left join statuses es on es.id = e.status_id
        where t.deleted_at is null and coalesce(es.code, '') <> 'cancelled'
          and t.task_date between $1::date - 1 and $2::date + 1
          and a.profile_id in (select id from people))
     select p.id, p.full_name as name, p.roles,
            coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from lower(y.w)) * 1000, extract(epoch from upper(y.w)) * 1000))
                        from (select ${WIN('b.task_id', 'b.task_date', 'true')} as w from busy b where b.profile_id = p.id) y),
                     '[]'::jsonb) as busy,
            coalesce((select sum(coalesce(nullif(b.hours_count, 0), $3::numeric))
                        from busy b where b.profile_id = p.id and b.task_date between $1::date and $2::date), 0)::float8 as hours
       from people p
      order by p.full_name`,
    [from, to, UNTIMED_HOURS],
  )) as unknown as { id: string; name: string; roles: string[]; busy: [number, number][]; hours: number }[]
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    roles: r.roles.filter((x): x is CrewRole => CREW_ROLES.includes(x as CrewRole)),
    busy: r.busy.map(([start, end]) => ({ start: Number(start), end: Number(end) })),
    hours: Number(r.hours),
  }))
}

/**
 * משימה שהצוות שלה הוא שלנו לשבץ: יש לה שעה (בלעדיה אי אפשר לדעת מי פנוי — היא
 * נמנית לחוד, "בלי שעה"), היא לא של קבלן, לא של ארקו ולא של הלקוח, לא הסתיימה ולא עברה.
 */
const ours = (w: CrewTaskRow, nowMs: number) =>
  !!(w.onsite_start_time || w.warehouse_start_time) &&
  !w.contractor_id && w.performed_by !== 'arko' && !w.customer_self_performing && !w.status_is_terminal && w.we > nowMs

const staffLead = (w: CrewTaskRow) =>
  w.team_lead_id && (w.team_lead_kind === 'staff' || !w.team_lead_kind) ? w.team_lead_id : null

function driversOn(w: CrewTaskRow): number {
  const staff = new Set((w.drivers ?? []).map((d) => d.profile_id)).size
  const others =
    (w.contractor_worker_list ?? []).filter((x) => x.role === 'driver').length +
    (w.customer_worker_list ?? []).filter((x) => x.role === 'driver').length
  return staff + others
}

const taskHours = (w: CrewTaskRow) => (w.hours_count && Number(w.hours_count) > 0 ? Number(w.hours_count) : UNTIMED_HOURS)

function planTaskOf(w: CrewTaskRow): PlanTask {
  const onTask = new Set<string>()
  for (const x of [...(w.workers ?? []), ...(w.drivers ?? [])]) onTask.add(x.profile_id)
  const lead = staffLead(w)
  if (lead) onTask.add(lead)
  return {
    id: w.id,
    window: { start: w.ws, end: w.we },
    hours: taskHours(w),
    needWorkers: w.worker_count ?? 0,
    crew: crewSize(w),
    needLead: w.lead_required === true && !w.team_lead_name,
    needDrivers: Math.max(0, (w.truck_need ?? 0) - driversOn(w)),
    onTask: [...onTask],
  }
}

/** השעה (שעון ישראל) של רגע במילישניות */
const hhmm = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms))

// ===== שינוי בצוות: הפעולה שרצה אחרי "אשר" ====================================

interface CrewItem {
  task_id: string
  profile_id: string
  role: CrewRole
}

interface CrewChanges {
  add: CrewItem[]
  remove: CrewItem[]
  /** טביעת האצבע של הצוות בכל משימה שנוגעים בה, כפי שהייתה בהכנה */
  expect: Record<string, string>
  titles: Record<string, string>
  names: Record<string, string>
  summary: string
}

function crewOp(c: CrewChanges, preview: string[], links: string[]): PendingOp {
  return { op: 'crew_changes', args: c as unknown as Record<string, unknown>, preview, links }
}

/** שורות התצוגה של הצעת שיבוץ: משימה בשורה, ומתחתיה מי בכל תפקיד */
function planPreview(
  ctx: ToolCtx,
  rows: Map<string, CrewTaskRow>,
  add: CrewItem[],
  names: Record<string, string>,
  gaps: Map<string, string[]>,
): string[] {
  const byTask = new Map<string, CrewItem[]>()
  for (const x of add) byTask.set(x.task_id, [...(byTask.get(x.task_id) ?? []), x])
  const out: string[] = []
  for (const [taskId, items] of byTask) {
    const w = rows.get(taskId)!
    const at = w.onsite_start_time ? ` · ${w.onsite_start_time.slice(0, 5)}` : ''
    out.push(`• *${taskTitle(ctx, w)}*${at}`)
    const parts = CREW_ROLES.map((role) => {
      const who = items.filter((x) => x.role === role).map((x) => names[x.profile_id])
      if (!who.length) return null
      const label = role === 'worker' && who.length > 1 ? 'עובדים' : role === 'driver' && who.length > 1 ? 'נהגים' : roleHe(role)
      return `${label}: ${who.join(', ')}`
    }).filter(Boolean)
    out.push(`  ${parts.join(' · ')}`)
    const g = gaps.get(taskId)
    if (g?.length) out.push(`  ⚠️ עדיין חסרים: ${g.join(', ')}`)
  }
  return out
}

/** "במשימה אחת" / "ב-3 משימות" */
const inTasks = (n: number) => (n === 1 ? 'במשימה אחת' : `ב-${n} משימות`)

const gapText = (role: CrewRole, n: number) =>
  role === 'team_lead' ? 'ראש צוות' : role === 'driver' ? (n === 1 ? 'נהג אחד' : `${n} נהגים`) : n === 1 ? 'עובד אחד' : `${n} עובדים`

async function execCrewChanges(tx: Tx, c: CrewChanges): Promise<ExecResult> {
  const title = (id: string) => c.titles[id] ?? 'משימה'
  const name = (id: string) => c.names[id] ?? 'איש צוות'
  for (const [taskId, fp] of Object.entries(c.expect)) {
    const [r] = await tx.unsafe(
      `select exists (select 1 from tasks t where t.id = $1::uuid and t.deleted_at is null) as live, ${CREW_FP('$1::uuid')} as fp`,
      [taskId],
    )
    if (!r?.live) throw new Error(`המשימה ${title(taskId)} נמחקה מאז שהשינוי הוכן`)
    if (r.fp !== fp) throw new Error(`הצוות של ${title(taskId)} השתנה מאז שהשינוי הוכן. בקש אותו שוב`)
  }
  for (const x of c.remove) {
    const done = await tx`
      delete from task_assignments
       where task_id = ${x.task_id}::uuid and profile_id = ${x.profile_id}::uuid and role = ${x.role}::assignment_role
       returning id`
    if (!done.length) throw new Error(`אין לך הרשאה להסיר את ${name(x.profile_id)} מ${title(x.task_id)}`)
  }
  for (const x of c.add) {
    const done = await tx`
      insert into task_assignments (task_id, profile_id, role, work_site)
      values (${x.task_id}::uuid, ${x.profile_id}::uuid, ${x.role}::assignment_role, 'field')
      on conflict do nothing
      returning id`
    if (!done.length) throw new Error(`${name(x.profile_id)} כבר משובץ כ${roleHe(x.role)} ב${title(x.task_id)}`)
  }
  // מישהו קיבל בינתיים משימה חופפת? אז ההצעה כבר לא "פנוי"
  for (const x of c.add) {
    const [r] = await tx`select assignment_conflicts(${x.task_id}::uuid, '{}'::uuid[]) as c`
    const hit = ((r.c ?? []) as Record<string, unknown>[]).find((h) => h.kind === 'worker' && h.subject_id === x.profile_id)
    if (hit) throw new Error(`${name(x.profile_id)} כבר משובץ באותו זמן ב${String(hit.task_label ?? 'משימה אחרת')}`)
  }
  return { done: c.summary }
}

// ===== שינוי בשעון: הפעולה שרצה אחרי "אשר" ====================================

interface AttendanceCopy {
  profile_id: string
  name: string
  note: string
  entries: { clock_in: string; clock_out: string; label: string }[]
  summary: string
}

const OVERLAP_SQL = `
  exists (select 1 from attendance_entries x
           where x.profile_id = $1::uuid and x.deleted_at is null and x.status <> 'rejected'
             and tstzrange(x.clock_in_at, coalesce(x.clock_out_at, 'infinity'::timestamptz))
                 && tstzrange($2::timestamptz, $3::timestamptz))`

async function execAttendanceCopy(tx: Tx, a: AttendanceCopy): Promise<ExecResult> {
  for (const e of a.entries) {
    const [o] = await tx.unsafe(`select ${OVERLAP_SQL} as hit`, [a.profile_id, e.clock_in, e.clock_out])
    if (o?.hit) throw new Error(`ל${a.name} כבר יש רשומת נוכחות חופפת ב${e.label}`)
    await tx`select attendance_record_entry(${a.profile_id}::uuid, ${e.clock_in}::timestamptz, ${e.clock_out}::timestamptz, ${a.note})`
  }
  return { done: a.summary }
}

/** כל פעולה שהוכנה — של החלונית או של וואטסאפ — בתוך טרנזקציה שכבר בזהות המשתמש */
export async function execAny(tx: Tx, ctx: Pick<ToolCtx, 'profileId' | 'today'>, op: PendingOp, dry: boolean): Promise<ExecResult> {
  if (op.op === 'crew_changes') return await execCrewChanges(tx, op.args as unknown as CrewChanges)
  if (op.op === 'record_attendance') return await execAttendanceCopy(tx, op.args as unknown as AttendanceCopy)
  return await waExecOp(tx, ctx, op, dry)
}

// ===== שאלות ================================================================

/** כמה היום קרוב לקיבולת: היחס הגבוה מבין עובדים, משאיות וראשי צוות בשעת השיא (כמו המפה) */
function loadRatio(day: Record<string, unknown>, cap: Record<string, number | null>): number {
  const n = (v: unknown) => Number(v ?? 0)
  return Math.max(
    ...[
      ['peak_workers', 'workers'],
      ['peak_trucks', 'trucks'],
      ['peak_leads', 'team_leads'],
    ].map(([k, c]) => (n(cap[c]) > 0 ? n(day[k]) / n(cap[c]) : 0)),
  )
}

const STATUS_HE: Record<string, string> = { approved: 'מאושר', pending: 'ממתין לאישור', rejected: 'נדחה' }

interface DoubleRow {
  profile_id: string
  name: string
  task_id: string
  label: string
  task_date: string
  ws: number
  we: number
}

/** כל השיבוצים בטווח (±יום) עם החלון שבו המערכת עצמה מודדת התנגשות */
async function placedAssignments(tx: Tx, from: string, to: string): Promise<DoubleRow[]> {
  return (await tx.unsafe(
    `with a as (
       select a.profile_id, a.task_id, bool_or(a.work_site = 'warehouse') as wh
         from task_assignments a
         join tasks t on t.id = a.task_id
         left join events e on e.id = t.event_id
         left join statuses es on es.id = e.status_id
        where t.deleted_at is null and coalesce(es.code, '') <> 'cancelled'
          and t.task_date between $1::date - 1 and $2::date + 1
        group by a.profile_id, a.task_id)
     select a.profile_id, p.full_name as name, a.task_id, t.task_date::text as task_date,
            concat_ws(' · ', coalesce(nullif(t.title, ''), tt.name), nullif(e.end_client_name, ''), c.name) as label,
            (extract(epoch from lower(x.w)) * 1000)::float8 as ws, (extract(epoch from upper(x.w)) * 1000)::float8 as we
       from a
       join profiles p on p.id = a.profile_id
       join tasks t on t.id = a.task_id
       join task_types tt on tt.id = t.task_type_id
       left join events e on e.id = t.event_id
       left join customers c on c.id = t.customer_id
      cross join lateral (select app.task_window(a.task_id, a.wh) as w) x
      where x.w is not null and not isempty(x.w)`,
    [from, to],
  )) as unknown as DoubleRow[]
}

function doubles(ctx: ToolCtx, rows: DoubleRow[], from: string, to: string) {
  const byId = new Map(rows.map((r) => [r.task_id, r]))
  return doubleBookings(rows.map((r) => ({ profileId: r.profile_id, name: r.name, taskId: r.task_id, window: { start: r.ws, end: r.we } })))
    .filter((d) => d.taskIds.some((id) => {
      const day = byId.get(id)!.task_date
      return day >= from && day <= to
    }))
    .map((d) => ({
      person: d.name,
      profile_id: d.profileId,
      tasks: d.taskIds.map((id) => {
        const r = byId.get(id)!
        return { task_id: id, label: r.label, day: fmtDay(r.task_date, ctx.today), from: hhmm(r.ws), to: hhmm(r.we) }
      }),
      link: link(ctx, `/board?task=${d.taskIds[0]}&date=${byId.get(d.taskIds[0])!.task_date}`),
    }))
}

const WEB_READ: Record<string, (ctx: ToolCtx, i: Input) => Promise<unknown>> = {
  async attendance(ctx, i) {
    const r = range(ctx, i, 'today', 31)
    return await asUser(ctx.uid, 'read', async (tx) => {
      const person = i.person ? await resolvePerson(tx, i.person, 'person') : null
      const rows = (await tx`
        select e.profile_id, p.full_name as name, e.work_date::text as work_date,
               to_char(e.clock_in_at at time zone 'Asia/Jerusalem', 'HH24:MI') as clock_in,
               to_char(e.clock_out_at at time zone 'Asia/Jerusalem', 'HH24:MI') as clock_out,
               (e.clock_out_at at time zone 'Asia/Jerusalem')::date <> e.work_date as ends_next_day,
               e.actual_hours::float8 as hours, e.status, e.source
          from attendance_entries e
          join profiles p on p.id = e.profile_id
         where e.deleted_at is null
           and e.work_date between ${r.from}::date and ${r.to}::date
           and (${person?.id ?? null}::uuid is null or e.profile_id = ${person?.id ?? null}::uuid)
         order by p.full_name, e.clock_in_at
         limit 500`) as unknown as {
        profile_id: string
        name: string
        work_date: string
        clock_in: string
        clock_out: string | null
        ends_next_day: boolean | null
        hours: number | null
        status: string
        source: string
      }[]
      const people = new Map<string, { profile_id: string; name: string; total_hours: number; entries: unknown[] }>()
      for (const e of rows) {
        const p = people.get(e.profile_id) ?? { profile_id: e.profile_id, name: e.name, total_hours: 0, entries: [] }
        if (e.status !== 'rejected') p.total_hours += e.hours ?? 0
        p.entries.push({
          day: fmtDay(e.work_date, ctx.today),
          clock_in: e.clock_in,
          clock_out: e.clock_out ? `${e.clock_out}${e.ends_next_day ? ' (למחרת)' : ''}` : 'עדיין במשמרת',
          hours: e.hours,
          status: STATUS_HE[e.status] ?? e.status,
          manual: e.source !== 'clock',
        })
        people.set(e.profile_id, p)
      }
      const list = [...people.values()].map((p) => ({ ...p, total_hours: Math.round(p.total_hours * 100) / 100 }))

      // ליום אחד: מי היה משובץ למשימה ולא החתים שעון
      let scheduledWithoutClock: string[] | undefined
      if (r.from === r.to) {
        const missing = await tx`
          select distinct p.full_name
            from task_assignments a
            join tasks t on t.id = a.task_id
            join profiles p on p.id = a.profile_id
            left join statuses s on s.id = t.status_id
            left join events e on e.id = t.event_id
            left join statuses es on es.id = e.status_id
           where t.task_date = ${r.from}::date and t.deleted_at is null
             and coalesce(s.code, '') <> 'draft' and coalesce(es.code, '') <> 'cancelled'
             and (${person?.id ?? null}::uuid is null or a.profile_id = ${person?.id ?? null}::uuid)
             and not exists (select 1 from attendance_entries x
                              where x.profile_id = a.profile_id and x.work_date = t.task_date and x.deleted_at is null)
           order by p.full_name`
        scheduledWithoutClock = missing.map((m) => String(m.full_name))
      }
      return {
        range: rangeText(r, ctx.today),
        person: person?.name ?? 'everyone',
        people: list,
        total_hours: Math.round(list.reduce((s, p) => s + p.total_hours, 0) * 100) / 100,
        truncated: rows.length === 500,
        ...(scheduledWithoutClock ? { scheduled_without_clock_entry: scheduledWithoutClock } : {}),
        link: link(ctx, '/attendance'),
      }
    })
  },

  async load_forecast(ctx, i) {
    const r = rangeOr(ctx, i, 30, 62)
    const d = await asUser(ctx.uid, 'read', async (tx) => {
      const [x] = await tx`select load_heatmap(${r.from}::date, ${r.to}::date, 'all', null) as d`
      return x.d as { days: Record<string, number | string | null>[] | null; meta: { denied?: boolean; capacity?: Record<string, number | null> } }
    })
    if (d.meta?.denied || !d.days) return { error: 'the load map is not available to this user' }
    const cap = d.meta.capacity ?? {}
    const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0))
    const ratio = (day: Record<string, unknown>) => loadRatio(day, cap)
    const busy = d.days.filter((x) => num(x.tasks) > 0)
    const ranked = [...busy].sort((a, b) => ratio(b) - ratio(a) || num(b.peak_workers) - num(a.peak_workers))
    return {
      range: rangeText(r, ctx.today),
      capacity: { workers: cap.workers ?? null, trucks: cap.trucks ?? null, team_leads: cap.team_leads ?? null },
      days_with_tasks: busy.length,
      days_over_capacity: busy.filter((x) => ratio(x) > 1).length,
      busiest_days: ranked.slice(0, 8).map((x) => ({
        date: x.day,
        day: fmtDay(String(x.day), ctx.today),
        tasks: num(x.tasks),
        workers_needed_total: num(x.worker_need),
        workers_staffed_total: num(x.staffed),
        missing_in_staffing: num(x.gap),
        peak_hour: x.peak_hour != null ? `${String(x.peak_hour).padStart(2, '0')}:00` : null,
        peak_workers_at_once: num(x.peak_workers),
        peak_trucks_at_once: num(x.peak_trucks),
        peak_team_leads_at_once: num(x.peak_leads),
        over_capacity: ratio(x) > 1,
        link: link(ctx, `/board?date=${x.day}`),
      })),
      link: link(ctx, '/reports/load'),
    }
  },

  async crew_check(ctx, i) {
    const r = rangeOr(ctx, i, 7, 14)
    const tomorrow = addDays(ctx.today, 1)
    const nowMs = ctx.now.getTime()
    const { tasks, placed } = await asUser(ctx.uid, 'read', async (tx) => ({
      tasks: await loadTasks(tx, r.from, r.to),
      placed: await placedAssignments(tx, r.from, r.to),
    }))
    const missing = tasks
      .filter((w) => ours(w, nowMs))
      .map((w) => ({ w, p: planTaskOf(w) }))
      .map(({ w, p }) => ({
        task_id: w.id,
        task: taskTitle(ctx, w),
        start: (w.onsite_start_time ?? w.warehouse_start_time ?? '').slice(0, 5),
        workers_needed: p.needWorkers,
        crew_size: p.crew,
        missing_workers: Math.max(0, p.needWorkers - p.crew),
        missing_team_lead: p.needLead,
        missing_drivers: p.needDrivers,
        published: w.status_code === 'assigned',
        link: link(ctx, `/board?task=${w.id}&date=${w.task_date}`),
      }))
      .filter((t) => t.missing_workers > 0 || t.missing_team_lead || t.missing_drivers > 0)
    const unpublished = tasks
      .filter((w) => w.task_date === tomorrow && (w.status_code === 'draft' || w.status_code === 'planned'))
      .map((w) => ({ task_id: w.id, task: taskTitle(ctx, w), status: w.status_name, link: link(ctx, `/board?task=${w.id}&date=${w.task_date}`) }))
    const untimed = tasks
      .filter((w) => !w.onsite_start_time && !w.warehouse_start_time && !w.status_is_terminal)
      .map((w) => ({ task_id: w.id, task: taskTitle(ctx, w), link: link(ctx, `/board?task=${w.id}&date=${w.task_date}`) }))
    const dbl = doubles(ctx, placed, r.from, r.to)
    return {
      range: rangeText(r, ctx.today),
      tasks_checked: tasks.length,
      double_bookings: dbl.slice(0, MAX_LIST),
      tasks_missing_crew: missing.slice(0, MAX_LIST),
      tasks_missing_crew_count: missing.length,
      unpublished_tomorrow: unpublished.slice(0, MAX_LIST),
      tasks_without_time: untimed.slice(0, MAX_LIST),
      note: 'tasks delegated to a contractor, performed by Arco or by the customer are not counted as missing crew',
      link: link(ctx, `/board?date=${r.from}`),
    }
  },

  async insights(ctx) {
    const b = await gatherBrief(ctx)
    return {
      today: fmtDay(ctx.today, ctx.today),
      tasks_today: b.todayTasks,
      tasks_tomorrow: b.tomorrowTasks,
      next_7_days: {
        tasks_missing_crew: b.missingCrewTasks,
        workers_missing: b.missingWorkers,
        team_leads_missing: b.missingLead,
        drivers_missing: b.missingDrivers,
        double_bookings: b.doubleBookings,
      },
      unpublished_tomorrow: b.unpublishedTomorrow,
      busiest_day_next_30_days: b.peak
        ? { ...b.peak, day: fmtDay(b.peak.day, ctx.today), hour: b.peak.hour != null ? `${String(b.peak.hour).padStart(2, '0')}:00` : null }
        : null,
      overdue_admin_missions: b.overdueMissions,
      open_customer_balances_this_month: b.receivables,
      attendance: b.attendance
        ? {
            assigned_yesterday_without_clock_entry: b.attendance.noClockYesterday,
            shifts_open_over_14_hours: b.attendance.openShifts,
            late_starts_today: b.attendance.lateToday,
            entries_waiting_for_approval: b.attendance.pendingReview,
          }
        : null,
      past_events_with_open_balance_last_180_days: b.overdue,
      events_whose_final_price_is_stale: b.staleFinal,
      revenue_month_to_date: b.trend
        ? { label: 'הכנסות בטווח', this_month: b.trend.revenue, same_days_last_month: b.trend.prev, days: b.trend.days }
        : null,
      fleet: b.fleet
        ? {
            vehicle_documents_expired: b.fleet.docsExpired,
            vehicle_documents_expiring_soon: b.fleet.docsSoon,
            driver_licenses_expiring_30_days: b.fleet.licenses,
            vehicles_not_started_last_24h: b.fleet.notStarted,
          }
        : null,
      integrations: b.integrations
        ? {
            viperflow_failed_48h: b.integrations.viperflowFailed,
            arco_failed_48h: b.integrations.arcoFailed,
            arco_outbound_stuck: b.integrations.arcoStuck,
          }
        : null,
      details: 'for lists, use crew_check, load_forecast, missions, receivables, attendance, vehicles, integrations_status or query_data',
      links: {
        board: link(ctx, `/board?date=${ctx.today}`),
        load: link(ctx, '/reports/load'),
        payments: link(ctx, '/payments'),
        attendance: link(ctx, '/attendance'),
        vehicles: link(ctx, '/vehicles'),
        integrations: link(ctx, '/integrations'),
      },
    }
  },
}

// ===== "מה חשוב היום" =======================================================

/** המספרים של הכרטיס ושל `insights`. כל חלק נקרא בנפרד: חלק שנכשל חסר, השאר נשאר. */
export async function gatherBrief(ctx: ToolCtx): Promise<BriefInput> {
  const tomorrow = addDays(ctx.today, 1)
  const weekEnd = addDays(ctx.today, 6)
  const nowMs = ctx.now.getTime()
  const out: BriefInput = {
    today: ctx.today,
    todayTasks: 0,
    tomorrowTasks: 0,
    missingCrewTasks: 0,
    missingWorkers: 0,
    missingLead: 0,
    missingDrivers: 0,
    doubleBookings: 0,
    unpublishedTomorrow: 0,
    peak: null,
    overdueMissions: null,
    receivables: null,
  }
  const part = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      console.error(`assistant brief ${name}:`, e)
    }
  }

  await part('week', async () => {
    const { tasks, placed } = await asUser(ctx.uid, 'read', async (tx) => ({
      tasks: await loadTasks(tx, ctx.today, weekEnd),
      placed: await placedAssignments(tx, ctx.today, weekEnd),
    }))
    out.todayTasks = tasks.filter((w) => w.task_date === ctx.today).length
    out.tomorrowTasks = tasks.filter((w) => w.task_date === tomorrow).length
    for (const w of tasks.filter((x) => ours(x, nowMs))) {
      const p = planTaskOf(w)
      const workers = Math.max(0, p.needWorkers - p.crew)
      const drivers = p.needDrivers
      if (workers > 0 || p.needLead || drivers > 0) out.missingCrewTasks++
      out.missingWorkers += workers
      out.missingLead += p.needLead ? 1 : 0
      out.missingDrivers += drivers
    }
    out.unpublishedTomorrow = tasks.filter((w) => w.task_date === tomorrow && (w.status_code === 'draft' || w.status_code === 'planned')).length
    out.doubleBookings = doubles(ctx, placed, ctx.today, weekEnd).length
  })

  await part('load', async () => {
    const d = await asUser(ctx.uid, 'read', async (tx) => {
      const [x] = await tx`select load_heatmap(${ctx.today}::date, ${addDays(ctx.today, 29)}::date, 'all', null) as d`
      return x.d as { days: Record<string, unknown>[] | null; meta: { denied?: boolean; capacity?: Record<string, number | null> } }
    })
    if (d.meta?.denied || !d.days) return
    const capW = Number(d.meta.capacity?.workers ?? 0)
    const ranked = d.days
      .filter((x) => Number(x.tasks ?? 0) > 0)
      .sort((a, b) => loadRatio(b, d.meta.capacity ?? {}) - loadRatio(a, d.meta.capacity ?? {}) || Number(b.peak_workers ?? 0) - Number(a.peak_workers ?? 0))
    const best = ranked[0]
    if (best) {
      out.peak = {
        day: String(best.day),
        hour: best.peak_hour != null ? Number(best.peak_hour) : null,
        workers: Number(best.peak_workers ?? 0),
        capacity: capW > 0 ? capW : null,
        gap: Number(best.gap ?? 0),
        over: loadRatio(best, d.meta.capacity ?? {}) > 1,
      }
    }
  })

  await part('missions', async () => {
    const board = await asUser(ctx.uid, 'read', async (tx) => {
      const [b] = await tx`select missions_board(${ctx.profileId}::uuid) as b`
      return b.b as { missions?: { status?: string; due_at?: string }[] } | null
    })
    if (!board) return
    out.overdueMissions = (board.missions ?? []).filter((m) => m.status === 'open' && m.due_at && Date.parse(m.due_at) < nowMs).length
  })

  await part('receivables', async () => {
    const from = `${ctx.today.slice(0, 7)}-01`
    const to = addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1)
    const dash = await asUser(ctx.uid, 'read', async (tx) => {
      const [d] = await tx`select event_payments_dashboard(${from}::date, ${to}::date) as d`
      return d.d as { unpaid?: number; open_events?: number } | null
    })
    if (!dash) return
    out.receivables = { unpaid: Number(dash.unpaid ?? 0), events: Number(dash.open_events ?? 0) }
  })

  await gatherMore(ctx, out, part)

  return out
}

// ===== שינויים: הכנה ========================================================

interface Prepared {
  op: PendingOp | null
  /** מה שהמודל צריך לדעת מעבר לתצוגה: מה לא נמצא, מה דולג */
  report: Record<string, unknown>
}

const WEB_PREPARE: Record<string, (ctx: ToolCtx, i: Input) => Promise<Prepared>> = {
  async plan_crew(ctx, i) {
    const r = fromToday(ctx, rangeOr(ctx, i, 7, 14))
    const roles = rolesArg(i)
    const excludeRaw = strings(i, 'exclude', 20)
    const only = Array.isArray(i.task_ids) && i.task_ids.length ? new Set(args.uuids(i, 'task_ids', 60)) : null
    const nowMs = ctx.now.getTime()

    const { tasks, people, excluded } = await asUser(ctx.uid, 'read', async (tx) => {
      const excluded: Person[] = []
      for (const x of excludeRaw) excluded.push(await resolvePerson(tx, x, 'exclude'))
      return { tasks: await loadTasks(tx, r.from, r.to), people: await loadPeople(tx, r.from, r.to), excluded }
    })
    const candidates = tasks.filter((w) => ours(w, nowMs) && (!only || only.has(w.id)))
    if (only && !candidates.length) {
      throw new ArgError('none of these tasks can be planned: they are outside the range, past, done, delegated to a contractor, or performed by Arco or the customer')
    }
    const plan = planCrew(candidates.map(planTaskOf), people, { exclude: excluded.map((p) => p.id), roles })
    const rows = new Map(tasks.map((w) => [w.id, w]))
    const names = Object.fromEntries(people.map((p) => [p.id, p.name]))

    const gapsByTask = new Map<string, string[]>()
    for (const g of plan.gaps) gapsByTask.set(g.taskId, [...(gapsByTask.get(g.taskId) ?? []), gapText(g.role, g.missing)])
    const gapReport = [...gapsByTask].map(([taskId, what]) => ({ task: taskTitle(ctx, rows.get(taskId)!), missing: what.join(', ') }))
    const report = {
      range: rangeText(r, ctx.today),
      tasks_needing_crew: candidates.filter((w) => {
        const p = planTaskOf(w)
        return p.needLead || p.needDrivers > 0 || p.needWorkers > p.crew
      }).length,
      not_filled: gapReport.slice(0, MAX_LIST),
      not_filled_count: gapReport.length,
      capped_more_remain: plan.capped,
      excluded: excluded.map((p) => p.name),
    }
    if (!plan.proposals.length) return { op: null, report: { ...report, nothing_to_assign: true } }

    const add: CrewItem[] = plan.proposals.map((p) => ({ task_id: p.taskId, profile_id: p.profileId, role: p.role }))
    const touched = [...new Set(add.map((x) => x.task_id))]
    const perPerson = new Map<string, number>()
    for (const x of add) perPerson.set(x.profile_id, (perPerson.get(x.profile_id) ?? 0) + 1)
    const summary = `נוספו ${add.length === 1 ? 'שיבוץ אחד' : `${add.length} שיבוצים`} ${inTasks(touched.length)} (בלי פרסום)`
    const op = crewOp(
      {
        add,
        remove: [],
        expect: Object.fromEntries(touched.map((id) => [id, rows.get(id)!.fp])),
        titles: Object.fromEntries(touched.map((id) => [id, taskTitle(ctx, rows.get(id)!)])),
        names,
        summary,
      },
      planPreview(ctx, rows, add, names, gapsByTask),
      [link(ctx, `/board?date=${r.from}`)],
    )
    return {
      op,
      report: {
        ...report,
        assignments: add.length,
        tasks: touched.length,
        hours_in_range_after: [...perPerson.keys()]
          .map((id) => ({ name: names[id], new_assignments: perPerson.get(id), hours: Math.round(plan.hours[id] * 10) / 10 }))
          .sort((a, b) => b.hours - a.hours),
      },
    }
  },

  async replace_person(ctx, i) {
    const r = fromToday(ctx, rangeOr(ctx, i, 1, 31))
    const nowMs = ctx.now.getTime()
    const { person, replacement, tasks, people } = await asUser(ctx.uid, 'read', async (tx) => {
      const person = await resolvePerson(tx, i.person, 'person')
      const replacement = i.replacement ? await resolvePerson(tx, i.replacement, 'replacement') : null
      return { person, replacement, tasks: await loadTasks(tx, r.from, r.to), people: await loadPeople(tx, r.from, r.to) }
    })
    if (replacement && replacement.id === person.id) throw new ArgError('the replacement is the same person')

    // התפקידים של האדם בכל משימה בטווח
    const mine: { w: CrewTaskRow; role: CrewRole }[] = []
    for (const w of tasks) {
      if (w.status_is_terminal || w.we <= nowMs) continue
      if (staffLead(w) === person.id) mine.push({ w, role: 'team_lead' })
      if ((w.drivers ?? []).some((x) => x.profile_id === person.id)) mine.push({ w, role: 'driver' })
      if ((w.workers ?? []).some((x) => x.profile_id === person.id)) mine.push({ w, role: 'worker' })
    }
    const report: Record<string, unknown> = { range: rangeText(r, ctx.today), person: person.name, assignments_found: mine.length }
    if (!mine.length) return { op: null, report: { ...report, nothing_to_replace: true } }

    const pool = people.map((p) => ({ ...p, busy: [...p.busy] as Interval[] }))
    const fixed = replacement ? pool.find((p) => p.id === replacement.id) : null
    const add: CrewItem[] = []
    const remove: CrewItem[] = []
    const notReplaced: { task: string; role: string; why: string }[] = []
    const preview: string[] = []
    const taken = new Map<string, Set<string>>()

    for (const { w, role } of mine) {
      const window = { start: w.ws, end: w.we }
      const onTask = taken.get(w.id) ?? new Set(planTaskOf(w).onTask)
      taken.set(w.id, onTask)
      let pick: (typeof pool)[number] | null = null
      let why = 'no free staff member with this role'
      if (replacement) {
        // מחליף קבוע יכול להחזיק שני תפקידים באותה משימה (ראש צוות שנוהג)
        const alreadyHere = onTask.has(replacement.id) && !add.some((x) => x.task_id === w.id && x.profile_id === replacement.id)
        if (!fixed || !fixed.roles.includes(role)) why = `${replacement.name} is not set up as ${role}`
        else if (alreadyHere) why = `${replacement.name} is already on this task`
        else if (!add.some((x) => x.task_id === w.id && x.profile_id === fixed.id) && fixed.busy.some((b) => b.start < window.end && window.start < b.end)) {
          why = `${replacement.name} is busy at that time`
        } else pick = fixed
      } else {
        pick = bestCandidate(pool, role, window, new Set([...onTask, person.id]))
      }
      if (!pick) {
        notReplaced.push({ task: taskTitle(ctx, w), role: roleHe(role), why })
        continue
      }
      if (!add.some((x) => x.task_id === w.id && x.profile_id === pick!.id)) {
        pick.busy.push(window)
        pick.hours += taskHours(w)
      }
      onTask.add(pick.id)
      remove.push({ task_id: w.id, profile_id: person.id, role })
      add.push({ task_id: w.id, profile_id: pick.id, role })
      preview.push(lineAssign(pick.name, role, taskTitle(ctx, w), person.name))
    }
    report.not_replaced = notReplaced
    if (!add.length) return { op: null, report: { ...report, nothing_prepared: true } }

    const touched = [...new Set(add.map((x) => x.task_id))]
    const rows = new Map(tasks.map((w) => [w.id, w]))
    const names = Object.fromEntries(pool.map((p) => [p.id, p.name]))
    names[person.id] = person.name
    if (notReplaced.length) preview.push(`  ⚠️ ל${person.name} לא נמצא מחליף ${inTasks(notReplaced.length)}, ושם הוא נשאר משובץ`)
    const op = crewOp(
      {
        add,
        remove,
        expect: Object.fromEntries(touched.map((id) => [id, rows.get(id)!.fp])),
        titles: Object.fromEntries(touched.map((id) => [id, taskTitle(ctx, rows.get(id)!)])),
        names,
        summary: `${person.name} הוחלף ${inTasks(touched.length)}`,
      },
      preview,
      [link(ctx, `/board?date=${r.from}`)],
    )
    return { op, report: { ...report, replaced: add.length } }
  },

  async copy_attendance(ctx, i) {
    const r = range(ctx, i, 'today', 31)
    const { from, to, entries } = await asUser(ctx.uid, 'read', async (tx) => {
      const from = await resolvePerson(tx, i.from_person, 'from_person')
      const to = await resolvePerson(tx, i.to_person, 'to_person')
      if (from.id === to.id) throw new ArgError('from_person and to_person are the same person')
      const entries = (await tx.unsafe(
        `select s.work_date::text as work_date, s.clock_in_at::text as clock_in, s.clock_out_at::text as clock_out,
                to_char(s.clock_in_at at time zone 'Asia/Jerusalem', 'HH24:MI') as in_local,
                to_char(s.clock_out_at at time zone 'Asia/Jerusalem', 'HH24:MI') as out_local,
                s.actual_hours::float8 as hours,
                s.clock_out_at is not null and exists (
                  select 1 from attendance_entries x
                   where x.profile_id = $1::uuid and x.deleted_at is null and x.status <> 'rejected'
                     and tstzrange(x.clock_in_at, coalesce(x.clock_out_at, 'infinity'::timestamptz))
                         && tstzrange(s.clock_in_at, s.clock_out_at)) as overlaps
           from attendance_entries s
          where s.profile_id = $2::uuid and s.deleted_at is null and s.status <> 'rejected'
            and s.work_date between $3::date and $4::date
          order by s.clock_in_at
          limit 100`,
        [to.id, from.id, r.from, r.to],
      )) as unknown as {
        work_date: string
        clock_in: string
        clock_out: string | null
        in_local: string
        out_local: string | null
        hours: number | null
        overlaps: boolean
      }[]
      return { from, to, entries }
    })

    const report: Record<string, unknown> = { range: rangeText(r, ctx.today), from: from.name, to: to.name, source_entries: entries.length }
    const copy = entries.filter((e) => e.clock_out && !e.overlaps)
    const skipped = [
      ...entries.filter((e) => !e.clock_out).map((e) => ({ day: fmtDay(e.work_date, ctx.today), why: `${from.name} is still clocked in` })),
      ...entries.filter((e) => e.clock_out && e.overlaps).map((e) => ({ day: fmtDay(e.work_date, ctx.today), why: `${to.name} already has an overlapping entry` })),
    ]
    report.skipped = skipped
    if (!copy.length) return { op: null, report: { ...report, nothing_to_copy: true } }

    const total = Math.round(copy.reduce((s, e) => s + (e.hours ?? 0), 0) * 100) / 100
    const lines = copy.map((e) => ({
      clock_in: e.clock_in,
      clock_out: e.clock_out!,
      label: `${fmtDay(e.work_date, ctx.today)} ${e.in_local}–${e.out_local}`,
    }))
    const shifts = copy.length === 1 ? 'משמרת אחת' : `${copy.length} משמרות`
    const preview = [
      `• *העתקת שעות:* מ${from.name} ל${to.name} · ${shifts} · ${total} ש׳`,
      ...copy.map((e) => `  ${fmtDay(e.work_date, ctx.today)}: ${e.in_local}–${e.out_local}${e.hours != null ? ` (${e.hours} ש׳)` : ''}`),
    ]
    if (skipped.length) preview.push(`  ⚠️ ${skipped.length === 1 ? 'יום אחד' : `${skipped.length} ימים`} לא יועתקו`)
    const op: PendingOp = {
      op: 'record_attendance',
      args: {
        profile_id: to.id,
        name: to.name,
        note: `הועתק מ${from.name} (עוזר AI)`,
        entries: lines,
        summary: `נרשמו ל${to.name} ${shifts} (${total} ש׳) כמו של ${from.name}`,
      } satisfies AttendanceCopy as unknown as Record<string, unknown>,
      preview,
      links: [link(ctx, '/attendance')],
    }
    return { op, report: { ...report, entries_to_copy: copy.length, hours: total } }
  },
}

// ===== הכניסה ===============================================================

/** כלי אחד: בדיקת היתר והקלט — ואז שאלה, או הכנת שינוי והרצת ניסיון של כל מה שהוכן. */
export async function runWebTool(ctx: ToolCtx, name: string, input: unknown, pendingSoFar: readonly PendingOp[]): Promise<ToolOutcome> {
  const def = webToolByName(name)
  if (!def || !ctx.offered.has(name)) return { content: `tool ${name} is not available to this user`, isError: true }

  try {
    const i = args.obj(input ?? {})
    if (!def.write) {
      const read = WEB_READ[name] ?? EXPLORE_READ[name] ?? WA_READ[name]
      return { content: json(await read(ctx, i)) }
    }

    if (WEB_PREPARE[name] && name !== 'copy_attendance' && pendingSoFar.some((p) => p.op === 'crew_changes')) {
      return {
        content: 'one crew plan per request: a crew change was already prepared in this turn. Tell the user what was prepared; after they approve it, they can ask for more.',
        isError: true,
      }
    }

    let op: PendingOp | null
    let report: Record<string, unknown> = {}
    if (WEB_PREPARE[name]) ({ op, report } = await WEB_PREPARE[name](ctx, i))
    else op = await WA_PREPARE[name](ctx, i)
    if (!op) return { content: json({ prepared: false, ...report }) }

    // הרצת ניסיון של כל מה שהוכן בסבב הזה ושל החדש, בזהות המשתמש — ואז ביטול
    const prepared = op
    const result = await asUser(ctx.uid, 'dryrun', async (tx) => {
      for (const p of pendingSoFar) await execAny(tx, ctx, p, true)
      return await execAny(tx, ctx, prepared, true)
    })
    if (result?.after) prepared.preview.push(result.after)
    return {
      content: json({ prepared: true, shown_to_user_for_confirmation: prepared.preview, ...report }),
      pending: [prepared],
    }
  } catch (e) {
    if (e instanceof ArgError) return { content: e.message, isError: true }
    console.error(`assistant tool ${name}:`, e)
    return { content: `the system refused: ${dbError(e)}`, isError: true }
  }
}
