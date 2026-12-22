import { describe, expect, it } from 'vitest'
import { applyToSchedule, plannedDates, walkTarget, weeksBetween, weightTarget } from '../../src/lib/programs'
import type { Program } from '../../src/lib/tracking'

const day = (planId: string) => ({ planId, planName: planId.toUpperCase() })
/** Seven weeks, Monday/Wednesday/Friday, with a break on 19-25 January. 4 January 2027 is a Monday. */
const program: Program = {
  id: 'p',
  name: 'Winter',
  startDate: '2027-01-04',
  endDate: '2027-02-21',
  days: [day('a'), null, day('b'), null, day('c'), null, null],
  weeks: [],
  breaks: [{ from: '2027-01-19', to: '2027-01-25', label: 'Trip' }],
  startWeightKg: 80,
  targetWeightKg: 77,
  walkTrainingKm: 6,
  walkRestKm: 7.5,
}

describe('program dates', () => {
  it('skips workouts during a break', () => {
    const dates = plannedDates(program)
    expect(dates).toHaveLength(18)
    expect(dates).toContain('2027-01-18')
    expect(dates).not.toContain('2027-01-20')
    expect(dates).not.toContain('2027-01-25')
  })

  it('cuts the first and last week to the period', () => {
    expect(weeksBetween('2027-01-06', '2027-01-12')).toEqual([
      { from: '2027-01-06', to: '2027-01-10' },
      { from: '2027-01-11', to: '2027-01-12' },
    ])
    // Weeks across a clock change stay seven days long.
    expect(weeksBetween('2027-03-22', '2027-04-04')).toHaveLength(2)
  })
})

describe('weekly targets', () => {
  const weeks = weeksBetween(program.startDate, program.endDate)

  it('adds up walking and leaves out break days', () => {
    expect(walkTarget(program, 0, weeks[0])).toBe(48)
    expect(walkTarget(program, 2, weeks[2])).toBe(6)
    expect(walkTarget({ ...program, weeks: [{ walkKm: 30 }] }, 0, weeks[0])).toBe(30)
  })

  it('steps the weight evenly to the target unless a week has its own', () => {
    expect(weightTarget(program, 6, 7)).toBe(77)
    expect(weightTarget(program, 0, 7)).toBe(79.6)
    expect(weightTarget({ ...program, weeks: [{ weightKg: 79 }] }, 0, 7)).toBe(79)
    expect(weightTarget({ ...program, targetWeightKg: undefined }, 0, 7)).toBeUndefined()
  })
})

describe('schedule', () => {
  const today = '2027-01-11'

  it('fills days from today on and keeps other workouts', () => {
    const own = { date: '2027-01-13', kind: 'Custom' as const, planId: 'x' }
    const { schedule, occupied } = applyToSchedule({ [own.date]: own }, null, program, today)
    expect(schedule['2027-01-04']).toBeUndefined()
    expect(schedule['2027-01-11']).toMatchObject({ planId: 'a', planName: 'A' })
    expect(schedule['2027-01-13']).toBe(own)
    expect(occupied).toBe(1)
  })

  it('moves only its own workouts when the program changes', () => {
    const first = applyToSchedule({}, null, program, today).schedule
    const next = { ...program, days: [null, day('a'), day('b'), null, day('c'), null, null] }
    const { schedule } = applyToSchedule(first, program, next, today)
    expect(schedule['2027-01-11']).toBeUndefined()
    expect(schedule['2027-01-12']).toMatchObject({ planId: 'a' })
  })

  it('does not bring back a workout the person removed', () => {
    const first = applyToSchedule({}, null, program, today).schedule
    delete first['2027-01-13']
    const { schedule } = applyToSchedule(first, program, { ...program, name: 'Renamed' }, today)
    expect(schedule['2027-01-13']).toBeUndefined()
    expect(schedule['2027-01-15']).toMatchObject({ planId: 'c' })
  })

  it('takes its upcoming workouts out when deleted, but not past or personal ones', () => {
    const first = applyToSchedule({}, null, program, '2027-01-01').schedule
    first['2027-01-12'] = { date: '2027-01-12', kind: 'A' }
    const { schedule } = applyToSchedule(first, program, null, today)
    expect(Object.keys(schedule).sort()).toEqual(['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-12'])
  })
})
