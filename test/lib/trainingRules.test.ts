// The same cases run in the Android app (app/src/test/resources/training-rules.json).
// Change both copies together.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import rules from '../fixtures/training-rules.json'
import { estimateCustomMinutes, hitTopOfRange, parseISO, phaseForPlanWeek, planWeekFor, progressHints, weekInfo, weekStreak } from '../../src/lib/progress'
import type { CustomPlan, CustomPlanItem, ExerciseLog, Session } from '../../src/lib/types'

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

describe('progress hints', () => {
  const session = (l: ExerciseLog): Session => ({
    id: 's', workout: 'Custom', startedAt: 1, endedAt: 2, durationSec: 1, week: 1, warmupDone: true, cooldownDone: true, exercises: [l],
  })
  const plan: CustomPlan = {
    id: 'p', name: 'Strength', createdAt: 1, updatedAt: 1,
    items: [{ exerciseId: 'bench-press', sets: 2, repMin: 6, repMax: 8, per: '', rest: 90 }],
  }

  it('covers exercises from custom plans', () => {
    expect(progressHints([session(log('bench-press', [[8, true], [8, true]]))], [plan])).toEqual([
      { exerciseId: 'bench-press', planName: 'Strength' },
    ])
    expect(progressHints([session(log('bench-press', [[8, true], [7, true]]))], [plan])).toEqual([])
  })
})

describe('week streak', () => {
  it('counts whole weeks across a clock change', () => {
    const at = (m: number, d: number, h: number, min = 0) => ({ startedAt: new Date(2026, m - 1, d, h, min).getTime() }) as Session
    // The week of 23 March has its third workout at 00:30 on Monday; clocks change on 29 March.
    const sessions = [at(3, 23, 0, 30), at(3, 25, 12), at(3, 27, 12), at(3, 30, 12), at(4, 1, 12), at(4, 3, 12)]
    expect(weekStreak(sessions, 3, new Date(2026, 3, 4, 12))).toBe(2)
  })
})
