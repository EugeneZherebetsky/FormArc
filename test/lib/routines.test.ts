import { describe, expect, it } from 'vitest'
import { COOL_DOWN, WARM_UP } from '../../src/data/program'
import { coolDownFor, safetyRules, sessionGear, warmUpFor } from '../../src/data/routines'
import type { ExerciseId, LoadType, SetLog } from '../../src/lib/types'

const log = (exerciseId: ExerciseId, loadType?: LoadType, weight?: number) => ({
  exerciseId,
  sets: [{ reps: 10, band: 2, done: false, ...(loadType ? { loadType } : {}), ...(weight ? { weight } : {}) } as SetLog],
})

const bandWords = /\bband|лент|эспандер/i
const allText = (exercises: ReturnType<typeof log>[], ru: boolean) => {
  const gear = sessionGear(exercises)
  return [...safetyRules(gear, ru).map((r) => `${r.title} ${r.text}`), ...warmUpFor(gear, ru).map((i) => i.name), ...coolDownFor(gear, ru).map((i) => i.name)].join('\n')
}

describe('sessionGear', () => {
  it('reads the equipment from the sets', () => {
    expect(sessionGear([log('db-bench-press', 'weight', 20), log('plank', 'bodyweight')])).toEqual({ bands: false, weights: true, anchor: false })
    expect(sessionGear([log('plank', 'bodyweight')])).toEqual({ bands: false, weights: false, anchor: false })
  })

  it('reads sets saved without a load type: weight if there is one, otherwise band', () => {
    expect(sessionGear([log(1, undefined, 10)])).toMatchObject({ bands: false, weights: true })
    expect(sessionGear([log(1)])).toMatchObject({ bands: true, weights: false })
  })

  it('needs an anchor only when the anchored exercise uses a band', () => {
    expect(sessionGear([log(9, 'band')]).anchor).toBe(true)
    expect(sessionGear([log(9, 'weight', 10)]).anchor).toBe(false)
  })
})

describe('routines', () => {
  it.each([false, true])('never mentions bands in a workout without them (ru: %s)', (ru) => {
    expect(allText([log('db-bench-press', 'weight', 20)], ru)).not.toMatch(bandWords)
    expect(allText([log('plank', 'bodyweight')], ru)).not.toMatch(bandWords)
    expect(allText([log(1, 'band')], ru)).toMatch(bandWords)
  })

  it('keeps one entry per stored tick', () => {
    for (const gear of [sessionGear([log(1)]), sessionGear([log('plank', 'bodyweight')])]) {
      expect(warmUpFor(gear, true)).toHaveLength(WARM_UP.length)
      expect(coolDownFor(gear, true)).toHaveLength(COOL_DOWN.length)
    }
  })
})
