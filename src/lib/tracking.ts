// Programs, body data and edited warm-ups: what is stored, how it is checked when read back, and how two devices are merged.

import { isExerciseId } from '../data/exerciseIds'
import type { ExerciseId } from './types'

export const BODY_METRICS = [
  { id: 'weight', unit: 'kg', min: 20, max: 400, en: 'Weight', ru: 'Вес' },
  { id: 'walk', unit: 'km', min: 0, max: 200, en: 'Walking', ru: 'Ходьба' },
  { id: 'waist', unit: 'cm', min: 10, max: 300, en: 'Waist', ru: 'Талия' },
  { id: 'belly', unit: 'cm', min: 10, max: 300, en: 'Belly (navel)', ru: 'Живот (пупок)' },
  { id: 'chest', unit: 'cm', min: 10, max: 300, en: 'Chest', ru: 'Грудь' },
  { id: 'shoulders', unit: 'cm', min: 10, max: 300, en: 'Shoulders', ru: 'Плечи' },
  { id: 'biceps', unit: 'cm', min: 10, max: 300, en: 'Biceps', ru: 'Бицепс' },
  { id: 'glutes', unit: 'cm', min: 10, max: 300, en: 'Glutes', ru: 'Ягодицы' },
  { id: 'thigh', unit: 'cm', min: 10, max: 300, en: 'Thigh', ru: 'Бедро' },
  { id: 'calf', unit: 'cm', min: 10, max: 300, en: 'Calf', ru: 'Голень' },
] as const

export type BodyMetric = (typeof BODY_METRICS)[number]['id']
/** Measurements in centimetres, without weight and walking. */
export const MEASUREMENTS = BODY_METRICS.filter((m) => m.unit === 'cm')

/** Values of one day. Always kg, km and cm, whatever unit is shown. */
export type BodyDay = Partial<Record<BodyMetric, number>>
/** Body data by date (yyyy-mm-dd). */
export type BodyLog = Record<string, BodyDay>

export interface ProgramDay {
  planId: string
  /** Shown if the plan is deleted later. */
  planName: string
}

export interface ProgramWeek {
  focus?: string
  /** Body weight to reach by the end of the week. */
  weightKg?: number
  /** Total walking distance for the week. */
  walkKm?: number
}

export interface ProgramBreak {
  from: string
  to: string
  label: string
}

export interface Program {
  id: string
  name: string
  goal?: string
  startDate: string
  endDate: string
  /** Monday to Sunday. null is a rest day. */
  days: (ProgramDay | null)[]
  /** Weekly targets, first week first. Weeks run Monday to Sunday. */
  weeks: ProgramWeek[]
  breaks: ProgramBreak[]
  startWeightKg?: number
  targetWeightKg?: number
  /** Daily walking distance on training days and on rest days. */
  walkTrainingKm?: number
  walkRestKm?: number
  kcal?: number
  proteinG?: number
  fatG?: number
  carbsG?: number
}

/** One move of a warm-up or cool-down the person edited. It has a `base`, an `exerciseId` or a `name`. */
export interface RoutineMove {
  /** Id of a standard move (WARM_UP, COOL_DOWN), which keeps its translation and fits the workout's equipment. */
  base?: string
  exerciseId?: ExerciseId
  /** The person's own text. */
  name?: string
  /** Either reps or seconds. Neither means the standard amount of the base move. */
  reps?: number
  seconds?: number
  sides?: boolean
}

export const ROUTINE_IDS = ['warmup', 'cooldown'] as const
export type RoutineId = (typeof ROUTINE_IDS)[number]
export const MAX_ROUTINE_MOVES = 30
export const MAX_MOVE_NAME = 80
export const MAX_MOVE_REPS = 200
export const MAX_MOVE_SECONDS = 900

export type TrackingItem =
  | { kind: 'program'; id: string; updatedAt: number; value: Omit<Program, 'id'> | null }
  | { kind: 'body'; id: string; updatedAt: number; value: number | null }
  /** null means the standard list. */
  | { kind: 'routine'; id: RoutineId; updatedAt: number; value: { moves: RoutineMove[] } | null }

