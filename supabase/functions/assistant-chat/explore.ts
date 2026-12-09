// "כל שאלה על המערכת" (0250 §4–6): הכלים שמרחיבים את עוזר ה-AI מעבר לשיבוץ.
//
//   • query_data / describe_tables — שאילתת SELECT חופשית אחת, בשם המשתמש
//     ובקריאה בלבד, דרך `app.assistant_query` (המחסום כתוב שם). לכל מה שאין
//     לו כלי מוכן.
//   • activity_log — מי שינה מה: יומן האירוע (`event_activity_feed`) או יומן
//     השינויים של כל המערכת (`audit_log`).
//   • vehicles, contractors, task_profitability, integrations_status — כלים
//     מוכנים לנושאים שהבעלים ביקש: רכבים, קבלנים, רווחיות, ViperFlow/ארקו.
//   • gatherMore — החלקים החדשים של "מה חשוב היום" ושל הסיכום היומי: נוכחות,
//     כסף, רכבים ואינטגרציות.
//
// כמו כל כלי של העוזר: הכול רץ בשם המשתמש (`asUser`, ‏RLS והשערים של
// ה-RPC-ים), וכסף מחושב רק בפונקציות של השרת (0186, ‏0249) — לא כאן.

import type { Tx } from '../whatsapp-webhook/db.ts'
import { asUser } from '../whatsapp-webhook/db.ts'
import { likePattern, link, range, rangeText } from '../whatsapp-webhook/tools.ts'
import type { ToolCtx } from '../whatsapp-webhook/tools.ts'
import { ArgError, args, eventLabel } from '../_shared/assistant.ts'
import type { BriefInput } from '../_shared/assistantWeb.ts'
import { addDays } from '../_shared/whatsapp.ts'

type Input = Record<string, unknown>

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** כמה תווים של תוצאה נשלחים למודל (ה-json של הכלים חותך ב-12,000) */
const ROWS_CHARS = 10_000

const cut = (v: unknown, n: number): string | null => {
  if (v === null || v === undefined) return null
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/** התוצאה של query_data, שנזרקת כדי לגלגל את הטרנזקציה אחורה */
class QueryDone {
  constructor(readonly out: { rows: Record<string, unknown>[]; truncated: boolean }) {}
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))

/** טווח שמסתיים היום: period / date_from–date_to, ובלעדיהם `days` הימים האחרונים */
function pastRange(ctx: ToolCtx, i: Input, days: number, maxDays: number) {
  if (i.period || i.date_from || i.date_to) return range(ctx, i, 'today', maxDays)
  return { from: addDays(ctx.today, -(days - 1)), to: ctx.today }
}

/** כל פרופיל (צוות, משתמש לקוח, קבלן) לפי שם או profile_id */
async function resolveProfile(tx: Tx, raw: unknown, what: string): Promise<{ id: string; name: string; user_id: string | null }> {
  if (typeof raw !== 'string' || !raw.trim()) throw new ArgError(`${what} is required`)
  const q = raw.trim().slice(0, 80)
  const rows = (UUID_RE.test(q)
    ? await tx`select id, full_name, user_id from profiles where id = ${q.toLowerCase()}::uuid`
    : await tx`
        select id, full_name, user_id from profiles
         where deleted_at is null and full_name ilike ${likePattern(q)}
         order by is_active desc, full_name
         limit 8`) as unknown as { id: string; full_name: string; user_id: string | null }[]
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
  const exact = rows.filter((r) => norm(r.full_name) === norm(q))
  const pick = exact.length === 1 ? exact[0] : rows.length === 1 ? rows[0] : null
  if (pick) return { id: pick.id, name: pick.full_name, user_id: pick.user_id }
  if (!rows.length) throw new ArgError(`${what}: nobody matches "${q}"`)
  throw new ArgError(`${what}: "${q}" matches several people: ${rows.map((r) => `${r.full_name} (${r.id})`).join(', ')} — ask which one, then pass the profile_id`)
}

