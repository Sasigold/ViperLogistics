import { describe, expect, it } from 'vitest'
import { bestCandidate, doubleBookings, planCrew } from './crewPlanner'
import type { PlanPerson, PlanTask } from './crewPlanner'

const H = 3_600_000
const at = (h: number) => h * H
const win = (from: number, to: number) => ({ start: at(from), end: at(to) })

const task = (id: string, from: number, to: number, o: Partial<PlanTask> = {}): PlanTask => ({
  id,
  window: win(from, to),
  hours: to - from,
  needWorkers: 0,
  crew: 0,
  needLead: false,
  needDrivers: 0,
  onTask: [],
  ...o,
})

const person = (id: string, roles: PlanPerson['roles'], o: Partial<PlanPerson> = {}): PlanPerson => ({
  id,
  name: id,
  roles,
  busy: [],
  hours: 0,
  ...o,
})

describe('bestCandidate', () => {
  it('picks the least-loaded person who has the role and is free', () => {
    const people = [
      person('a', ['worker'], { hours: 10 }),
      person('b', ['worker'], { hours: 4 }),
      person('c', ['driver'], { hours: 0 }),
      person('d', ['worker'], { hours: 0, busy: [win(8, 12)] }),
    ]
    expect(bestCandidate(people, 'worker', win(9, 11), new Set())?.id).toBe('b')
  })

  it('on equal hours keeps the versatile person for the scarce roles', () => {
    const people = [person('lead', ['worker', 'team_lead']), person('plain', ['worker'])]
    expect(bestCandidate(people, 'worker', win(9, 11), new Set())?.id).toBe('plain')
  })

  it('a task that ends when the other starts is not a clash', () => {
    const people = [person('a', ['worker'], { busy: [win(6, 9)] })]
    expect(bestCandidate(people, 'worker', win(9, 11), new Set())?.id).toBe('a')
  })

  it('skips the people it is told to skip', () => {
    expect(bestCandidate([person('a', ['worker'])], 'worker', win(9, 11), new Set(['a']))).toBeNull()
  })
})

