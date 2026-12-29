import type { ExerciseId } from '../lib/types'

/** The core guide's exercises (EXERCISES) are numbered from 1. Written out here, so that the Worker needn't load them. */
export const CORE_EXERCISES = 24

export const isExerciseId = (v: unknown): v is ExerciseId =>
  (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= CORE_EXERCISES) || (typeof v === 'string' && /^[0-9a-zA-Z_-]{1,80}$/.test(v))

/** The 8 core guide exercises that have exact 1-to-1 banded equivalents in RepDB. */
export const REPLACED_CORE_TO_REPDB: Record<number, string> = {
  3: 'banded-push-up',
  5: 'band-pull-apart',
  7: 'banded-overhead-press',
  16: 'banded-squat',
  18: 'banded-romanian-deadlift',
  19: 'banded-glute-bridge',
  20: 'banded-lateral-walk',
  22: 'banded-pallof-press',
}

/** Workouts and plans saved before the replacement still have the old number. */
export function canonicalExerciseId(id: ExerciseId): ExerciseId {
  if (typeof id === 'number' && REPLACED_CORE_TO_REPDB[id]) return REPLACED_CORE_TO_REPDB[id]
  return id
}
