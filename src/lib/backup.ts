import { EXERCISES } from '../data/exercises'
import { DEFAULT_SETTINGS, MAX_CUSTOM_PLANS } from './types'
import { cleanTracking } from './tracking'
import type { TrackingItem } from './tracking'
import type { BandLevel, CustomPlan, CustomPlanItem, ExerciseId, ExerciseLog, Session, SetLog, Settings } from './types'

const EXERCISE_IDS = new Set(EXERCISES.map((e) => e.id))
const isExerciseId = (v: unknown): v is ExerciseId =>
  (typeof v === 'number' && EXERCISE_IDS.has(v)) || (typeof v === 'string' && /^[0-9a-zA-Z_-]{1,80}$/.test(v))

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

/** A real yyyy-mm-dd date: rejects values like 2026-13-01 that Date would silently roll over. */
function isCalendarDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

function toSet(v: unknown): SetLog | null {
  if (!isObj(v) || !isInt(v.reps, 0, 1000) || !isInt(v.band, 0, 5) || typeof v.done !== 'boolean') return null
  const loadType =
    v.loadType === 'weight' || v.loadType === 'band' || v.loadType === 'bodyweight' ? v.loadType : undefined
  const weight =
    loadType !== 'bodyweight' && isNum(v.weight) && v.weight > 0 && v.weight <= 1000
      ? Math.round(v.weight * 10) / 10
      : undefined
  const weightUnit = v.weightUnit === 'kg' || v.weightUnit === 'lb' ? v.weightUnit : undefined
  return {
    reps: v.reps,
    ...(loadType ? { loadType } : {}),
    band: v.band as BandLevel,
    ...(weight !== undefined ? { weight, weightUnit: weightUnit ?? 'kg' } : {}),
    done: v.done,
  }
}

function toExerciseLog(v: unknown): ExerciseLog | null {
  if (!isObj(v) || typeof v.slotId !== 'string' || !isExerciseId(v.exerciseId) || !Array.isArray(v.sets)) return null
  const sets = v.sets.map(toSet)
  if (!sets.length || sets.some((s) => s === null)) return null
  return {
    slotId: v.slotId,
    exerciseId: v.exerciseId,
    ...(v.timed === true ? { timed: true } : {}),
    sets: sets as SetLog[],
  }
}

function toPlanItem(v: unknown): CustomPlanItem | null {
  if (!isObj(v) || !isExerciseId(v.exerciseId)) return null
  if (!isInt(v.sets, 1, 10) || !isInt(v.repMin, 1, 600) || !isInt(v.repMax, 1, 600) || !isInt(v.rest, 0, 600)) return null
  const per = v.per === 'side' || v.per === 'leg' ? v.per : ''
  const loadType =
    v.loadType === 'weight' || v.loadType === 'band' || v.loadType === 'bodyweight' ? v.loadType : undefined
  const band = isInt(v.band, 0, 5) ? (v.band as BandLevel) : undefined
  const weight =
    loadType !== 'bodyweight' && isNum(v.weight) && v.weight > 0 && v.weight <= 1000
      ? Math.round(v.weight * 10) / 10
      : undefined
  const weightUnit = v.weightUnit === 'kg' || v.weightUnit === 'lb' ? v.weightUnit : undefined
  return {
    exerciseId: v.exerciseId,
    sets: v.sets,
    repMin: v.repMin,
    repMax: Math.max(v.repMin, v.repMax),
    ...(v.timed === true ? { timed: true } : {}),
    per,
    rest: v.rest,
    ...(loadType ? { loadType } : {}),
    ...(band !== undefined ? { band } : {}),
    ...(weight !== undefined ? { weight, weightUnit: weightUnit ?? 'kg' } : {}),
  }
}

export function toCustomPlan(v: unknown): CustomPlan | null {
  if (!isObj(v)) return null
  if (typeof v.id !== 'string' || !v.id || typeof v.name !== 'string' || !v.name.trim()) return null
  if (!Array.isArray(v.items) || v.items.length === 0) return null
  const items = v.items.map(toPlanItem)
  if (items.some((x) => x === null)) return null
  const createdAt = isNum(v.createdAt) ? v.createdAt : Date.now()
  const updatedAt = isNum(v.updatedAt) ? v.updatedAt : createdAt
  return {
    id: v.id,
    name: v.name.trim(),
    notes: typeof v.notes === 'string' && v.notes.trim() ? v.notes.trim() : undefined,
    items: items as CustomPlanItem[],
    createdAt,
    updatedAt,
  }
}

export function cleanPlans(list: unknown): CustomPlan[] {
  if (!Array.isArray(list)) return []
  const byId = new Map<string, CustomPlan>()
  for (const item of list) {
    const p = toCustomPlan(item)
    if (p) byId.set(p.id, p)
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CUSTOM_PLANS)
}

