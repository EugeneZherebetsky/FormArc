// The same cases run in the Android app (app/src/test/resources/training-rules.json).
// Change both copies together.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import rules from '../fixtures/training-rules.json'
import { estimateCustomMinutes, hitTopOfRange, parseISO, phaseForPlanWeek, planWeekFor, weekInfo, weekStreak, withCarriedLoads } from '../../src/lib/progress'
import { exerciseTrend, nextLoad, progressionFor, sessionProgression, takeLastLoad, takeSuggestedLoad, trendValue } from '../../src/lib/progression'
import { progressHints } from '../../src/lib/progressHints'
import type { Load } from '../../src/lib/progression'
import { createCustomSession } from '../../src/lib/session'
import { DEFAULT_SETTINGS } from '../../src/lib/types'
import type { BandLevel, CustomPlan, CustomPlanItem, ExerciseLog, Session, SetLog } from '../../src/lib/types'

const log = (exerciseId: string, sets: [number, boolean][], timed = false): ExerciseLog => ({
  slotId: '1',
  exerciseId,
  timed,
  sets: sets.map(([reps, done]) => ({ reps, band: 0, done })),
})

const oldTz = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'Europe/Budapest' // has clock changes
})
afterAll(() => {
  if (oldTz === undefined) delete process.env.TZ
  else process.env.TZ = oldTz
})

describe('shared training rules', () => {
  it.each(rules.phases)('week $week is $phase', ({ week, phase, cycle }) => {
    expect(phaseForPlanWeek(planWeekFor(week).planWeek)).toBe(phase)
    expect(planWeekFor(week).cycle).toBe(cycle)
  })

  it.each(rules.weeks)('$today is week $week from $start', ({ start, today, week }) => {
    expect(weekInfo(start, parseISO(today)).week).toBe(week)
  })

  it.each(rules.topOfRange)('top of range: $name', ({ sets, timed, repMax, hit }) => {
    expect(hitTopOfRange(log('squat', sets as [number, boolean][], timed), repMax)).toBe(hit)
  })

  it.each(rules.minutes)('estimates $minutes minutes', ({ items, minutes }) => {
    expect(estimateCustomMinutes(items as CustomPlanItem[])).toBe(minutes)
  })
})

describe('loads a plan starts with', () => {
  const planOf = (savedAt: number, items: Partial<CustomPlanItem>[]): CustomPlan => ({
    id: 'p', name: 'Plan', createdAt: 1, updatedAt: savedAt,
    items: items.map((x) => ({ exerciseId: 'squat', sets: 2, repMin: 8, repMax: 12, per: '', rest: 60, ...x })),
  })
  const workout = (at: number, planId: string, exercises: ExerciseLog[], week = 3): Session => ({
    id: `w${at}`, workout: 'Custom', planId, startedAt: at - 10, endedAt: at, durationSec: 1, week, warmupDone: true, cooldownDone: true, exercises,
  })
  const start = (plan: CustomPlan, sessions: Session[]) => createCustomSession(plan, sessions, DEFAULT_SETTINGS, 1, 1).exercises.map((e) => e.sets)

  it.each(rules.planLoads)('$name', ({ plan: p, workouts, start: expected, edited }) => {
    const plan = planOf(p.savedAt, p.items.map((x) => ({ ...x, loadType: 'weight', weightUnit: 'kg' })))
    const sessions = workouts.map((w) =>
      workout(w.at, 'otherPlan' in w && w.otherPlan ? 'other' : 'p', w.exercises.map((e, i) => ({
        slotId: String(i + 1),
        exerciseId: e.exerciseId,
        sets: (e.sets as [number, boolean][]).map(([weight, done]) => ({ reps: 10, band: 0, weight, weightUnit: 'kg', done })),
      })), w.week),
    )
    expect(start(plan, sessions).map((sets) => sets.map((s) => s.weight))).toEqual(expected)
    expect(withCarriedLoads(plan, sessions).items.map((x) => x.weight)).toEqual(edited)
  })

  it('keeps weight mode for a set logged with 0 kg', () => {
    const plan = planOf(100, [{ loadType: 'weight', weight: 12, weightUnit: 'kg' }])
    const done = [workout(200, 'p', [{ slotId: '1', exerciseId: 'squat', sets: [{ reps: 9, loadType: 'weight', band: 0, done: true }] }])]
    expect(withCarriedLoads(plan, done).items[0]).toMatchObject({ loadType: 'weight' })
    expect(withCarriedLoads(plan, done).items[0].weight).toBeUndefined()
  })

  it('keeps a heavier band and a changed kind of load', () => {
    const plan = planOf(100, [{ loadType: 'band', band: 1 }, { exerciseId: 'push-up', loadType: 'bodyweight' }])
    const done = [
      workout(200, 'p', [
        { slotId: '1', exerciseId: 'squat', sets: [{ reps: 9, band: 3, done: true }] },
        { slotId: '2', exerciseId: 'push-up', sets: [{ reps: 8, band: 0, weight: 5, weightUnit: 'kg', done: true }] },
      ]),
    ]
    expect(start(plan, done)).toEqual([
      [{ reps: 9, band: 3, done: false }, { reps: 9, band: 3, done: false }],
      [{ reps: 8, band: 0, weight: 5, weightUnit: 'kg', done: false }, { reps: 8, band: 0, weight: 5, weightUnit: 'kg', done: false }],
    ])
    expect(withCarriedLoads(plan, done).items).toMatchObject([{ loadType: 'band', band: 3 }, { loadType: 'weight', weight: 5 }])
  })
})

