import { describe, expect, it } from 'vitest'
import { bestSet } from '../../src/lib/progression'
import { buildReport, showWeight, storeWeight } from '../../src/lib/report'
import type { Program } from '../../src/lib/tracking'
import type { CustomPlan, Session, SetLog } from '../../src/lib/types'

const kg = (weight: number, reps: number, done = true): SetLog => ({ reps, band: 2, weight, weightUnit: 'kg', done })
const session = (id: string, date: string, planId: string, sets: SetLog[]): Session => ({
  id,
  workout: 'Custom',
  planId,
  planName: planId,
  startedAt: new Date(`${date}T18:00:00`).getTime(),
  endedAt: new Date(`${date}T19:00:00`).getTime(),
  durationSec: 3600,
  week: 1,
  warmupDone: true,
  cooldownDone: true,
  exercises: [{ slotId: '1', exerciseId: 'squat', sets }],
})
const plan: CustomPlan = {
  id: 'a',
  name: 'A',
  items: [{ exerciseId: 'squat', sets: 3, repMin: 6, repMax: 8, per: '', rest: 120 }],
  createdAt: 1,
  updatedAt: 1,
}
const program: Program = {
  id: 'p',
  name: 'Two weeks',
  startDate: '2027-01-04',
  endDate: '2027-01-17',
  days: [{ planId: 'a', planName: 'A' }, null, null, { planId: 'a', planName: 'A' }, null, null, null],
  weeks: [{ focus: 'Start' }],
  breaks: [{ from: '2027-01-14', to: '2027-01-14', label: 'Trip' }],
}

describe('report', () => {
  const report = buildReport({
    from: program.startDate,
    to: program.endDate,
    program,
    sessions: [
      session('before', '2027-01-03', 'a', [kg(200, 1)]),
      session('s1', '2027-01-04', 'a', [kg(60, 8), kg(60, 7), kg(100, 8, false)]),
      session('s2', '2027-01-06', 'other', [kg(65, 5)]),
      session('s3', '2027-01-11', 'a', [kg(62.5, 8), kg(62.5, 6)]),
    ],
    plans: [plan],
    body: {
      '2027-01-03': { weight: 99 },
      '2027-01-04': { weight: 80, walk: 5, waist: 85 },
      '2027-01-06': { weight: 79, walk: 0 },
      '2027-01-12': { weight: 79, waist: 84 },
    },
    today: '2027-01-12',
    groupOf: () => 'Legs',
  })

  it('counts planned, completed and other workouts', () => {
    expect(report).toMatchObject({ planned: 3, plannedSoFar: 3, done: 2, extra: 1 })
    expect(report.weeks[0]).toMatchObject({ planned: 2, done: 1, extra: 1, sets: 3, focus: 'Start' })
    expect(report.weeks[1]).toMatchObject({ planned: 1, done: 1, breaks: ['Trip'] })
  })

  it('leaves unfinished sets and other dates out of the totals', () => {
    expect(report.sets).toBe(5)
    expect(report.volume).toEqual([{ group: 'Legs', planned: 6, done: 5 }])
    const [squat] = report.strength
    expect(squat.workouts).toBe(3)
    expect([squat.first.weight, squat.best.weight, squat.last.weight]).toEqual([60, 65, 62.5])
  })

  it('averages weight by week and tells a recorded zero from no record', () => {
    expect(report.weeks.map((w) => w.weightKg)).toEqual([79.5, 79])
    expect(report.weeks[0].walk.slice(0, 3)).toEqual([5, undefined, 0])
    expect(report.weeks[1].walkKm).toBeUndefined()
    expect(report.walkDays).toBe(2)
    expect(report.measurements).toMatchObject([{ metric: 'waist', first: 85, last: 84, byWeek: [85, 84] }])
  })

  it('compares weights across units, then repetitions', () => {
    expect(bestSet([kg(60, 8), { ...kg(135, 5), weightUnit: 'lb' }])?.weight).toBe(135)
    expect(bestSet([kg(60, 6), kg(60, 8)])?.reps).toBe(8)
  })

  it('shows a weight typed in pounds as it was typed', () => {
    for (const lb of [150.3, 180.5, 201.7]) expect(showWeight(storeWeight(lb, 'lb'), 'lb')).toBe(lb)
  })
})
