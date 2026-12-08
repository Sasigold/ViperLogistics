// מתכנן השיבוץ של עוזר ה-AI (0250), טהור: מקבל משימות ואנשים כמספרים ומחזיר
// הצעה. הקריאה מהמסד והכתיבה אליו הן של `assistant-chat`; כאן רק ההכרעה, כדי
// ש-vitest יבדוק אותה בלי מסד.
//
// הכללים (בחירת הבעלים, 0250):
//   • **פנוי** — לאדם אין משימה אחרת שהחלון שלה חופף (כמו `assignment_conflicts`).
//     משימה בלי שעה תופסת את כל היום שלה.
//   • **מתאים לתפקיד** — רק מי שמוגדר לתפקיד (`staff_roles`).
//   • **חלוקה הוגנת** — מבין המתאימים והפנויים, מי שיש לו הכי מעט שעות בטווח
//     (כולל מה שכבר הוצע לו כאן). בשוויון — מי שמחזיק פחות תפקידים (כדי לשמור
//     את ראשי הצוות והנהגים לתפקידים שרק הם יכולים), ואז לפי השם.
//   • **ראשי צוות ונהגים לפי מה שזמין** — קודם ראש צוות לכל המשימות, אחר כך
//     נהגים, ובסוף עובדים. מה שלא נמצא לו אדם מדווח כחוסר ולא "נדחס".
//   • **הצוות נספר פעם אחת** — כמו `crewSize`: ראש הצוות והנהגים הם חלק מכמות
//     העובדים של המשימה.
//   • **בלי פרסום** — המתכנן רק מציע שיבוצים; הסטטוס של המשימה לא משתנה.

export type CrewRole = 'worker' | 'driver' | 'team_lead'

export const CREW_ROLES: readonly CrewRole[] = ['team_lead', 'driver', 'worker']

/** חלון זמן: [start, end) במילישניות */
export interface Interval {
  start: number
  end: number
}

export interface PlanTask {
  id: string
  /** החלון בשטח, או היום כולו כשאין למשימה שעה */
  window: Interval
  /** שעות המשימה — לחלוקה ההוגנת */
  hours: number
  /** כמות העובדים הנדרשת (כוללת ראש צוות ונהגים) */
  needWorkers: number
  /** כמה כבר על המשימה, כל אדם פעם אחת */
  crew: number
  /** נדרש ראש צוות ואין עדיין */
  needLead: boolean
  /** כמה נהגים עוד חסרים */
  needDrivers: number
  /** אנשי הצוות (profile) שכבר על המשימה, בכל תפקיד */
  onTask: readonly string[]
}

export interface PlanPerson {
  id: string
  name: string
  roles: readonly CrewRole[]
  /** החלונות של המשימות שכבר משובץ בהן */
  busy: readonly Interval[]
  /** שעות מתוכננות בטווח */
  hours: number
}

export interface PlanOptions {
  /** אנשים שלא לשבץ */
  exclude?: readonly string[]
  /** אילו תפקידים למלא (ברירת מחדל: כולם) */
  roles?: readonly CrewRole[]
  /** תקרה על מספר השיבוצים בהצעה אחת */
  maxAssignments?: number
}

export interface Proposal {
  taskId: string
  profileId: string
  role: CrewRole
}

export interface Gap {
  taskId: string
  role: CrewRole
  missing: number
}

export interface Plan {
  proposals: Proposal[]
  gaps: Gap[]
  /** השעות של כל אדם אחרי ההצעה */
  hours: Record<string, number>
  /** ההצעה נעצרה בתקרה; יש עוד מה למלא */
  capped: boolean
}

export const DEFAULT_MAX_ASSIGNMENTS = 80

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end

interface Slot {
  id: string
  name: string
  roles: readonly CrewRole[]
  busy: Interval[]
  hours: number
}

/**
 * המועמד הטוב ביותר לתפקיד בחלון: מתאים, פנוי, לא מוחרג ולא כבר על המשימה.
 * הסדר: הכי מעט שעות ← הכי מעט תפקידים ← שם ← מזהה (כדי שהתשובה תהיה קבועה).
 */
export function bestCandidate<P extends { id: string; name: string; roles: readonly CrewRole[]; busy: readonly Interval[]; hours: number }>(
  people: readonly P[],
  role: CrewRole,
  window: Interval,
  skip: ReadonlySet<string>,
): P | null {
  let best: P | null = null
  for (const p of people) {
    if (skip.has(p.id) || !p.roles.includes(role)) continue
    if (p.busy.some((b) => overlaps(b, window))) continue
    if (!best) {
      best = p
      continue
    }
    const d =
      p.hours - best.hours ||
      p.roles.length - best.roles.length ||
      p.name.localeCompare(best.name, 'he') ||
      (p.id < best.id ? -1 : p.id > best.id ? 1 : 0)
    if (d < 0) best = p
  }
  return best
}