export const MAX_PROGRAM_DAYS = 371

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

export function isDateISO(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const num = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 100) / 100 : undefined

const whole = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max ? (v as number) : undefined)

/** Leaves out keys without a value. */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
}

function toProgramValue(v: unknown): Omit<Program, 'id'> | null {
  if (!isObj(v)) return null
  const name = text(v.name, 80)
  if (!name || !isDateISO(v.startDate) || !isDateISO(v.endDate) || v.startDate > v.endDate) return null
  const days = Array.isArray(v.days) ? v.days : []
  const weeks = Array.isArray(v.weeks) ? v.weeks.slice(0, 54) : []
  const breaks = Array.isArray(v.breaks) ? v.breaks.slice(0, 50) : []
  return defined({
    name,
    goal: text(v.goal, 300),
    startDate: v.startDate,
    endDate: v.endDate,
    days: Array.from({ length: 7 }, (_, i) => {
      const d: unknown = days[i]
      const planId = isObj(d) ? text(d.planId, 200) : undefined
      return planId ? { planId, planName: text((d as Obj).planName, 80) ?? '' } : null
    }),
    weeks: weeks.map((w) =>
      isObj(w)
        ? defined({ focus: text(w.focus, 200), weightKg: num(w.weightKg, 20, 400), walkKm: num(w.walkKm, 0, 1000) })
        : {},
    ),
    breaks: breaks.flatMap((b) =>
      isObj(b) && isDateISO(b.from) && isDateISO(b.to) && b.from <= b.to
        ? [{ from: b.from, to: b.to, label: text(b.label, 80) ?? '' }]
        : [],
    ),
    startWeightKg: num(v.startWeightKg, 20, 400),
    targetWeightKg: num(v.targetWeightKg, 20, 400),
    walkTrainingKm: num(v.walkTrainingKm, 0, 200),
    walkRestKm: num(v.walkRestKm, 0, 200),
    kcal: num(v.kcal, 0, 20_000),
    proteinG: num(v.proteinG, 0, 2_000),
    fatG: num(v.fatG, 0, 2_000),
    carbsG: num(v.carbsG, 0, 2_000),
  })
}

function toMove(v: unknown): RoutineMove | null {
  if (!isObj(v)) return null
  const base = text(v.base, 40)
  const exerciseId = !base && isExerciseId(v.exerciseId) ? v.exerciseId : undefined
  const name = !base && !exerciseId ? text(v.name, MAX_MOVE_NAME) : undefined
  if (!base && !exerciseId && !name) return null
  const seconds = whole(v.seconds, MAX_MOVE_SECONDS)
  const reps = seconds ? undefined : (whole(v.reps, MAX_MOVE_REPS) ?? (base ? undefined : 10))
  return defined({ base, exerciseId, name, reps, seconds, sides: (seconds || reps) && v.sides === true ? true : undefined })
}

function toRoutineValue(v: unknown): { moves: RoutineMove[] } | null {
  if (!isObj(v) || !Array.isArray(v.moves)) return null
  const moves = v.moves.slice(0, MAX_ROUTINE_MOVES).map(toMove).filter((m) => m !== null)
  return moves.length > 0 ? { moves } : null
}

function parseBodyId(id: string): { date: string; metric: (typeof BODY_METRICS)[number] } | null {
  const [date, name] = id.split('.')
  const metric = BODY_METRICS.find((m) => m.id === name)
  return metric && isDateISO(date) ? { date, metric } : null
}

function toItem(v: unknown): TrackingItem | null {
  if (!isObj(v) || typeof v.id !== 'string' || !v.id || typeof v.updatedAt !== 'number' || !Number.isFinite(v.updatedAt)) return null
  const { id, updatedAt } = v
  if (v.kind === 'program') {
    const value = v.value === null ? null : toProgramValue(v.value)
    return value || v.value === null ? { kind: 'program', id, updatedAt, value } : null
  }
  if (v.kind === 'routine') {
    const routine = ROUTINE_IDS.find((x) => x === id)
    const value = v.value === null ? null : toRoutineValue(v.value)
    return routine && (value || v.value === null) ? { kind: 'routine', id: routine, updatedAt, value } : null
  }
  if (v.kind === 'body') {
    const parsed = parseBodyId(id)
    if (!parsed) return null
    const value = v.value === null ? null : num(v.value, parsed.metric.min, parsed.metric.max)
    return value === undefined ? null : { kind: 'body', id, updatedAt, value }
  }
  return null
}