/** שורות שנכנסות בגבול התווים; מה שנחתך מסומן */
function fitRows<T>(rows: T[]): { rows: T[]; cut: boolean } {
  let out = rows
  while (out.length > 1 && JSON.stringify(out).length > ROWS_CHARS) out = out.slice(0, Math.max(1, Math.floor(out.length * 0.7)))
  return { rows: out, cut: out.length < rows.length }
}

// ===== שמות הטבלאות בעברית (ליומן השינויים) ==================================

const TABLE_HE: Record<string, string> = {
  tasks: 'משימה',
  task_assignments: 'שיבוץ',
  events: 'אירוע',
  attendance_entries: 'נוכחות',
  attendance_entry_bonus: 'בונוס משמרת',
  profiles: 'משתמש',
  staff_roles: 'תפקיד צוות',
  profile_roles: 'תפקיד הרשאות',
  customers: 'לקוח',
  contractors: 'קבלן',
  contractor_workers: 'עובד קבלן',
  customer_workers: 'עובד לקוח',
  task_contractor_terms: 'תנאי קבלן',
  task_contractor_workers: 'עובד קבלן במשימה',
  task_pricing: 'מחיר משימה',
  vehicles: 'רכב',
  vehicle_documents: 'מסמך רכב',
  vehicle_driver_assignments: 'נהג קבוע',
  driver_licenses: 'רישיון נהיגה',
  warehouse_tasks: 'משימת מחסן',
  invoices: 'חשבונית',
  payslips: 'תלוש',
  worker_pay_settings: 'הגדרות שכר',
  app_settings: 'הגדרות',
  role_permissions: 'הרשאות תפקיד',
  user_permission_grants: 'הרשאה אישית',
  page_visibility: 'הסתרת דפים',
}

const NOISE_COLS = new Set(['updated_at', 'created_at', 'search_tsv'])

// ===== הכלים ================================================================

