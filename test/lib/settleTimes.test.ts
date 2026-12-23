import { describe, expect, it } from 'vitest'
import { endedBy } from '../../src/lib/clock'
import { adoptTime, settleDeletions, settleTime } from '../../src/lib/sync'

describe('settleTime', () => {
  const sent = { name: 'A', updatedAt: 500 }

  it('takes over the server time for a copy from the future', () => {
    expect(settleTime(sent, sent, 100)).toEqual({ name: 'A', updatedAt: 100 })
  })

  it('leaves a copy that changed again, was not sent, or is not ahead', () => {
    const newer = { name: 'B', updatedAt: 501 }
    expect(settleTime(newer, sent, 100)).toBe(newer)
    expect(settleTime(sent, undefined, 100)).toBe(sent)
    expect(settleTime(sent, sent, 600)).toBe(sent)
  })

  it('does the same for deletions', () => {
    expect(settleDeletions({ a: 500, b: 500, c: 50 }, { a: 500, b: 400, c: 50 }, 100)).toEqual({ a: 100, b: 500, c: 50 })
  })
})

describe('adoptTime', () => {
  it('takes the server copy when only the time and the field order differ', () => {
    const remote = { notes: undefined, items: [{ sets: 3, id: 1 }], updatedAt: 100 }
    expect(adoptTime({ items: [{ id: 1, sets: 3 }], updatedAt: 500, notes: undefined }, remote)).toBe(remote)
  })

  it('keeps a real change, and a copy the server does not have', () => {
    const local = { items: [{ sets: 4 }], updatedAt: 500 }
    expect(adoptTime(local, { items: [{ sets: 3 }], updatedAt: 100 })).toBe(local)
    expect(adoptTime(local, null)).toBe(local)
  })
})

describe('endedBy', () => {
  it('moves only a workout from the future, and keeps its length', () => {
    expect(endedBy({ startedAt: 400, endedAt: 500 }, 200)).toEqual({ startedAt: 100, endedAt: 200 })
    expect(endedBy({ startedAt: 100, endedAt: 150 }, 200)).toEqual({ startedAt: 100, endedAt: 150 })
  })
})
