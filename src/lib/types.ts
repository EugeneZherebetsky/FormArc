/** 0 Light · 1 Light–Medium · 2 Medium · 3 Medium–Heavy · 4 Heavy · 5 Doubled / extra heavy */
export type BandLevel = 0 | 1 | 2 | 3 | 4 | 5
export type WeightUnit = 'kg' | 'lb'
export type LoadType = 'band' | 'weight' | 'bodyweight'

export const MAX_CUSTOM_PLANS = 10

export const BAND_LEVELS: { level: BandLevel; label: string; short: string }[] = [
  { level: 0, label: 'Light', short: 'L' },
  { level: 1, label: 'Light–Medium', short: 'L–M' },
  { level: 2, label: 'Medium', short: 'M' },
  { level: 3, label: 'Medium–Heavy', short: 'M–H' },
  { level: 4, label: 'Heavy', short: 'H' },
  { level: 5, label: 'Doubled', short: '2×' },
]

export function bandLabel(b: number): string {
  return BAND_LEVELS[b]?.label ?? '—'
}

export function formatLoad(set: Pick<SetLog, 'loadType' | 'band' | 'weight' | 'weightUnit'>): string {
  if (set.loadType === 'bodyweight') return 'Bodyweight'
  if (typeof set.weight === 'number' && Number.isFinite(set.weight) && set.weight > 0) {
    const num = Number.isInteger(set.weight) ? String(set.weight) : set.weight.toFixed(1).replace(/\.0$/, '')
    return `${num} ${set.weightUnit ?? 'kg'}`
  }
  return bandLabel(set.band)
}

const KG_TO_LB = 2.2046226218

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value
  const raw = from === 'kg' ? value * KG_TO_LB : value / KG_TO_LB
  return Math.max(0.5, Math.min(1000, Math.round(raw * 2) / 2))
}

export type WorkoutId = 'A' | 'B'
export type SessionKind = WorkoutId | 'Custom'

export interface SetLog {
  reps: number
  loadType?: LoadType
  band: BandLevel
  /** Optional free-weight load (when using dumbbells/weights instead of a band). */
  weight?: number
  weightUnit?: WeightUnit
  done: boolean
}

export type ExerciseId = number | string

export interface ExerciseLog {
  slotId: string
  exerciseId: ExerciseId
  /** When true, SetLog.reps stores hold duration in seconds instead of repetitions. */
  timed?: boolean
  sets: SetLog[]
}

export interface CustomPlanItem {
  exerciseId: ExerciseId
  sets: number
  repMin: number
  repMax: number
  /** When true, repMin/repMax represent hold duration in seconds instead of repetitions. */
  timed?: boolean
  per: '' | 'side' | 'leg'
  /** Rest in seconds (0 = superset straight into next exercise). */
  rest: number
  /** Preferred load mode for this exercise in the plan. */
  loadType?: LoadType
  band?: BandLevel
  weight?: number
  weightUnit?: WeightUnit
}

export interface CustomPlan {
  id: string
  name: string
  notes?: string
  items: CustomPlanItem[]
  createdAt: number
  updatedAt: number
}

export interface Session {
  id: string
  workout: SessionKind
  planId?: string
  planName?: string
  startedAt: number
  endedAt: number
  /** Active training time in seconds, excluding pauses. */
  durationSec: number
  /** Program week the session was done in (1-based, absolute). */
  week: number
  warmupDone: boolean
  cooldownDone: boolean
  exercises: ExerciseLog[]
  /** Perceived effort 1–10. */
  effort?: number
  notes?: string
}

export type Language = 'en' | 'ru'
export type Theme = 'light' | 'dark' | 'system'

export interface ScheduledWorkout {
  /** Local ISO calendar date (yyyy-mm-dd). */
  date: string
  kind: SessionKind
  /** Custom plan id when kind === 'Custom'. */
  planId?: string
  /** Display name fallback when kind === 'Custom'. */
  planName?: string
  /** Optional note (e.g. time of day or focus). */
  note?: string
}

export interface Settings {
  /** ISO date (yyyy-mm-dd) of week 1, day 1. */
  programStart: string | null
  hasDoorAnchor: boolean
  sound: boolean
  vibration: boolean
  keepAwake: boolean
  /** Seconds added to (or removed from) every prescribed rest. */
  restOffset: number
  /** Preferred unit when logging free weights. */
  weightUnit: WeightUnit
  /** UI language. */
  lang: Language
  /** Color theme preference. */
  theme: Theme
  /** slotKey (e.g. "A-2") → exercise id chosen from the swap-ins. */
  swaps: Record<string, ExerciseId>
  /** Planned workouts keyed by local calendar date (yyyy-mm-dd). */
  schedule: Record<string, ScheduledWorkout>
  /** User's IANA time zone (e.g. "America/Los_Angeles", "Europe/Budapest") for calendar-date matching. */
  timeZone?: string
  showSafetyCheck: boolean
  /** When the settings were last changed (ms). Sync keeps the newer copy. */
  updatedAt?: number
}

export const DEFAULT_SETTINGS: Settings = {
  programStart: null,
  hasDoorAnchor: true,
  sound: true,
  vibration: true,
  keepAwake: true,
  restOffset: 0,
  weightUnit: 'kg',
  lang: 'en',
  theme: 'system',
  swaps: {},
  schedule: {},
  showSafetyCheck: true,
}

export interface AuthUser {
  id: string
  username: string
  displayName: string
  email?: string
  hasGoogle?: boolean
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'unauthorized' | 'unconfigured' | 'error'