describe('planCrew', () => {
  it('fills the missing workers, least hours first, and spreads the load', () => {
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 2 }), task('t2', 14, 18, { needWorkers: 2 })],
      [person('a', ['worker']), person('b', ['worker']), person('c', ['worker'])],
    )
    expect(plan.proposals).toEqual([
      { taskId: 't1', profileId: 'a', role: 'worker' },
      { taskId: 't1', profileId: 'b', role: 'worker' },
      { taskId: 't2', profileId: 'c', role: 'worker' },
      { taskId: 't2', profileId: 'a', role: 'worker' },
    ])
    expect(plan.hours).toEqual({ a: 8, b: 4, c: 4 })
    expect(plan.gaps).toEqual([])
  })

  it('never puts one person on two overlapping tasks', () => {
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 1 }), task('t2', 10, 14, { needWorkers: 1 })],
      [person('a', ['worker'])],
    )
    expect(plan.proposals).toEqual([{ taskId: 't1', profileId: 'a', role: 'worker' }])
    expect(plan.gaps).toEqual([{ taskId: 't2', role: 'worker', missing: 1 }])
  })

  it('respects existing assignments elsewhere', () => {
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 1 })],
      [person('a', ['worker'], { busy: [win(11, 13)] }), person('b', ['worker'], { hours: 30 })],
    )
    expect(plan.proposals.map((p) => p.profileId)).toEqual(['b'])
  })

  it('the team lead and the drivers count toward the crew, like crewSize', () => {
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 4, needLead: true, needDrivers: 1 })],
      [person('lead', ['team_lead', 'worker']), person('drv', ['driver', 'worker']), person('w1', ['worker']), person('w2', ['worker']), person('w3', ['worker'])],
    )
    expect(plan.proposals).toEqual([
      { taskId: 't1', profileId: 'lead', role: 'team_lead' },
      { taskId: 't1', profileId: 'drv', role: 'driver' },
      { taskId: 't1', profileId: 'w1', role: 'worker' },
      { taskId: 't1', profileId: 'w2', role: 'worker' },
    ])
  })

  it('the leads are placed before the workers, so a lead is not used up as a worker', () => {
    // t1 (מוקדם) צריך עובד; t2 (חופף) צריך ראש צוות. היחיד שיכול להוביל הולך ל-t2.
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 1 }), task('t2', 9, 13, { needWorkers: 1, needLead: true })],
      [person('lead', ['team_lead', 'worker']), person('w', ['worker'], { hours: 5 })],
    )
    expect(plan.proposals).toEqual([
      { taskId: 't1', profileId: 'w', role: 'worker' },
      { taskId: 't2', profileId: 'lead', role: 'team_lead' },
    ])
    expect(plan.gaps).toEqual([])
  })

  it('reports what it could not fill instead of forcing it', () => {
    const plan = planCrew([task('t1', 8, 12, { needWorkers: 3, needLead: true, needDrivers: 1 })], [person('w', ['worker'])])
    expect(plan.proposals).toEqual([{ taskId: 't1', profileId: 'w', role: 'worker' }])
    expect(plan.gaps).toEqual([
      { taskId: 't1', role: 'team_lead', missing: 1 },
      { taskId: 't1', role: 'driver', missing: 1 },
      { taskId: 't1', role: 'worker', missing: 2 },
    ])
  })

  it('counts the people already on the task and does not add them twice', () => {
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 2, crew: 1, onTask: ['a'] })],
      [person('a', ['worker']), person('b', ['worker'])],
    )
    expect(plan.proposals).toEqual([{ taskId: 't1', profileId: 'b', role: 'worker' }])
  })

  it('leaves out the excluded people and the roles not asked for', () => {
    const plan = planCrew(
      [task('t1', 8, 12, { needWorkers: 2, needLead: true })],
      [person('a', ['worker', 'team_lead']), person('b', ['worker']), person('c', ['worker'])],
      { exclude: ['b'], roles: ['worker'] },
    )
    expect(plan.proposals).toEqual([
      { taskId: 't1', profileId: 'c', role: 'worker' },
      { taskId: 't1', profileId: 'a', role: 'worker' },
    ])
  })

  it('stops at the cap and says so', () => {
    const plan = planCrew([task('t1', 8, 12, { needWorkers: 3 })], [person('a', ['worker']), person('b', ['worker']), person('c', ['worker'])], {
      maxAssignments: 2,
    })
    expect(plan.proposals).toHaveLength(2)
    expect(plan.capped).toBe(true)
    expect(plan.gaps).toEqual([])
  })

  it('gives the same answer for the same input', () => {
    const tasks = [task('t2', 8, 12, { needWorkers: 2 }), task('t1', 8, 12, { needWorkers: 2 })]
    const people = [person('d', ['worker']), person('c', ['worker']), person('b', ['worker']), person('a', ['worker'])]
    expect(planCrew(tasks, people)).toEqual(planCrew([...tasks].reverse(), [...people].reverse()))
  })
})

describe('doubleBookings', () => {
  it('finds each overlapping pair once', () => {
    const out = doubleBookings([
      { profileId: 'a', name: 'אבי', taskId: 't1', window: win(8, 12) },
      { profileId: 'a', name: 'אבי', taskId: 't2', window: win(11, 15) },
      { profileId: 'a', name: 'אבי', taskId: 't3', window: win(15, 18) },
      { profileId: 'a', name: 'אבי', taskId: 't1', window: win(8, 12) },
      { profileId: 'b', name: 'בני', taskId: 't1', window: win(8, 12) },
    ])
    expect(out).toEqual([{ profileId: 'a', name: 'אבי', taskIds: ['t1', 't2'] }])
  })

  it('nothing when nobody overlaps', () => {
    expect(doubleBookings([{ profileId: 'a', name: 'a', taskId: 't1', window: win(8, 12) }])).toEqual([])
  })
})