type RuleLoad = { kg?: number; lb?: number; band?: number; bodyweight?: boolean; reps?: number }
const load = (x: RuleLoad): Load => {
  if (x.bodyweight) return { loadType: 'bodyweight', band: 0 }
  if (x.band !== undefined) return { loadType: 'band', band: x.band as BandLevel }
  return { loadType: 'weight', band: 0, weight: x.kg ?? x.lb, weightUnit: x.lb === undefined ? 'kg' : 'lb' }
}
const doneSet = (x: RuleLoad): SetLog => ({ ...load(x), reps: x.reps ?? 0, done: true })

describe('progression', () => {
  it.each(rules.nextLoads as { from: RuleLoad; to: RuleLoad | null }[])('$from goes up to $to', ({ from, to }) => {
    expect(nextLoad(load(from))).toEqual(to && load(to))
  })

  it.each(rules.progressions as { name: string; repMax: number; start: RuleLoad[]; last: RuleLoad[]; to?: RuleLoad[] | null; accepted?: boolean; none?: boolean }[])(
    '$name',
    ({ repMax, start, last, to, accepted, none }) => {
      const sets = start.map((x) => ({ ...load(x), reps: 5, done: false }))
      const p = progressionFor(sets, { slotId: '1', exerciseId: 'squat', sets: last.map(doneSet) }, repMax)
      if (none) expect(p).toBeNull()
      else expect(p).toMatchObject({ to: to ? to.map(load) : null, accepted })
    },
  )

  const plan: CustomPlan = {
    id: 'p', name: 'Strength', createdAt: 1, updatedAt: 1,
    items: [{ exerciseId: 'bench-press', sets: 2, repMin: 6, repMax: 8, per: '', rest: 90, loadType: 'weight', weight: 40, weightUnit: 'kg' }],
  }
  const workout = (at: number, kg: number, reps: number, planId = 'p', week = 3): Session => ({
    id: `s${at}`, workout: 'Custom', planId, startedAt: at, endedAt: at + 1, durationSec: 1, week, warmupDone: true, cooldownDone: true,
    exercises: [{ slotId: '1', exerciseId: 'bench-press', sets: [doneSet({ kg, reps }), doneSet({ kg, reps })] }],
  })

  it('hints at the next load of a plan', () => {
    expect(progressHints([workout(10, 40, 8)], [plan], DEFAULT_SETTINGS)).toMatchObject([
      { exerciseId: 'bench-press', planName: 'Strength', from: [{ weight: 40 }, { weight: 40 }], to: [{ weight: 42.5 }, { weight: 42.5 }] },
    ])
    expect(progressHints([workout(10, 40, 7)], [plan], DEFAULT_SETTINGS)).toEqual([])
    // Another plan has its own loads and range.
    expect(progressHints([workout(10, 40, 8, 'other')], [plan], DEFAULT_SETTINGS)).toEqual([])
  })

  it('looks past a Recover week but stays quiet during one', () => {
    const sessions = [workout(10, 40, 8), workout(20, 30, 8, 'p', 8)]
    const start = createCustomSession(plan, sessions, DEFAULT_SETTINGS, 0, 0)
    expect(sessionProgression(start, sessions, 0)?.to?.[0].weight).toBe(42.5)
    expect(sessionProgression({ ...start, week: 8 }, sessions, 0)).toBeNull()
  })

  it('takes the suggested load from the bottom of the range, and back', () => {
    const sessions = [workout(10, 40, 8)]
    const start = createCustomSession(plan, sessions, DEFAULT_SETTINGS, 0, 0)
    const p = sessionProgression(start, sessions, 0)!
    takeSuggestedLoad(start.exercises[0], p.to!, 6)
    expect(start.exercises[0].sets).toMatchObject([{ weight: 42.5, reps: 6, done: false }, { weight: 42.5, reps: 6, done: false }])
    expect(sessionProgression(start, sessions, 0)?.accepted).toBe(true)
    takeLastLoad(start.exercises[0], p.from)
    expect(start.exercises[0].sets).toMatchObject([{ weight: 40, reps: 8, done: false }, { weight: 40, reps: 8, done: false }])
    start.exercises[0].sets[0].done = true
    expect(sessionProgression(start, sessions, 0)).toBeNull()
  })
})

describe('load over time', () => {
  it.each(rules.trends as { name: string; workouts: RuleLoad[][]; kind: string; totals: number[]; tops: (number | null)[] }[])(
    '$name',
    ({ workouts, kind, totals, tops }) => {
      const sessions = workouts.map((sets, i): Session => ({
        id: `s${i}`, workout: 'Custom', startedAt: i, endedAt: i, durationSec: 1, week: 3, warmupDone: true, cooldownDone: true,
        exercises: [{ slotId: '1', exerciseId: 'squat', sets: sets.map(doneSet) }],
      }))
      const trend = exerciseTrend(sessions, 'squat')!
      expect(trend.kind).toBe(kind)
      expect(trend.points.map((p) => p.total)).toEqual(totals)
      expect(trend.points.map((p) => (p.top ? trendValue(p.top, 'kg') : null))).toEqual(tops)
    },
  )
})

describe('week streak', () => {
  it('counts whole weeks across a clock change', () => {
    const at = (m: number, d: number, h: number, min = 0) => ({ startedAt: new Date(2026, m - 1, d, h, min).getTime() }) as Session
    // The week of 23 March has its third workout at 00:30 on Monday; clocks change on 29 March.
    const sessions = [at(3, 23, 0, 30), at(3, 25, 12), at(3, 27, 12), at(3, 30, 12), at(4, 1, 12), at(4, 3, 12)]
    expect(weekStreak(sessions, 3, new Date(2026, 3, 4, 12))).toBe(2)
  })
})
