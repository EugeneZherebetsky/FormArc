// When to make an exercise harder, by how much, and how its load changed over time.
// The Android app has the same rules (data/logic/Progression.kt). test/fixtures/training-rules.json covers both.
import { canonicalExerciseId } from '../data/exerciseIds'
import { hitTopOfRange, isRecoverWeek, lastLogFor } from './progress'
import { createCustomSession } from './session'
import type { ActiveSession } from './session'
import { convertWeight } from './types'
import type { BandLevel, CustomPlan, ExerciseId, ExerciseLog, LoadType, Session, SetLog, Settings, WeightUnit } from './types'

/** What a set is done with, without its repetitions. */
export type Load = Pick<SetLog, 'loadType' | 'band' | 'weight' | 'weightUnit'>

/** A set logged with 0 kg is still a set in weight mode. */
export function loadKind(s: Load): LoadType {
  if (s.loadType === 'bodyweight') return 'bodyweight'
  return s.loadType === 'weight' || (s.weight ?? 0) > 0 ? 'weight' : 'band'
}

/** Kilograms, or the band level. Only comparable between loads of the same kind. */
export function loadValue(s: Load): number {
  const kind = loadKind(s)
  if (kind === 'bodyweight') return 0
  if (kind === 'band') return s.band
  return s.weightUnit === 'lb' ? (s.weight ?? 0) / 2.2046226218 : (s.weight ?? 0)
}

/** The heaviest set, and among equally heavy ones the set with the most repetitions or seconds. */
export function bestSet(sets: SetLog[]): SetLog | undefined {
  return sets.reduce<SetLog | undefined>((best, s) => {
    if (!best) return s
    const diff = loadValue(s) - loadValue(best)
    return diff > 0.01 || (Math.abs(diff) <= 0.01 && s.reps > best.reps) ? s : best
  }, undefined)
}

const sameLoad = (a: Load, b: Load) => loadKind(a) === loadKind(b) && Math.abs(loadValue(a) - loadValue(b)) <= 0.01

/** One step heavier. Light weights go up in smaller steps. null when the app can't name a heavier load. */
export function nextLoad(s: Load): Load | null {
  const kind = loadKind(s)
  if (kind === 'band') return s.band < 5 ? { loadType: 'band', band: (s.band + 1) as BandLevel } : null
  if (kind === 'bodyweight' || !s.weight) return null
  const unit = s.weightUnit ?? 'kg'
  const step = unit === 'lb' ? (s.weight < 20 ? 2.5 : 5) : s.weight < 10 ? 1 : 2.5
  const weight = Math.round((s.weight + step) * 100) / 100
  return weight <= 1000 ? { loadType: 'weight', band: s.band, weight, weightUnit: unit } : null
}

/** The next load of each set, or null when one of them has none. */
export function nextLoads(sets: Load[]): Load[] | null {
  const next = sets.map(nextLoad)
  return next.every((x) => x !== null) ? next : null
}

export interface Progression {
  /** Load of each set last time. */
  from: SetLog[]
  /** The suggested load of each set. null when it has to get harder in another way, such as a slower return. */
  to: Load[] | null
  /** True when the sets already use the suggested load. */
  accepted: boolean
}

/**
 * Suggests a heavier load when every set reached the top of the range last time and the sets about to
 * start use the same load. Any other load is the person's own choice and stays as it is.
 */
export function progressionFor(sets: SetLog[], last: ExerciseLog | null, repMax: number): Progression | null {
  if (!last || last.sets.length < sets.length || !hitTopOfRange(last, repMax)) return null
  const from = sets.map((_, i) => last.sets[i])
  const to = nextLoads(from)
  if (sets.every((s, i) => sameLoad(s, from[i]))) return { from, to, accepted: false }
  if (to && sets.every((s, i) => sameLoad(s, to[i]))) return { from, to, accepted: true }
  return null
}

type Running = Pick<ActiveSession, 'planId' | 'week' | 'exercises' | 'slots'>