export const EXPLORE_READ: Record<string, (ctx: ToolCtx, i: Input) => Promise<unknown>> = {
  async query_data(ctx, i) {
    const sql = args.text(i, 'sql', { max: 8000, required: true })!
    const limit = args.num(i, 'limit', { min: 1, max: 200, int: true }) ?? 100
    try {
      // הטרנזקציה תמיד מתגלגלת אחורה: גם הגדרה ששאילתה שינתה ב-set_config
      // (‏search_path, ‏statement_timeout) לא נשארת על החיבור המשותף
      let out: { rows: Record<string, unknown>[]; truncated: boolean } | undefined
      try {
        await asUser(ctx.uid, 'read', async (tx) => {
          await tx`select set_config('statement_timeout', '8s', true)`
          const [r] = await tx`select app.assistant_query(${sql}, ${limit}::int) as r`
          throw new QueryDone(r.r as { rows: Record<string, unknown>[]; truncated: boolean })
        })
      } catch (e) {
        if (!(e instanceof QueryDone)) throw e
        out = e.out
      }
      if (!out) throw new Error('no result')
      const fit = fitRows(out.rows)
      return {
        row_count: fit.rows.length,
        rows: fit.rows,
        more_rows_exist: out.truncated || fit.cut,
        ...(fit.cut ? { note: 'rows cut to fit — aggregate or select fewer columns' } : {}),
      }
    } catch (e) {
      // המודל צריך את המילים של המסד כדי לתקן את השאילתה
      const pe = e as { message?: string; hint?: string; code?: string; position?: string }
      return {
        error: pe.message ?? String(e),
        code: pe.code,
        hint: pe.hint || undefined,
        advice: pe.code === '57014'
          ? 'the query took too long — narrow the dates, aggregate, or join fewer tables'
          : 'fix the SQL and try again (one SELECT, no semicolons); call describe_tables for column names',
      }
    }
  },

  async describe_tables(ctx, i) {
    const raw = Array.isArray(i.tables) ? i.tables : []
    if (raw.length > 10) throw new ArgError('tables: at most 10')
    const names = raw.filter((x): x is string => typeof x === 'string').map((x) => x.trim().toLowerCase()).filter(Boolean)
    return await asUser(ctx.uid, 'read', async (tx) => {
      if (!names.length) {
        const rows = await tx`
          select case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end as t
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname in ('public', 'app') and c.relkind in ('r', 'v', 'm', 'p')
             and has_any_column_privilege(c.oid, 'select')
           order by 1`
        return { tables: rows.map((r) => String(r.t)) }
      }
      const rows = await tx`
        select n.nspname as schema, c.relname as name,
               case c.relkind when 'v' then 'view' when 'm' then 'view' else 'table' end as kind,
               left(coalesce(obj_description(c.oid, 'pg_class'), ''), 300) as comment,
               (select string_agg(
                         a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
                         || coalesce(' {' || (select string_agg(e.enumlabel, '|' order by e.enumsortorder)
                                                from pg_enum e where e.enumtypid = a.atttypid) || '}', ''),
                         ', ' order by a.attnum)
                  from pg_attribute a
                 where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and has_column_privilege(c.oid, a.attnum, 'select')) as columns
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname in ('public', 'app') and c.relkind in ('r', 'v', 'm', 'p')
           and has_any_column_privilege(c.oid, 'select')
           and (c.relname = any(array(select jsonb_array_elements_text(${tx.json(names)})))
                or n.nspname || '.' || c.relname = any(array(select jsonb_array_elements_text(${tx.json(names)}))))
         order by n.nspname, c.relname`
      const found = new Set(rows.flatMap((r) => [String(r.name), `${r.schema}.${r.name}`]))
      return {
        tables: rows.map((r) => ({
          table: r.schema === 'public' ? r.name : `${r.schema}.${r.name}`,
          kind: r.kind,
          comment: r.comment || undefined,
          columns: r.columns,
        })),
        not_found: names.filter((n) => !found.has(n)),
      }
    })
  },

  async activity_log(ctx, i) {
    const eventId = args.uuid(i, 'event_id', false)
    const limit = args.num(i, 'limit', { min: 1, max: 60, int: true }) ?? 40

    if (eventId) {
      return await asUser(ctx.uid, 'read', async (tx) => {
        const [e] = await tx`
          select e.id, e.end_client_name, e.event_number, e.event_date::text as event_date, c.name as customer_name
            from events e left join customers c on c.id = e.customer_id where e.id = ${eventId}::uuid`
        if (!e) throw new ArgError('event_id: no such event (or not visible to this user)')
        const rows = await tx`
          select to_char(a.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') as at,
                 a.kind::text as kind, a.actor_name as who, a.field_label as field,
                 a.old_value, a.new_value, a.note
            from event_activity_feed a
           where a.event_id = ${eventId}::uuid
           order by a.created_at desc
           limit ${limit}::int`
        return {
          event: eventLabel(e as never, ctx.today),
          entries: rows.map((r) => ({
            at: r.at,
            who: r.who ?? 'המערכת',
            kind: r.kind,
            field: r.field ?? undefined,
            from: cut(r.old_value, 80) ?? undefined,
            to: cut(r.new_value, 80) ?? undefined,
            note: cut(r.note, 200) ?? undefined,
          })),
          link: link(ctx, `/events/${eventId}`),
        }
      })
    }

    const r = pastRange(ctx, i, 7, 62)
    const table = args.text(i, 'table', { max: 60 })
    return await asUser(ctx.uid, 'read', async (tx) => {
      const actor = i.person ? await resolveProfile(tx, i.person, 'person') : null
      if (actor && !actor.user_id) return { range: rangeText(r, ctx.today), person: actor.name, entries: [], note: 'this person has no login, so no changes are recorded under their name' }
      const rows = await tx`
        select to_char(a.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') as at,
               coalesce(p.full_name, case when a.actor_user_id is null then 'המערכת' else 'משתמש לא מזוהה' end) as who,
               a.action::text as action, a.table_name as tbl, a.row_id,
               case a.table_name
                 when 'tasks' then (
                   select coalesce(nullif(t.title, ''), tt.name, 'משימה') || ' · ' || to_char(t.task_date, 'DD/MM')
                          || coalesce(' · ' || nullif(e.end_client_name, ''), '')
                     from tasks t left join task_types tt on tt.id = t.task_type_id left join events e on e.id = t.event_id
                    where t.id = a.row_id)
                 when 'events' then (
                   select concat_ws(' · ', nullif(e.end_client_name, ''), '#' || e.event_number, to_char(e.event_date, 'DD/MM'))
                     from events e where e.id = a.row_id)
                 when 'task_assignments' then (
                   select coalesce(pp.full_name, '?') || ' (' || coalesce(x.d ->> 'role', '') || ') · '
                          || coalesce(nullif(t.title, ''), tt.name, 'משימה') || ' ' || to_char(t.task_date, 'DD/MM')
                     from (select coalesce(a.new_data, a.old_data) as d) x
                     left join profiles pp on pp.id = (x.d ->> 'profile_id')::uuid
                     left join tasks t on t.id = (x.d ->> 'task_id')::uuid
                     left join task_types tt on tt.id = t.task_type_id)
                 when 'attendance_entries' then (
                   select coalesce(pp.full_name, '?') || ' · ' || coalesce(x.d ->> 'work_date', '')
                     from (select coalesce(a.new_data, a.old_data) as d) x
                     left join profiles pp on pp.id = (x.d ->> 'profile_id')::uuid)
                 when 'profiles' then coalesce(a.new_data, a.old_data) ->> 'full_name'
                 when 'customers' then coalesce(a.new_data, a.old_data) ->> 'name'
                 when 'contractors' then coalesce(a.new_data, a.old_data) ->> 'name'
                 when 'vehicles' then coalesce(a.new_data, a.old_data) ->> 'plate_number'
               end as label,
               (select jsonb_object_agg(k, jsonb_build_array(a.old_data -> k, a.new_data -> k))
                  from unnest(coalesce(a.changed_cols, '{}')) k
                 where k not in ('updated_at', 'created_at', 'search_tsv')) as changes
          from audit_log a
          left join profiles p on p.user_id = a.actor_user_id
         where a.created_at >= (${r.from}::date)::timestamp at time zone 'Asia/Jerusalem'
           and a.created_at <  (${r.to}::date + 1)::timestamp at time zone 'Asia/Jerusalem'
           and (${actor?.user_id ?? null}::uuid is null or a.actor_user_id = ${actor?.user_id ?? null}::uuid)
           and (${table}::text is null or a.table_name = ${table}::text)
         order by a.created_at desc
         limit ${limit}::int`
      const [sum] = await tx`
        select count(*)::int as total,
               (select coalesce(jsonb_object_agg(tbl, n), '{}') from (
                  select a.table_name as tbl, count(*) as n from audit_log a
                   where a.created_at >= (${r.from}::date)::timestamp at time zone 'Asia/Jerusalem'
                     and a.created_at <  (${r.to}::date + 1)::timestamp at time zone 'Asia/Jerusalem'
                     and (${actor?.user_id ?? null}::uuid is null or a.actor_user_id = ${actor?.user_id ?? null}::uuid)
                     and (${table}::text is null or a.table_name = ${table}::text)
                   group by 1 order by 2 desc limit 12) x) as by_table
          from audit_log a
         where a.created_at >= (${r.from}::date)::timestamp at time zone 'Asia/Jerusalem'
           and a.created_at <  (${r.to}::date + 1)::timestamp at time zone 'Asia/Jerusalem'
           and (${actor?.user_id ?? null}::uuid is null or a.actor_user_id = ${actor?.user_id ?? null}::uuid)
           and (${table}::text is null or a.table_name = ${table}::text)`
      const entries = rows.map((x) => {
        const ch = (x.changes ?? {}) as Record<string, [unknown, unknown]>
        const cols = Object.keys(ch).filter((k) => !NOISE_COLS.has(k))
        return {
          at: x.at,
          who: x.who,
          action: x.action === 'INSERT' ? 'נוסף' : x.action === 'DELETE' ? 'נמחק' : 'עודכן',
          what: TABLE_HE[String(x.tbl)] ?? x.tbl,
          item: x.label ?? undefined,
          changed: x.action === 'UPDATE'
            ? cols.slice(0, 5).map((k) => `${k}: ${cut(ch[k][0], 40) ?? '—'} → ${cut(ch[k][1], 40) ?? '—'}`)
            : undefined,
        }
      })
      const fit = fitRows(entries)
      return {
        range: rangeText(r, ctx.today),
        person: actor?.name,
        total_changes: sum.total,
        by_table: Object.fromEntries(Object.entries(sum.by_table as Record<string, number>).map(([k, n]) => [TABLE_HE[k] ?? k, n])),
        entries: fit.rows,
        more: sum.total > fit.rows.length,
        note: 'soft deletes appear as an update of deleted_at; the event page has its own log (pass event_id)',
      }
    })
  },

  async vehicles(ctx, i) {
    const q = args.text(i, 'vehicle', { max: 60 })
    const days = args.num(i, 'days', { min: 1, max: 365, int: true }) ?? 30
    return await asUser(ctx.uid, 'read', async (tx) => {
      const rows = await tx`
        select v.id, v.name, v.plate_number, v.vehicle_code, v.status, v.category,
               coalesce(dp.full_name, cw.full_name, v.current_driver_name) as driver,
               v.odometer_km, v.leasing_end_date::text as leasing_end,
               (select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind_name, 'expires', d.expires_at::text,
                                                             'days_left', d.expires_at - current_date)
                                          order by d.expires_at), '[]'::jsonb)
                  from (select distinct on (s.kind_id) s.kind_id, s.kind_name, s.expires_at
                          from vehicle_document_status s
                         where s.vehicle_id = v.id and s.deleted_at is null and s.expires_at is not null
                         order by s.kind_id, s.expires_at desc) d
                 where d.expires_at <= current_date + ${days}::int) as documents_due,
               (select l.expires_at::text from driver_licenses l
                 where l.profile_id = v.current_driver_id and l.deleted_at is null
                 order by l.expires_at desc nulls last limit 1) as driver_license_expires,
               (select count(*)::int from fleet_departure_checks f
                 where f.vehicle_id = v.id and f.status in ('alerted', 'never_moved')
                   and f.shift_start > now() - interval '14 days') as late_departures_14d,
               v.fleet_device_id is not null as has_tracker
          from vehicles v
          left join profiles dp on dp.id = v.current_driver_id
          left join contractor_workers cw on cw.id = v.current_contractor_worker_id
         where v.deleted_at is null
           and (${q}::text is null
                or v.plate_number ilike ${q ? likePattern(q) : null} or v.name ilike ${q ? likePattern(q) : null}
                or v.vehicle_code ilike ${q ? likePattern(q) : null})
         order by (v.status = 'active') desc, v.name nulls last, v.plate_number
         limit 60`
      return {
        documents_window_days: days,
        vehicles: rows.map((v) => ({
          name: [v.name, v.plate_number, v.vehicle_code ? `קוד ${v.vehicle_code}` : null].filter(Boolean).join(' · '),
          status: v.status,
          driver: v.driver ?? undefined,
          odometer_km: v.odometer_km ?? undefined,
          leasing_end: v.leasing_end ?? undefined,
          documents_due: (v.documents_due as unknown[]).length ? v.documents_due : undefined,
          driver_license_expires: v.driver_license_expires ?? undefined,
          late_departures_14d: v.late_departures_14d || undefined,
          has_tracker: v.has_tracker,
          link: link(ctx, `/vehicles/${v.id}`),
        })),
        note: 'documents_due: the latest document of each kind that expires within the window (negative days_left = already expired)',
      }
    })
  },

  async contractors(ctx, i) {
    const r = range(ctx, i, 'this_month', 92)
    const q = args.text(i, 'contractor', { max: 60 })
    return await asUser(ctx.uid, 'read', async (tx) => {
      const rows = await tx`
        select c.id, c.name, c.phone,
               count(distinct t.id)::int as tasks,
               coalesce(sum(tct.price), 0) as price,
               coalesce(sum(tct.paid_amount) filter (where tct.paid_at is not null), 0) as paid,
               count(distinct t.id) filter (where tct.paid_at is null)::int as unpaid_tasks,
               coalesce(sum(tct.contractor_worker_count), 0)::int as workers,
               (select count(*)::int from task_contractor_workers w join app.live_tasks t2 on t2.id = w.task_id
                 where w.no_show and t2.contractor_id = c.id and t2.task_date between ${r.from}::date and ${r.to}::date) as no_shows
          from contractors c
          join task_contractor_terms tct on tct.contractor_id = c.id
          join app.live_tasks t on t.id = tct.task_id
         where c.deleted_at is null
           and t.task_date between ${r.from}::date and ${r.to}::date
           and (${q}::text is null or c.name ilike ${q ? likePattern(q) : null})
         group by c.id
         order by price desc
         limit 30`
      return {
        range: rangeText(r, ctx.today),
        by: 'task date; cancelled events and deleted tasks excluded',
        contractors: rows.map((c) => ({
          name: c.name,
          tasks: c.tasks,
          price: num(c.price),
          paid: num(c.paid),
          open: Math.round((num(c.price) - num(c.paid)) * 100) / 100,
          unpaid_tasks: c.unpaid_tasks,
          workers: c.workers,
          no_shows: c.no_shows || undefined,
          link: link(ctx, `/contractors/${c.id}`),
        })),
        note: 'price = the contractor price of each task (base + add-ons + penalties, as the contractor page shows it); a penalty larger than the price is a debt, so a negative price is correct',
      }
    })
  },

  async task_profitability(ctx, i) {
    const r = range(ctx, i, 'this_month', 92)
    const customer = args.uuid(i, 'customer_id', false)
    const by = args.oneOf(i, 'group_by', ['customer', 'task_type', 'day'] as const, 'customer')
    return await asUser(ctx.uid, 'read', async (tx) => {
      const [x] = await tx`select app.task_pnl_rows(${r.from}::date, ${r.to}::date, null, ${customer}::uuid, 500) as d`
      const d = x.d as { rows: Record<string, unknown>[]; summary: Record<string, unknown>; counters: Record<string, unknown> }
      const groups = new Map<string, { revenue: number; cost: number; gross: number; tasks: number }>()
      for (const row of d.rows) {
        const key = by === 'customer' ? String(row.customer_name ?? 'ללא לקוח') : by === 'task_type' ? String(row.task_type_name ?? 'אחר') : String(row.task_date)
        const g = groups.get(key) ?? { revenue: 0, cost: 0, gross: 0, tasks: 0 }
        g.revenue += num(row.revenue)
        g.cost += num(row.cost_total)
        g.gross += num(row.gross)
        g.tasks += 1
        groups.set(key, g)
      }
      const round = (n: number) => Math.round(n)
      const grouped = [...groups.entries()]
        .map(([k, g]) => ({ [by]: k, tasks: g.tasks, revenue: round(g.revenue), cost: round(g.cost), gross: round(g.gross), pct: g.revenue > 0 ? Math.round((g.gross / g.revenue) * 1000) / 10 : null }))
        .sort((a, b) => (by === 'day' ? String(a.day).localeCompare(String(b.day)) : b.revenue - a.revenue))
        .slice(0, 31)
      const worst = d.rows.slice(0, 6).map((t) => ({
        task: [t.title, t.end_client_name, t.task_date].filter(Boolean).join(' · '),
        customer: t.customer_name ?? undefined,
        revenue: num(t.revenue),
        cost: num(t.cost_total),
        gross: num(t.gross),
        hours_planned: num(t.planned_worker_hours),
        hours_actual: num(t.actual_hours),
      }))
      return {
        label: 'רווח והפסד למשימה',
        range: rangeText(r, ctx.today),
        summary: d.summary,
        counters: d.counters,
        [`by_${by}`]: grouped,
        grouped_tasks: d.rows.length,
        partial_grouping: num(d.counters.tasks) > d.rows.length,
        lowest_gross_tasks: worst,
        note: 'task prices against payroll (with employer cost) and contractor cost. Event income (furniture, haulage) is not in this report — for the company totals use finance_summary',
        link: link(ctx, `/reports/task-pnl`),
      }
    })
  },

  async integrations_status(ctx) {
    return await asUser(ctx.uid, 'read', async (tx) => {
      const [vf] = await tx`
        select (select max(received_at) from viperflow_deliveries)::text as last_delivery,
               (select max(last_synced_at) from viperflow_links)::text as last_sync,
               (select coalesce(jsonb_object_agg(status, n), '{}') from (
                  select status, count(*) as n from viperflow_deliveries
                   where received_at > now() - interval '7 days' group by 1) s) as week,
               (select coalesce(jsonb_agg(x), '[]') from (
                  select to_char(received_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') as at,
                         event_type, left(reason, 160) as reason, event_id
                    from viperflow_deliveries
                   where status = 'failed' and received_at > now() - interval '7 days'
                   order by received_at desc limit 5) x) as failed,
               (select count(*)::int from viperflow_links l join app.live_events e on e.id = l.event_id
                 where l.sync_locked_at is not null and e.event_date >= current_date) as locked_upcoming`
      const [ar] = await tx`
        select (select max(received_at) from arco_deliveries)::text as last_inbound,
               (select coalesce(jsonb_object_agg(status, n), '{}') from (
                  select status, count(*) as n from arco_deliveries
                   where received_at > now() - interval '7 days' group by 1) s) as inbound_week,
               (select coalesce(jsonb_object_agg(status, n), '{}') from (
                  select status, count(*) as n from arco_outbound
                   where created_at > now() - interval '7 days' group by 1) s) as outbound_week,
               (select count(*)::int from arco_outbound
                 where status in ('queued', 'sending') and created_at < now() - interval '1 hour') as stuck,
               (select coalesce(jsonb_agg(x), '[]') from (
                  select to_char(created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI') as at,
                         'outbound' as dir, left(last_error, 160) as reason, attempts
                    from arco_outbound where status = 'failed' and created_at > now() - interval '7 days'
                  union all
                  select to_char(received_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI'),
                         'inbound', left(reason, 160), null
                    from arco_deliveries where status = 'failed' and received_at > now() - interval '7 days'
                  order by 1 desc limit 6) x) as failed`
      return {
        viperflow: {
          last_delivery_received: vf.last_delivery,
          last_order_sync: vf.last_sync,
          deliveries_last_7_days: vf.week,
          failed_last_7_days: vf.failed,
          upcoming_events_with_sync_locked: vf.locked_upcoming,
        },
        arco: {
          last_inbound: ar.last_inbound,
          inbound_last_7_days: ar.inbound_week,
          outbound_last_7_days: ar.outbound_week,
          outbound_stuck_over_an_hour: ar.stuck,
          failed_last_7_days: ar.failed,
        },
        link: link(ctx, '/integrations'),
      }
    })
  },
}

