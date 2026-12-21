import { describe, expect, it } from 'vitest'
import { restAfter, setCustomRest } from '../../src/lib/session'
import type { ActiveSession } from '../../src/lib/session'

describe('restAfter', () => {
  it('uses the planned rest plus the adjustment, never under 10 s', () => {
    expect(restAfter(60, 15)).toBe(75)
    expect(restAfter(20, -15)).toBe(10)
  })

  it('uses a typed time as it is, without the adjustment', () => {
    expect(restAfter(60, 15, 150)).toBe(150)
  })

  it('keeps supersets without rest', () => {
    expect(restAfter(0, 15)).toBe(0)
    expect(restAfter(0, 15, 150)).toBe(0)
  })
})

describe('setCustomRest', () => {
  const session = (pausedRemaining: number | null) =>
    ({ rest: { endsAt: 5_000, total: 60, pausedRemaining } }) as ActiveSession

  it('restarts the running countdown from the typed time', () => {
    const s = session(null)
    setCustomRest(s, 150, 1_000)
    expect(s.customRest).toBe(150)
    expect(s.rest).toEqual({ endsAt: 151_000, total: 150, pausedRemaining: null })
  })

  it('keeps a paused countdown paused', () => {
    const s = session(4_000)
    setCustomRest(s, 150, 1_000)
    expect(s.rest?.pausedRemaining).toBe(150_000)
  })
})