/** Returns a clean Session, or null when the value is not a valid saved workout. */
export function toSession(v: unknown): Session | null {
  if (!isObj(v)) return null
  const { id, workout, planId, planName, startedAt, endedAt, durationSec, week, effort, notes } = v
  if (typeof id !== 'string' || !id || (workout !== 'A' && workout !== 'B' && workout !== 'Custom')) return null
  if (!isNum(startedAt) || !isNum(endedAt) || !isNum(durationSec) || durationSec < 0 || !isInt(week, 1, 10_000)) return null
  if (!Array.isArray(v.exercises) || v.exercises.length === 0) return null
  const exercises = v.exercises.map(toExerciseLog)
  if (exercises.some((e) => e === null)) return null
  return {
    id,
    workout,
    ...(typeof planId === 'string' && planId ? { planId } : {}),
    ...(typeof planName === 'string' && planName.trim() ? { planName: planName.trim() } : {}),
    startedAt,
    endedAt,
    durationSec,
    week,
    warmupDone: v.warmupDone === true,
    cooldownDone: v.cooldownDone === true,
    exercises: exercises as ExerciseLog[],
    effort: isInt(effort, 1, 10) ? effort : undefined,
    notes: typeof notes === 'string' && notes.trim() ? notes : undefined,
  }
}

/** Keeps only valid sessions (deduplicated by id), sorted oldest first. */
export function cleanSessions(list: unknown): { sessions: Session[]; dropped: number } {
  if (!Array.isArray(list)) return { sessions: [], dropped: 0 }
  const byId = new Map<string, Session>()
  let dropped = 0
  for (const item of list) {
    const s = toSession(item)
    if (s) byId.set(s.id, s)
    else dropped++
  }
  return { sessions: [...byId.values()].sort((a, b) => a.startedAt - b.startedAt), dropped }
}

/** Merges known, well-typed fields over the defaults; anything else is ignored. */
export function cleanSettings(v: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS, swaps: {}, schedule: {} }
  if (!isObj(v)) return out
  if (v.programStart === null || isCalendarDate(v.programStart)) out.programStart = v.programStart
  for (const k of ['hasDoorAnchor', 'sound', 'vibration', 'keepAwake', 'showSafetyCheck'] as const) {
    if (typeof v[k] === 'boolean') out[k] = v[k]
  }
  if (isInt(v.restOffset, -60, 120)) out.restOffset = v.restOffset
  if (v.weightUnit === 'kg' || v.weightUnit === 'lb') out.weightUnit = v.weightUnit
  if (v.lang === 'en' || v.lang === 'ru') out.lang = v.lang
  if (v.theme === 'light' || v.theme === 'dark' || v.theme === 'system') out.theme = v.theme
  if (isObj(v.swaps)) {
    for (const [key, id] of Object.entries(v.swaps)) if (isExerciseId(id)) out.swaps[key] = id
  }
  if (isObj(v.schedule)) {
    for (const [dateKey, raw] of Object.entries(v.schedule)) {
      if (!isCalendarDate(dateKey) || !isObj(raw)) continue
      const kind = raw.kind
      if (kind !== 'A' && kind !== 'B' && kind !== 'Custom') continue
      const planId = typeof raw.planId === 'string' && raw.planId.trim() ? raw.planId.trim() : undefined
      const planName = typeof raw.planName === 'string' && raw.planName.trim() ? raw.planName.trim().slice(0, 80) : undefined
      if (kind === 'Custom' && !planId && !planName) continue
      const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 120) : undefined
      out.schedule[dateKey] = {
        date: dateKey,
        kind,
        ...(planId ? { planId } : {}),
        ...(planName ? { planName } : {}),
        ...(note ? { note } : {}),
      }
    }
  }
  if (isNum(v.updatedAt) && v.updatedAt > 0) out.updatedAt = v.updatedAt
  if (typeof v.timeZone === 'string' && v.timeZone.trim()) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: v.timeZone.trim() })
      out.timeZone = v.timeZone.trim()
    } catch {
      // Ignore invalid IANA time zone.
    }
  }
  return out
}

/** Validates a parsed backup file. Throws a user-facing message when it is not usable. */
export function parseBackup(data: unknown): {
  settings: Settings | null
  sessions: Session[]
  customPlans: CustomPlan[]
  tracking: TrackingItem[]
  dropped: number
} {
  if (!isObj(data) || !Array.isArray(data.sessions)) throw new Error('This file does not look like a FormArc backup.')
  const { sessions, dropped } = cleanSessions(data.sessions)
  if (data.sessions.length > 0 && sessions.length === 0) throw new Error('None of the workouts in this backup could be read.')
  const customPlans = cleanPlans(data.customPlans)
  return {
    settings: data.settings === undefined ? null : cleanSettings(data.settings),
    sessions,
    customPlans,
    tracking: cleanTracking(data.tracking).filter((x) => x.value !== null),
    dropped,
  }
}
