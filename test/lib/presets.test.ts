import { describe, expect, it } from 'vitest'
import repdb from '../../public/repdb/exercises.json'
import { EXERCISES } from '../../src/data/exercises'
import { PLAN_PRESETS } from '../../src/data/presets'
import { cleanPlans } from '../../src/lib/backup'

const known = new Set<number | string>([...EXERCISES.map((e) => e.id), ...repdb.map((e) => e.id)])

describe('PLAN_PRESETS', () => {
  it('has a different id for each preset', () => {
    expect(new Set(PLAN_PRESETS.map((p) => p.id)).size).toBe(PLAN_PRESETS.length)
  })

  it.each(PLAN_PRESETS.map((p) => [p.id, p] as const))('%s is a valid plan of known exercises', (id, preset) => {
    for (const text of [preset.nameEn, preset.nameRu, preset.notesEn, preset.notesRu]) expect(text.trim()).not.toBe('')
    expect(preset.items.filter((i) => !known.has(i.exerciseId))).toEqual([])
    // A preset has weights in kg. Cleaning drops or changes every value the app does not accept.
    const items = preset.items.map((i) => (i.weight === undefined ? i : { ...i, weightUnit: 'kg' }))
    const [plan] = cleanPlans([{ id, name: preset.nameEn, items, createdAt: 1, updatedAt: 1 }])
    expect(plan?.items).toEqual(items)
  })
})