const byStart = (a: PlanTask, b: PlanTask) => a.window.start - b.window.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function planCrew(tasks: readonly PlanTask[], people: readonly PlanPerson[], opts: PlanOptions = {}): Plan {
  const roles = new Set(opts.roles?.length ? opts.roles : CREW_ROLES)
  const excluded = new Set(opts.exclude ?? [])
  const max = opts.maxAssignments ?? DEFAULT_MAX_ASSIGNMENTS
  const pool: Slot[] = people.map((p) => ({ id: p.id, name: p.name, roles: p.roles, busy: [...p.busy], hours: p.hours }))
  const ordered = [...tasks].sort(byStart)

  // מה שכל משימה צריכה, ומה שהיא מקבלת לאורך שלושת המעברים
  const state = new Map(
    ordered.map((t) => [t.id, { crew: t.crew, taken: new Set([...t.onTask, ...excluded]) }]),
  )
  const proposals: Proposal[] = []
  const gaps: Gap[] = []
  let capped = false

  const fill = (t: PlanTask, role: CrewRole, count: number): number => {
    const s = state.get(t.id)!
    let filled = 0
    for (; filled < count; filled++) {
      if (proposals.length >= max) {
        capped = true
        break
      }
      const p = bestCandidate(pool, role, t.window, s.taken)
      if (!p) break
      proposals.push({ taskId: t.id, profileId: p.id, role })
      s.taken.add(p.id)
      s.crew++
      p.busy.push(t.window)
      p.hours += t.hours
    }
    if (filled < count && !capped) gaps.push({ taskId: t.id, role, missing: count - filled })
    return filled
  }

  // ראשי צוות קודם, אחר כך נהגים — תפקידים שמעטים יכולים — ורק אז עובדים
  if (roles.has('team_lead')) for (const t of ordered) if (t.needLead) fill(t, 'team_lead', 1)
  if (roles.has('driver')) for (const t of ordered) if (t.needDrivers > 0) fill(t, 'driver', t.needDrivers)
  if (roles.has('worker')) {
    for (const t of ordered) {
      const missing = Math.max(0, t.needWorkers - state.get(t.id)!.crew)
      if (missing > 0) fill(t, 'worker', missing)
    }
  }

  // סדר התצוגה: לפי המשימה (בזמן), ובתוכה ראש צוות ← נהג ← עובד
  const taskOrder = new Map(ordered.map((t, i) => [t.id, i]))
  const roleOrder = (r: CrewRole) => CREW_ROLES.indexOf(r)
  proposals.sort((a, b) => taskOrder.get(a.taskId)! - taskOrder.get(b.taskId)! || roleOrder(a.role) - roleOrder(b.role))
  gaps.sort((a, b) => taskOrder.get(a.taskId)! - taskOrder.get(b.taskId)! || roleOrder(a.role) - roleOrder(b.role))

  return { proposals, gaps, hours: Object.fromEntries(pool.map((p) => [p.id, p.hours])), capped }
}

// ===== התנגשויות =============================================================

export interface PlacedAssignment {
  profileId: string
  name: string
  taskId: string
  window: Interval
}

export interface DoubleBooking {
  profileId: string
  name: string
  taskIds: [string, string]
}

/** אדם שמשובץ בשתי משימות שהחלונות שלהן חופפים — כל זוג פעם אחת */
export function doubleBookings(rows: readonly PlacedAssignment[]): DoubleBooking[] {
  const byPerson = new Map<string, PlacedAssignment[]>()
  for (const r of rows) {
    const l = byPerson.get(r.profileId)
    if (l) {
      if (!l.some((x) => x.taskId === r.taskId)) l.push(r)
    } else byPerson.set(r.profileId, [r])
  }
  const out: DoubleBooking[] = []
  for (const list of byPerson.values()) {
    const sorted = [...list].sort((a, b) => a.window.start - b.window.start || (a.taskId < b.taskId ? -1 : 1))
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length && sorted[j].window.start < sorted[i].window.end; j++) {
        if (overlaps(sorted[i].window, sorted[j].window)) {
          out.push({ profileId: sorted[i].profileId, name: sorted[i].name, taskIds: [sorted[i].taskId, sorted[j].taskId] })
        }
      }
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'he'))
}
