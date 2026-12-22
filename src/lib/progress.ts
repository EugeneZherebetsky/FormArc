import { canonicalExerciseId } from '../data/catalog'
import { getExercise } from '../data/exercises'
import { PHASES, WORKOUTS, slotKey, toBlocks } from '../data/program'
import type { Phase, PhaseId, Slot } from '../data/program'
import type { CustomPlan, CustomPlanItem, ExerciseId, ExerciseLog, Session, SetLog, Settings, WorkoutId } from './types'

const DAY = 86_400_000

export function todayISO(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Monday 00:00 of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (x.getDay() + 6) % 7
  x.setDate(x.getDate() - dow)
  return x
}

export interface WeekInfo {
  /** Absolute week since program start (1-based). */
  week: number
  /** Week inside the 8-week plan (1–8). After week 8 the plan restarts at week 3. */
  planWeek: number
  cycle: number
  phase: Phase
}

export function phaseForPlanWeek(planWeek: number): PhaseId {
  if (planWeek <= 2) return 'learn'
  if (planWeek <= 6) return 'build'
  if (planWeek === 7) return 'push'
  return 'recover'
}

export function weekInfo(programStart: string | null, at = new Date()): WeekInfo {
  if (!programStart) return { week: 1, planWeek: 1, cycle: 1, phase: PHASES.learn }
  const start = parseISO(programStart)
  // Rounded because the day the clocks change is 23 or 25 hours long.
  const days = Math.round((startOfDay(at).getTime() - start.getTime()) / DAY)
  const week = Math.max(1, Math.floor(days / 7) + 1)
  const { planWeek, cycle } = planWeekFor(week)
  return { week, planWeek, cycle, phase: PHASES[phaseForPlanWeek(planWeek)] }
}

/** Maps an absolute program week to its week inside the 8-week plan. Weeks 3–8 repeat after week 8. */
export function planWeekFor(week: number): { planWeek: number; cycle: number } {
  if (week <= 8) return { planWeek: Math.max(1, week), cycle: 1 }
  const k = week - 9
  return { planWeek: (k % 6) + 3, cycle: Math.floor(k / 6) + 2 }
}

/** True when an absolute program week is a Recover (deload) week. */
export function isRecoverWeek(week: number): boolean {
  return phaseForPlanWeek(planWeekFor(week).planWeek) === 'recover'
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export function setsFor(slot: Slot, phase: PhaseId): number {
  if (phase === 'learn' || phase === 'recover') return Math.min(2, slot.maxSets)
  return slot.maxSets
}

/** Exercise actually performed in a slot, honoring swaps and the door-anchor setting. */
export function resolveExercise(workout: WorkoutId, slot: Slot, settings: Settings): ExerciseId {
  const chosen = settings.swaps[slotKey(workout, slot)]
  const chosenCanon = chosen !== undefined ? canonicalExerciseId(chosen) : undefined
  let id: ExerciseId =
    chosenCanon !== undefined && slot.swaps?.some((s) => canonicalExerciseId(s) === chosenCanon)
      ? chosenCanon
      : canonicalExerciseId(slot.exerciseId)
  if (!settings.hasDoorAnchor && id === 9) id = 'band-pull-apart'
  return id
}

export function anchorNote(exerciseId: ExerciseId, settings: Settings): string | null {
  if (settings.hasDoorAnchor) return null
  const canon = canonicalExerciseId(exerciseId)
  if (canon === 'banded-pallof-press') return 'No anchor: loop the band around a sturdy post or a heavy table leg.'
  if (canon === 24) return 'No anchor: do it without the band.'
  return null
}

export function nextWorkout(sessions: Session[]): WorkoutId {
  for (let i = sessions.length - 1; i >= 0; i--) {
    const w = sessions[i].workout
    if (w === 'A' || w === 'B') return w === 'A' ? 'B' : 'A'
  }
  return 'A'
}

export function lastLogFor(
  sessions: Session[],
  exerciseId: ExerciseId,
  opts: { skipRecover?: boolean } = {},
): { log: ExerciseLog; session: Session } | null {
  const target = canonicalExerciseId(exerciseId)
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i]
    if (opts.skipRecover && isRecoverWeek(s.week)) continue
    const log = s.exercises.find((e) => canonicalExerciseId(e.exerciseId) === target && e.sets.some((x) => x.done))
    if (log) return { log, session: s }
  }
  return null
}

/**
 * The finished sets of a plan's exercise from the last workout with that plan, when their load is newer
 * than the plan itself. A plan edited since then sets the load again. Recover weeks use lighter loads and
 * don't count. Other plans don't count either: the same exercise can be heavy in one and light in another.
 */
export function carriedSets(sessions: Session[], plan: Pick<CustomPlan, 'id' | 'items' | 'updatedAt'>, index: number): SetLog[] | null {
  const target = canonicalExerciseId(plan.items[index].exerciseId)
  const isTarget = (e: { exerciseId: ExerciseId }) => canonicalExerciseId(e.exerciseId) === target
  // A plan can hold the same exercise more than once, each with its own load.
  const nth = plan.items.slice(0, index).filter(isTarget).length
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i]
    if (s.planId !== plan.id || s.endedAt < plan.updatedAt || isRecoverWeek(s.week)) continue
    const done = s.exercises.filter(isTarget)[nth]?.sets.filter((x) => x.done) ?? []
    if (done.length > 0) return done
  }
  return null
}

