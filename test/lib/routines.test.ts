import { describe, expect, it } from 'vitest'
import repdb from '../../public/repdb/exercises.json'
import { CORE_EXERCISES } from '../../src/data/exerciseIds'
import { EXERCISES } from '../../src/data/exercises'
import { COOL_DOWN, WARM_UP } from '../../src/data/program'
import { isStandard, routineFor, safetyRules, sessionGear, standardAmount, standardMoves } from '../../src/data/routines'
import { changeRoutine, createSession } from '../../src/lib/session'
import { DEFAULT_SETTINGS } from '../../src/lib/types'
import type { ExerciseId, LoadType, SetLog } from '../../src/lib/types'

const log = (exerciseId: ExerciseId, loadType?: LoadType, weight?: number) => ({
  exerciseId,
  sets: [{ reps: 10, band: 2, done: false, ...(loadType ? { loadType } : {}), ...(weight ? { weight } : {}) } as SetLog],
})

const bandWords = /\bband|лент|эспандер/i
const allText = (exercises: ReturnType<typeof log>[], ru: boolean) => {
  const gear = sessionGear(exercises)
  return [...safetyRules(gear, ru).map((r) => `${r.title} ${r.text}`), ...routineFor('warmup', undefined, ru, gear).map((i) => i.name), ...routineFor('cooldown', undefined, ru, gear).map((i) => i.name)].join('\n')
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
      expect(routineFor('warmup', undefined, true, gear)).toHaveLength(WARM_UP.length)
      expect(routineFor('cooldown', undefined, true, gear)).toHaveLength(COOL_DOWN.length)
    }
  })
})

describe('edited routines', () => {
  const bodyweight = sessionGear([log('plank', 'bodyweight')])

  it.each(['warmup', 'cooldown'] as const)('shows the unedited %s as before, for any equipment', (id) => {
    for (const gear of [sessionGear([log(1)]), bodyweight]) {
      for (const ru of [false, true]) expect(routineFor(id, standardMoves(id), ru, gear)).toEqual(routineFor(id, undefined, ru, gear))
    }
    expect(isStandard(id, standardMoves(id))).toBe(true)
  })

  it('keeps the translation and the equipment of a standard move with a changed amount', () => {
    expect(routineFor('warmup', [{ base: 'lateral-walk', reps: 12, sides: true }], true, bodyweight)).toMatchObject([
      { name: 'Боковые выпады', amount: 'по 12 на сторону' },
    ])
  })

  it('links standard moves to library exercises, and to band exercises only with bands', () => {
    const library = new Set(repdb.map((e) => e.id))
    const links = [...WARM_UP, ...COOL_DOWN].flatMap((x) => x.exerciseId ?? [])
    expect(links.filter((id) => !library.has(String(id)))).toEqual([])
    for (const id of ['warmup', 'cooldown'] as const) {
      for (const x of routineFor(id, undefined, false, bodyweight)) expect(x.exerciseId ?? '').not.toMatch(/band/)
    }
  })

  it('gives timed moves a timer', () => {
    expect(routineFor('cooldown', [{ name: 'Neck', seconds: 20, sides: true }], false)).toEqual([
      { name: 'Neck', amount: '20 s / side', seconds: 20, sides: true },
    ])
  })

  it('starts from the numbers of the standard amount', () => {
    expect(standardAmount('lateral-walk')).toEqual({ reps: 10, sides: true })
    expect(standardAmount('lateral-walk', bodyweight)).toEqual({ reps: 8, sides: true })
    expect(standardAmount('first-exercise')).toEqual({ reps: 10 })
    expect(standardAmount('hip-flexor-stretch')).toEqual({ seconds: 30, sides: true })
  })

  it('keeps ticks with their moves when a running workout is edited', () => {
    const s = createSession('A', [], DEFAULT_SETTINGS)
    s.warmup[1] = true
    changeRoutine(s, 'warmup', [{ name: 'Rowing', seconds: 60 }, { base: 'arm-circles', reps: 20 }, { base: 'march' }])
    expect(s.warmup).toEqual([false, true, false])
    changeRoutine(s, 'warmup', null)
    expect(s.warmup).toEqual([false, true, false, false, false, false, false])
    expect(s.warmupMoves).toBeUndefined()
  })
})

it('knows the numbers of the core exercises', () => {
  expect(EXERCISES.map((e) => e.id)).toEqual(Array.from({ length: CORE_EXERCISES }, (_, i) => i + 1))
})
