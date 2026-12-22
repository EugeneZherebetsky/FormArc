// Works out every number in the training report from saved data. Nothing in the report is typed in by hand.
import { canonicalExerciseId } from '../data/catalog'
import type { MuscleGroup } from '../data/exercises'
import { breakOn, daysBetween, plannedDates, walkTarget, weeksBetween, weightTarget } from './programs'
import type { WeekRange } from './programs'
import { dateToISO } from './schedule'
import type { BodyDay, BodyLog, BodyMetric, Program } from './tracking'
import { MEASUREMENTS } from './tracking'
import type { CustomPlan, ExerciseId, Session, SetLog } from './types'

export interface ReportSource {
  from: string
  to: string
  program: Program | null
  sessions: Session[]
  plans: CustomPlan[]
  body: BodyLog
  today: string
  /** Muscle group whose weekly sets the exercise counts towards. null for cardio and stretching. */
  groupOf: (id: ExerciseId) => MuscleGroup | null
}

export interface ReportWeek extends WeekRange {
  focus?: string
  breaks: string[]
  planned: number
  /** Finished workouts from the program, or all finished workouts when there is no program. */
  done: number
  /** Finished workouts that aren't part of the program. */
  extra: number
  sets: number
  weightKg?: number
  weightTargetKg?: number
  /** Distance by day, Monday first. undefined when not recorded or outside the report. */
  walk: (number | undefined)[]
  walkKm?: number
  walkTargetKm?: number
}

export interface StrengthRow {
  exerciseId: ExerciseId
  timed: boolean
  workouts: number
  first: SetLog
  best: SetLog
  last: SetLog
}

export interface Report {
  weeks: ReportWeek[]
  planned: number
  /** Planned up to and including today. */
  plannedSoFar: number
  done: number
  extra: number
  minutes: number
  sets: number
  walkKm?: number
  walkDays: number
  /** Average weight of the first and the latest week with a weight. */
  weightFirst?: number
  weightLast?: number
  sessions: Session[]
  plans: CustomPlan[]
  volume: { group: MuscleGroup; planned: number; done: number }[]
  strength: StrengthRow[]
  measurements: { metric: BodyMetric; first: number; last: number; firstDate: string; lastDate: string; byWeek: (number | undefined)[] }[]
}

const round1 = (n: number) => Math.round(n * 10) / 10
const localDate = (ms: number) => dateToISO(new Date(ms))

type LoadKind = 'bodyweight' | 'weight' | 'band'
/** The same rule the app uses to show a set's load. */
function loadKind(s: SetLog): LoadKind {
  if (s.loadType === 'bodyweight') return 'bodyweight'
  return s.weight !== undefined && s.weight > 0 ? 'weight' : 'band'
}