const keyOf = (x: TrackingItem) => `${x.kind}:${x.id}`

/** Keeps the newest version of each item. */
export function mergeTracking(a: TrackingItem[], b: TrackingItem[]): TrackingItem[] {
  const out = new Map(a.map((x) => [keyOf(x), x]))
  for (const x of b) {
    const cur = out.get(keyOf(x))
    if (!cur || x.updatedAt > cur.updatedAt) out.set(keyOf(x), x)
  }
  return [...out.values()]
}

export function cleanTracking(list: unknown): TrackingItem[] {
  if (!Array.isArray(list)) return []
  return mergeTracking([], list.map(toItem).filter((x) => x !== null))
}

/**
 * Gives saved items the time the server stored. The server moves times that are ahead of its own
 * clock back to [serverTime]. A copy that kept its later time would be sent again at every sync and
 * replace newer changes from other devices.
 */
export function settleTimes(current: TrackingItem[], sent: TrackingItem[], serverTime: number): TrackingItem[] {
  const times = new Map(sent.map((x) => [keyOf(x), x.updatedAt]))
  // An item changed again since it was sent has another time and is left alone.
  return current.map((x) => (x.updatedAt > serverTime && times.get(keyOf(x)) === x.updatedAt ? { ...x, updatedAt: serverTime } : x))
}

/** Takes over the server's time for items with the same value, in case the reply to a save was lost. */
export function adoptTimes(local: TrackingItem[], remote: TrackingItem[]): TrackingItem[] {
  const stored = new Map(remote.map((x) => [keyOf(x), x]))
  return local.map((x) => {
    const r = stored.get(keyOf(x))
    return r && r.updatedAt < x.updatedAt && JSON.stringify(r.value) === JSON.stringify(x.value) ? r : x
  })
}

/** Items the server doesn't have yet, or has in an older version. */
export function trackingToPush(local: TrackingItem[], remote: TrackingItem[]): TrackingItem[] {
  const times = new Map(remote.map((x) => [keyOf(x), x.updatedAt]))
  return local.filter((x) => x.updatedAt > (times.get(keyOf(x)) ?? -Infinity))
}

/** The same items marked as changed after both the stored version and [now]. */
export function stamp(current: TrackingItem[], changes: Omit<TrackingItem, 'updatedAt'>[], now: number): TrackingItem[] {
  const times = new Map(current.map((x) => [keyOf(x), x.updatedAt]))
  return changes.map((c) => {
    const item = { ...c, updatedAt: now } as TrackingItem
    return { ...item, updatedAt: Math.max(now, (times.get(keyOf(item)) ?? 0) + 1) }
  })
}

/** Programs, newest start date first. */
export function programsOf(items: TrackingItem[]): Program[] {
  return items
    .flatMap((x) => (x.kind === 'program' && x.value ? [{ ...x.value, id: x.id }] : []))
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || a.name.localeCompare(b.name))
}

export function bodyLogOf(items: TrackingItem[]): BodyLog {
  const out: BodyLog = {}
  for (const x of items) {
    if (x.kind !== 'body' || x.value === null) continue
    const parsed = parseBodyId(x.id)
    if (parsed) (out[parsed.date] ??= {})[parsed.metric.id] = x.value
  }
  return out
}

/** The warm-up and cool-down the person edited. A missing one is the standard list. */
export function routinesOf(items: TrackingItem[]): Partial<Record<RoutineId, RoutineMove[]>> {
  const out: Partial<Record<RoutineId, RoutineMove[]>> = {}
  for (const x of items) if (x.kind === 'routine' && x.value) out[x.id] = x.value.moves
  return out
}
