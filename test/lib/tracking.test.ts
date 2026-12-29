import { describe, expect, it } from 'vitest'
import { adoptTimes, bodyLogOf, cleanTracking, mergeTracking, programsOf, routinesOf, settleTimes, stamp, trackingToPush } from '../../src/lib/tracking'
import type { TrackingItem } from '../../src/lib/tracking'

const weight = (updatedAt: number, value: number | null, date = '2027-01-04'): TrackingItem => ({
  kind: 'body',
  id: `${date}.weight`,
  updatedAt,
  value,
})
const program = { name: 'Winter', startDate: '2027-01-04', endDate: '2027-02-21', days: [], weeks: [], breaks: [] }

describe('tracking', () => {
  it('keeps the newest version of each value, including deletions', () => {
    const merged = mergeTracking([weight(1, 80), weight(5, 79, '2027-01-05')], [weight(2, null), weight(3, 90, '2027-01-05')])
    expect(bodyLogOf(merged)).toEqual({ '2027-01-05': { weight: 79 } })
  })

  it('sends only what the server lacks or has in an older version', () => {
    const local = [weight(2, 80), weight(5, 79, '2027-01-05'), weight(1, 78, '2027-01-06')]
    const remote = [weight(2, 80), weight(4, 81, '2027-01-05')]
    expect(trackingToPush(local, remote).map((x) => x.id)).toEqual(['2027-01-05.weight', '2027-01-06.weight'])
  })

  it('marks a change as newer than the stored version even when the clock is behind', () => {
    expect(stamp([weight(100, 80)], [weight(0, 81)], 50)[0].updatedAt).toBe(101)
  })

  it('drops unreadable items and values out of range', () => {
    const items = cleanTracking([
      weight(1, 80),
      weight(1, 5, '2027-01-05'),
      weight(1, 80, '2027-02-30'),
      { kind: 'body', id: '2027-01-06.unknown', updatedAt: 1, value: 3 },
      { kind: 'program', id: 'bad', updatedAt: 1, value: { ...program, endDate: '2026-01-01' } },
      { kind: 'program', id: 'ok', updatedAt: 1, value: program },
      null,
    ])
    expect(items.map((x) => x.id)).toEqual(['2027-01-04.weight', 'ok'])
    expect(programsOf(items)[0].days).toHaveLength(7)
  })

  it('takes the stored time only for the version that was saved', () => {
    const at = (updatedAt: number, value = 80): TrackingItem => ({ kind: 'body', id: '2027-01-04.weight', updatedAt, value })
    expect(settleTimes([at(900)], [at(900)], 500)).toEqual([at(500)])
    expect(settleTimes([at(950, 81)], [at(900)], 500)).toEqual([at(950, 81)])
    expect(settleTimes([at(400)], [at(400)], 500)).toEqual([at(400)])
    // The reply was lost: the same value is not sent again, a different one is.
    expect(trackingToPush(adoptTimes([at(900)], [at(500)]), [at(500)])).toEqual([])
    expect(trackingToPush(adoptTimes([at(900, 81)], [at(500)]), [at(500)])).toEqual([at(900, 81)])
  })
})

describe('edited warm-up and cool-down', () => {
  const item = (id: string, value: unknown) => ({ kind: 'routine', id, updatedAt: 1, value })

  it('reads good moves and drops broken ones', () => {
    const moves = [{ base: 'march' }, { exerciseId: 'plank', seconds: 30 }, { name: ' Row ', reps: 5, sides: true }, { reps: 5 }, { exerciseId: 9999 }, { name: 'X', seconds: -1 }]
    expect(routinesOf(cleanTracking([item('warmup', { moves }), item('other', { moves }), item('cooldown', null)]))).toEqual({
      warmup: [{ base: 'march' }, { exerciseId: 'plank', seconds: 30 }, { name: 'Row', reps: 5, sides: true }, { name: 'X', reps: 10 }],
    })
  })
})