/** The last normal workout to compare with: the same place in the same plan, as each plan has its own loads. */
function lastComparable(s: Running, sessions: Session[], index: number): ExerciseLog | null {
  const id = canonicalExerciseId(s.exercises[index].exerciseId)
  if (!s.planId) return lastLogFor(sessions, id, { skipRecover: true })?.log ?? null
  const isTarget = (e: ExerciseLog) => canonicalExerciseId(e.exerciseId) === id
  const nth = s.exercises.slice(0, index).filter(isTarget).length
  for (let i = sessions.length - 1; i >= 0; i--) {
    if (sessions[i].planId !== s.planId || isRecoverWeek(sessions[i].week)) continue
    const log = sessions[i].exercises.filter(isTarget)[nth]
    if (log?.sets.some((x) => x.done)) return log
  }
  return null
}

/** The suggestion for an exercise of a running workout. Only before its first set, and not in Recover weeks. */
export function sessionProgression(s: Running, sessions: Session[], index: number): Progression | null {
  const { sets } = s.exercises[index]
  if (isRecoverWeek(s.week) || sets.some((x) => x.done)) return null
  return progressionFor(sets, lastComparable(s, sessions, index), s.slots[index].repMax)
}

/** A heavier load starts again at the bottom of the range. */
export function takeSuggestedLoad(log: ExerciseLog, to: Load[], repMin: number) {
  log.sets = log.sets.map((s, i) => ({ ...to[i], reps: repMin, done: s.done }))
}

export function takeLastLoad(log: ExerciseLog, from: SetLog[]) {
  log.sets = log.sets.map((s, i) => ({ ...from[i], done: s.done }))
}

export interface ProgressHint {
  exerciseId: ExerciseId
  planName: string
  /** Loads of each set. */
  from: Load[]
  to: Load[] | null
}

/** Exercises the next workout of a plan will suggest to make harder. */
export function progressHints(sessions: Session[], customPlans: CustomPlan[], settings: Settings): ProgressHint[] {
  const out: ProgressHint[] = []
  for (const plan of customPlans) {
    const start = createCustomSession(plan, sessions, settings, 0, 0)
    plan.items.forEach((item, i) => {
      const id = canonicalExerciseId(item.exerciseId)
      const p = sessionProgression(start, sessions, i)
      if (!p || p.accepted || out.some((h) => h.exerciseId === id)) return
      out.push({ exerciseId: id, planName: plan.name, from: p.from, to: p.to })
    })
  }
  return out
}

export interface TrendPoint {
  at: number
  total: number
  /** Heaviest set with the kind of load used last. */
  top?: SetLog
}

export interface Trend {
  timed: boolean
  kind: LoadType
  points: TrendPoint[]
}

/** One point for each workout with the exercise. Holds and repetitions can't be compared, so only the last kind is kept. */
export function exerciseTrend(sessions: Session[], exerciseId: ExerciseId): Trend | null {
  const target = canonicalExerciseId(exerciseId)
  const logs = sessions.flatMap((s) =>
    s.exercises
      .filter((e) => canonicalExerciseId(e.exerciseId) === target && e.sets.some((x) => x.done))
      .map((e) => ({ s, timed: e.timed === true, sets: e.sets.filter((x) => x.done) })),
  )
  const last = logs.at(-1)
  if (!last) return null
  const kind = loadKind(last.sets[last.sets.length - 1])
  const bySession = new Map<string, { at: number; sets: SetLog[] }>()
  for (const { s, timed, sets } of logs) {
    if (timed !== last.timed) continue
    // A plan can hold the same exercise more than once.
    const point = bySession.get(s.id) ?? { at: s.startedAt, sets: [] }
    point.sets.push(...sets)
    bySession.set(s.id, point)
  }
  return {
    timed: last.timed,
    kind,
    points: [...bySession.values()].map(({ at, sets }) => ({
      at,
      total: sets.reduce((n, x) => n + x.reps, 0),
      top: bestSet(sets.filter((x) => loadKind(x) === kind)),
    })),
  }
}

/** A point's load on the chart: the weight in the person's unit, or the band level. */
export function trendValue(top: SetLog, unit: WeightUnit): number {
  if (loadKind(top) !== 'weight') return top.band
  return top.weight ? convertWeight(top.weight, top.weightUnit ?? 'kg', unit) : 0
}