/**
 * The plan with the loads its next workout starts with. The editor and backups use it, so that saving a
 * plan for another reason doesn't bring back old loads.
 */
export function withCarriedLoads(plan: CustomPlan, sessions: Session[]): CustomPlan {
  return {
    ...plan,
    items: plan.items.map((item, i) => {
      const set = carriedSets(sessions, plan, i)?.at(-1)
      if (!set) return item
      const { loadType: _type, band: _band, weight: _weight, weightUnit: _unit, ...rest } = item
      if (set.loadType === 'bodyweight') return { ...rest, loadType: 'bodyweight' }
      if (set.weight) return { ...rest, loadType: 'weight', band: set.band, weight: set.weight, weightUnit: set.weightUnit ?? 'kg' }
      // The Android app can log 0 kg, which arrives here as weight mode without a weight.
      if (set.loadType === 'weight') return { ...rest, loadType: 'weight', band: set.band }
      return { ...rest, loadType: 'band', band: set.band }
    }),
  }
}

export function historyFor(sessions: Session[], exerciseId: ExerciseId) {
  const target = canonicalExerciseId(exerciseId)
  const points: { at: number; totalReps: number; bestReps: number; band: number; sets: number }[] = []
  for (const s of sessions) {
    for (const e of s.exercises) {
      if (canonicalExerciseId(e.exerciseId) !== target) continue
      const done = e.sets.filter((x) => x.done)
      if (!done.length) continue
      points.push({
        at: s.startedAt,
        totalReps: done.reduce((a, x) => a + x.reps, 0),
        bestReps: Math.max(...done.map((x) => x.reps)),
        band: Math.max(...done.map((x) => x.band)),
        sets: done.length,
      })
    }
  }
  return points
}

/** The guide: "Once you hit the top of the rep range on every set, make it harder." */
export function hitTopOfRange(log: ExerciseLog, repMax: number): boolean {
  if (log.timed) return false
  const done = log.sets.filter((s) => s.done)
  return done.length >= 2 && done.length === log.sets.length && done.every((s) => s.reps >= repMax)
}

export interface ProgressHint {
  exerciseId: ExerciseId
  planName: string
}

/** Exercises in the user's plans that were done at the top of the rep range last time. */
export function progressHints(sessions: Session[], customPlans: CustomPlan[]): ProgressHint[] {
  const out: ProgressHint[] = []
  const seen = new Set<ExerciseId>()
  for (const plan of customPlans) {
    for (const item of plan.items) {
      const id = canonicalExerciseId(item.exerciseId)
      if (seen.has(id)) continue
      seen.add(id)
      const last = lastLogFor(sessions, id)
      if (last && last.log.sets.length >= item.sets && hitTopOfRange(last.log, item.repMax)) {
        out.push({ exerciseId: id, planName: plan.name })
      }
    }
  }
  return out
}

export function sessionsInWeek(sessions: Session[], weekStart: Date): Session[] {
  const a = weekStart.getTime()
  const b = addDays(weekStart, 7).getTime()
  return sessions.filter((s) => s.startedAt >= a && s.startedAt < b)
}

/** Consecutive weeks (ending this week or last week) with at least `goal` sessions. */
export function weekStreak(sessions: Session[], goal = 3, now = new Date()): number {
  let wk = startOfWeek(now)
  let streak = 0
  if (sessionsInWeek(sessions, wk).length < goal) wk = addDays(wk, -7)
  while (sessionsInWeek(sessions, wk).length >= goal) {
    streak++
    wk = addDays(wk, -7)
  }
  return streak
}

export function totalReps(s: Session): number {
  return s.exercises.reduce(
    (a, e) => (e.timed ? a : a + e.sets.filter((x) => x.done).reduce((b, x) => b + x.reps, 0)),
    0,
  )
}

export function doneSets(s: Session): number {
  return s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0)
}

export function estimateMinutes(workout: WorkoutId, phase: PhaseId): number {
  // ~45 s per set + prescribed rest + 10 min warm-up/cool-down.
  let sec = 0
  for (const block of toBlocks(WORKOUTS[workout].slots)) {
    const sets = Math.max(...block.map((s) => setsFor(s, phase)))
    for (const s of block) sec += sets * (45 + s.rest)
  }
  return Math.round(sec / 60 + 10)
}

/** About 3.5 s per rep (or the hold time), doubled per side, plus rest and 10 min warm-up/cool-down. */
export function estimateCustomMinutes(
  items: Pick<CustomPlanItem, 'sets' | 'repMin' | 'repMax' | 'rest' | 'per' | 'timed'>[],
): number {
  if (items.length === 0) return 0
  let sec = 10 * 60
  for (const item of items) {
    const reps = (item.repMin + item.repMax) / 2
    const work = reps * (item.timed ? 1 : 3.5) * (item.per ? 2 : 1)
    sec += Math.round(item.sets * (work + item.rest))
  }
  return Math.max(5, Math.round(sec / 60))
}

export function exerciseName(id: number): string {
  return getExercise(id).name
}