function loadValue(s: SetLog): number {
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

function strengthRows(sessions: Session[]): StrengthRow[] {
  const byExercise = new Map<string, { id: ExerciseId; timed: boolean; logs: SetLog[][] }>()
  for (const s of sessions) {
    for (const e of s.exercises) {
      const done = e.sets.filter((x) => x.done && x.reps > 0)
      if (done.length === 0) continue
      const id = canonicalExerciseId(e.exerciseId)
      // Seconds and repetitions can't be compared.
      const key = `${id}:${e.timed ? 't' : 'r'}`
      const row = byExercise.get(key) ?? { id, timed: e.timed === true, logs: [] }
      row.logs.push(done)
      byExercise.set(key, row)
    }
  }
  return [...byExercise.values()].map(({ id, timed, logs }) => {
    // Only sets with the kind of load used last are compared: a band level says nothing next to a weight.
    const kind = loadKind(logs[logs.length - 1][0])
    const same = logs.map((sets) => sets.filter((s) => loadKind(s) === kind)).filter((sets) => sets.length > 0)
    return {
      exerciseId: id,
      timed,
      workouts: same.length,
      first: bestSet(same[0])!,
      best: bestSet(same.flat())!,
      last: bestSet(same[same.length - 1])!,
    }
  })
}

const average = (values: number[]) => (values.length ? round1(values.reduce((a, b) => a + b, 0) / values.length) : undefined)

export function buildReport({ from, to, program, sessions, plans, body, today, groupOf }: ReportSource): Report {
  const inRange = sessions
    .filter((s) => {
      const d = localDate(s.startedAt)
      return from <= d && d <= to
    })
    .sort((a, b) => a.startedAt - b.startedAt)
  const programPlanIds = new Set(program?.days.flatMap((d) => (d ? [d.planId] : [])) ?? [])
  const isProgram = (s: Session) => !program || (s.planId !== undefined && programPlanIds.has(s.planId))
  const setCount = (s: Session) => s.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0)
  const valueOn = (date: string, metric: keyof BodyDay) => body[date]?.[metric]

  const ranges = weeksBetween(from, to)
  const weeks = ranges.map((range, i): ReportWeek => {
    const dates = daysBetween(range.from, range.to)
    const own = inRange.filter((s) => {
      const d = localDate(s.startedAt)
      return range.from <= d && d <= range.to
    })
    const walk: (number | undefined)[] = Array.from({ length: 7 }, () => undefined)
    for (const d of dates) walk[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7] = valueOn(d, 'walk')
    const walked = walk.filter((x) => x !== undefined)
    const breaks = program ? [...new Set(dates.flatMap((d) => breakOn(program, d) ?? []))] : []
    return {
      ...range,
      focus: program?.weeks[i]?.focus,
      breaks: breaks.map((b) => b.label),
      planned: program ? plannedDates(program, range).length : 0,
      done: own.filter(isProgram).length,
      extra: own.filter((s) => !isProgram(s)).length,
      sets: own.reduce((n, s) => n + setCount(s), 0),
      weightKg: average(dates.map((d) => valueOn(d, 'weight')).filter((x) => x !== undefined)),
      weightTargetKg: program ? weightTarget(program, i, ranges.length) : undefined,
      walk,
      walkKm: walked.length ? round1(walked.reduce((a, b) => a + b, 0)) : undefined,
      walkTargetKm: program ? walkTarget(program, i, range) : undefined,
    }
  })

  const usedPlanIds = program
    ? [...programPlanIds]
    : [...new Set(inRange.flatMap((s) => (s.planId ? [s.planId] : [])))]
  const reportPlans = usedPlanIds.flatMap((id) => plans.find((p) => p.id === id) ?? [])

  const volume = new Map<MuscleGroup, { planned: number; done: number }>()
  const add = (id: ExerciseId, key: 'planned' | 'done', n: number) => {
    const group = n > 0 ? groupOf(id) : null
    if (!group) return
    const row = volume.get(group) ?? { planned: 0, done: 0 }
    row[key] += n
    volume.set(group, row)
  }
  for (const s of inRange) for (const e of s.exercises) add(e.exerciseId, 'done', e.sets.filter((x) => x.done).length)
  if (program) {
    // One ordinary week, without breaks.
    for (const day of program.days) {
      const plan = day && plans.find((p) => p.id === day.planId)
      for (const item of plan ? plan.items : []) add(item.exerciseId, 'planned', item.sets)
    }
  }

  const dates = daysBetween(from, to)
  const measurements = MEASUREMENTS.flatMap((m) => {
    const points = dates.flatMap((d) => {
      const value = valueOn(d, m.id)
      return value === undefined ? [] : [{ d, value }]
    })
    if (points.length === 0) return []
    const first = points[0]
    const last = points[points.length - 1]
    return [
      {
        metric: m.id as BodyMetric,
        first: first.value,
        last: last.value,
        firstDate: first.d,
        lastDate: last.d,
        byWeek: ranges.map((r) => points.filter((p) => r.from <= p.d && p.d <= r.to).at(-1)?.value),
      },
    ]
  })

  const weights = weeks.flatMap((w) => w.weightKg ?? [])
  const walked = dates.flatMap((d) => valueOn(d, 'walk') ?? [])
  const plannedAll = program ? plannedDates(program, { from, to }) : []
  return {
    weeks,
    planned: plannedAll.length,
    plannedSoFar: plannedAll.filter((d) => d <= today).length,
    done: inRange.filter(isProgram).length,
    extra: inRange.filter((s) => !isProgram(s)).length,
    minutes: Math.round(inRange.reduce((n, s) => n + s.durationSec, 0) / 60),
    sets: weeks.reduce((n, w) => n + w.sets, 0),
    walkKm: walked.length ? round1(walked.reduce((a, b) => a + b, 0)) : undefined,
    walkDays: walked.length,
    weightFirst: weights[0],
    weightLast: weights.at(-1),
    sessions: inRange,
    plans: reportPlans,
    volume: [...volume].map(([group, v]) => ({ group, ...v })).sort((a, b) => b.planned - a.planned || b.done - a.done),
    strength: strengthRows(inRange),
    measurements,
  }
}

/** Weight as shown in the person's unit, with one decimal. */
export function showWeight(kg: number, unit: 'kg' | 'lb'): number {
  return round1(unit === 'lb' ? kg * 2.2046226218 : kg)
}

/** A typed weight as stored: always kg. */
export function storeWeight(value: number, unit: 'kg' | 'lb'): number {
  return Math.round((unit === 'lb' ? value / 2.2046226218 : value) * 100) / 100
}