// ===== "מה חשוב היום": החלקים החדשים ========================================

/** נוכחות, כסף, רכבים ואינטגרציות — כל חלק לבד: חלק שנכשל לא מפיל את השאר */
export async function gatherMore(ctx: ToolCtx, out: BriefInput, part: (name: string, fn: () => Promise<void>) => Promise<void>) {
  const yesterday = addDays(ctx.today, -1)

  await part('attendance', async () => {
    const [a] = await asUser(ctx.uid, 'read', (tx) => tx`
      select
        (select count(distinct a.profile_id)::int
           from task_assignments a
           join app.live_tasks t on t.id = a.task_id
           left join statuses s on s.id = t.status_id
          where t.task_date = ${yesterday}::date and coalesce(s.code, '') <> 'draft'
            and not exists (select 1 from attendance_entries x
                             where x.profile_id = a.profile_id and x.work_date = t.task_date and x.deleted_at is null)) as no_clock,
        (select count(*)::int from attendance_entries
          where deleted_at is null and clock_in_at is not null and clock_out_at is null
            and clock_in_at < now() - interval '14 hours') as open_shifts,
        (select count(*)::int from (
           select profile_id from attendance_entries
            where deleted_at is null and work_date = ${ctx.today}::date and source = 'clock'
            group by profile_id
           having min(clock_in_at) > min(shift_start) + interval '5 minutes') l) as late,
        (select count(*)::int from attendance_entries
          where deleted_at is null and status = 'pending' and work_date >= ${addDays(ctx.today, -60)}::date) as pending`)
    out.attendance = { noClockYesterday: a.no_clock, openShifts: a.open_shifts, lateToday: a.late, pendingReview: a.pending }
  })

  await part('money', async () => {
    const [m] = await asUser(ctx.uid, 'read', (tx) => tx`
      select
        (select count(*)::int from event_payments_list(${addDays(ctx.today, -180)}::date, ${yesterday}::date) l
          where l.balance > 0 and not l.cancelled) as overdue_events,
        (select coalesce(sum(l.balance), 0) from event_payments_list(${addDays(ctx.today, -180)}::date, ${yesterday}::date) l
          where l.balance > 0 and not l.cancelled) as overdue_balance,
        (select count(*)::int from event_payments_list(${addDays(ctx.today, -180)}::date, ${addDays(ctx.today, 180)}::date) l
          where l.final_stale) as stale`)
    out.overdue = { events: m.overdue_events, balance: num(m.overdue_balance) }
    out.staleFinal = m.stale
  })

  await part('trend', async () => {
    const day = Number(ctx.today.slice(8, 10))
    if (day < 5) return
    const from = `${ctx.today.slice(0, 7)}-01`
    const prevFrom = `${addDays(from, -1).slice(0, 7)}-01`
    const prevLast = addDays(from, -1)
    const prevTo = Number(prevLast.slice(8, 10)) < day ? prevLast : `${prevFrom.slice(0, 8)}${String(day).padStart(2, '0')}`
    const [t] = await asUser(ctx.uid, 'read', (tx) => tx`
      select dashboard_stats(${from}::date, ${ctx.today}::date) -> 'revenue' ->> 'total' as now,
             dashboard_stats(${prevFrom}::date, ${prevTo}::date) -> 'revenue' ->> 'total' as prev`)
    if (t.now == null || t.prev == null) return
    out.trend = { revenue: num(t.now), prev: num(t.prev), days: day }
  })

  await part('fleet', async () => {
    const [f] = await asUser(ctx.uid, 'read', (tx) => tx`
      with docs as (
        select distinct on (s.vehicle_id, s.kind_id) s.vehicle_id, s.kind_id, s.expires_at, s.alert_days
          from vehicle_document_status s
          join vehicles v on v.id = s.vehicle_id and v.deleted_at is null and v.status in ('active', 'in_garage')
         where s.deleted_at is null and s.expires_at is not null
         order by s.vehicle_id, s.kind_id, s.expires_at desc)
      select (select count(*)::int from docs where expires_at < current_date) as expired,
             (select count(*)::int from docs
               where expires_at >= current_date and expires_at <= current_date + greatest(coalesce(alert_days, 30), 30)) as soon,
             (select count(*)::int from (
                select distinct on (l.profile_id) l.expires_at
                  from driver_licenses l join profiles p on p.id = l.profile_id and p.is_active and p.deleted_at is null
                 where l.deleted_at is null and l.expires_at is not null
                 order by l.profile_id, l.expires_at desc) x
               where x.expires_at <= current_date + 30) as licenses,
             (select count(*)::int from fleet_departure_checks
               where status in ('alerted', 'never_moved') and coalesce(alerted_at, checked_at) > now() - interval '24 hours') as not_started`)
    out.fleet = { docsExpired: f.expired, docsSoon: f.soon, licenses: f.licenses, notStarted: f.not_started }
  })

  await part('integrations', async () => {
    const [g] = await asUser(ctx.uid, 'read', (tx) => tx`
      select (select count(*)::int from viperflow_deliveries
               where status = 'failed' and received_at > now() - interval '48 hours') as vf_failed,
             (select count(*)::int from arco_deliveries
               where status = 'failed' and received_at > now() - interval '48 hours')
             + (select count(*)::int from arco_outbound
               where status = 'failed' and created_at > now() - interval '48 hours') as arco_failed,
             (select count(*)::int from arco_outbound
               where status in ('queued', 'sending') and created_at < now() - interval '1 hour') as arco_stuck`)
    out.integrations = { viperflowFailed: g.vf_failed, arcoFailed: g.arco_failed, arcoStuck: g.arco_stuck }
  })
}
