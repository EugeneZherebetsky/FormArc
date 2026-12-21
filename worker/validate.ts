// Checks data sent by the apps before it is stored. The rules match what the web app accepts when it
// reads data back (src/lib/backup.ts), so nothing is stored that the app would then hide.
// Fields not listed here are kept as sent.

type Obj = Record<string, unknown>

/** Largest JSON size of one workout, plan or settings document. */
const MAX_ITEM_CHARS = 500_000

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isInt = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const isId = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200
const isExerciseId = (v: unknown) => isInt(v, 1, 9_999) || (typeof v === 'string' && /^[0-9a-zA-Z_-]{1,80}$/.test(v))
const fits = (v: Obj) => JSON.stringify(v).length <= MAX_ITEM_CHARS

const isSet = (v: unknown) => isObj(v) && isInt(v.reps, 0, 1000) && isInt(v.band, 0, 5) && typeof v.done === 'boolean'

const isExerciseLog = (v: unknown) =>
  isObj(v) &&
  typeof v.slotId === 'string' &&
  isExerciseId(v.exerciseId) &&
  Array.isArray(v.sets) &&
  v.sets.length > 0 &&
  v.sets.every(isSet)

const isPlanItem = (v: unknown) =>
  isObj(v) &&
  isExerciseId(v.exerciseId) &&
  isInt(v.sets, 1, 10) &&
  isInt(v.repMin, 1, 600) &&
  isInt(v.repMax, 1, 600) &&
  isInt(v.rest, 0, 600)

export function validateSessionBody(body: unknown): Obj | null {
  if (!isObj(body) || !isId(body.id)) return null
  if (body.workout !== 'A' && body.workout !== 'B' && body.workout !== 'Custom') return null
  if (!isNum(body.startedAt) || !isNum(body.endedAt) || !isNum(body.durationSec) || body.durationSec < 0) return null
  if (!isInt(body.week, 1, 10_000)) return null
  if (!Array.isArray(body.exercises) || body.exercises.length === 0 || !body.exercises.every(isExerciseLog)) return null
  return fits(body) ? body : null
}

export function validatePlanBody(body: unknown): Obj | null {
  if (!isObj(body) || !isId(body.id)) return null
  if (typeof body.name !== 'string' || !body.name.trim()) return null
  if (!Array.isArray(body.items) || body.items.length === 0 || !body.items.every(isPlanItem)) return null
  return fits(body) ? body : null
}

export function validateSettingsBody(body: unknown): Obj | null {
  if (!isObj(body)) return null
  if (body.updatedAt !== undefined && !isNum(body.updatedAt)) return null
  if (body.schedule !== undefined && !isObj(body.schedule)) return null
  if (body.swaps !== undefined && !isObj(body.swaps)) return null
  return fits(body) ? body : null
}
