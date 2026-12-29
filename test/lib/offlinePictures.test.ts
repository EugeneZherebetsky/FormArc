import { describe, expect, it } from 'vitest'
import { getAnyExercise } from '../../src/data/catalog'
import { WARM_UP, WORKOUTS } from '../../src/data/program'
import { planPictures } from '../../src/lib/offlinePictures'
import { DEFAULT_SETTINGS } from '../../src/lib/types'

const TODAY = '2026-12-23'
const none = DEFAULT_SETTINGS
const pictures = (id: Parameters<typeof getAnyExercise>[0]) => getAnyExercise(id).images

describe('planPictures', () => {
  it('has the warm-up and cool-down pictures without any plan', () => {
    const urls = planPictures([], none, {}, TODAY)
    for (const item of WARM_UP) if (item.exerciseId) expect(urls).toEqual(expect.arrayContaining(pictures(item.exerciseId)))
    expect(urls.length).toBeGreaterThan(0)
  })

  it('adds a built-in workout that is scheduled, with the exercises swapped in', () => {
    const schedule = { [TODAY]: { date: TODAY, kind: 'A' as const } }
    const urls = planPictures([], { ...none, schedule, swaps: { 'A-2': 2 } }, {}, TODAY)
    for (const slot of WORKOUTS.A.slots) {
      if (slot.label !== '2') expect(urls).toEqual(expect.arrayContaining(pictures(slot.exerciseId)))
    }
    expect(urls).toEqual(expect.arrayContaining(pictures(2)))
    expect(urls).not.toEqual(expect.arrayContaining(pictures(1)))
  })

  it('leaves out built-in workouts of past days', () => {
    const schedule = { '2026-12-01': { date: '2026-12-01', kind: 'A' as const } }
    expect(planPictures([], { ...none, schedule, swaps: {} }, {}, TODAY)).toEqual(planPictures([], none, {}, TODAY))
  })
})
