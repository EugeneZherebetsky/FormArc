import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getAnyExercise, muscleIconUrl } from '../../src/data/catalog'
import { REPLACED_CORE_TO_REPDB } from '../../src/data/exerciseIds'
import { EXERCISES } from '../../src/data/exercises'

describe('muscles of the core exercises', () => {
  it('have a picture for every muscle', () => {
    for (const { id } of EXERCISES) {
      if (REPLACED_CORE_TO_REPDB[id]) continue
      const ex = getAnyExercise(id)
      expect(ex.primaryMuscles.length, `exercise ${id}`).toBeGreaterThan(0)
      for (const slug of [...ex.primaryMuscles, ...ex.secondaryMuscles]) {
        const url = muscleIconUrl(slug)
        expect(url && existsSync(`public/${url.replace(/^\//, '')}`), `${slug} of exercise ${id}`).toBe(true)
      }
    }
  })
})
