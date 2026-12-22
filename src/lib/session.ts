import { getAnyExercise } from '../data/catalog'
import { WORKOUTS, toBlocks } from '../data/program'
import type { Slot } from '../data/program'
import { carriedSets, isRecoverWeek, lastLogFor, resolveExercise, setsFor, weekInfo } from './progress'
import type { CustomPlan, ExerciseLog, Session, SessionKind, Settings, WorkoutId } from './types'

export type Stage = 'safety' | 'warmup' | 'main' | 'cooldown' | 'finish'

export interface Step {
  /** Index into ActiveSession.exercises */
  ex: number
  set: number
}

export interface RestState {
  endsAt: number
  total: number
  /** Remaining ms when paused, else null. */
  pausedRemaining: number | null
}

export interface ActiveSession {
  id: string
  workout: SessionKind
  planId?: string
  planName?: string
  week: number
  startedAt: number
  pausedAt: number | null
  pausedMs: number
  stage: Stage
  warmup: boolean[]
  cooldown: boolean[]
  slots: Slot[]
  exercises: ExerciseLog[]
  queue: Step[]
  cursor: number
  rest: RestState | null
  /** Rest time typed during the workout, in seconds. Replaces the planned rests that follow. */
  customRest?: number
  effort?: number
  notes?: string
}

/** Limits for a typed rest time. 0 (superset) is a separate choice, not a time. */
export const MIN_REST = 10
export const MAX_REST = 600

/** Seconds to rest after a set. 0 = superset, which a typed time must not break up. */
export function restAfter(slotRest: number, restOffset: number, customRest?: number): number {
  if (slotRest <= 0) return 0
  return customRest ?? Math.max(MIN_REST, slotRest + restOffset)
}

/** Uses a typed time for the running rest, counted from now, and for the rests after it. */
export function setCustomRest(s: ActiveSession, seconds: number, now: number) {
  s.customRest = seconds
  if (!s.rest) return
  s.rest.total = seconds
  if (s.rest.pausedRemaining !== null) s.rest.pausedRemaining = seconds * 1000
  else s.rest.endsAt = now + seconds * 1000
}

export function buildQueue(slots: Slot[], exercises: ExerciseLog[]): Step[] {
  const queue: Step[] = []
  let i = 0
  for (const block of toBlocks(slots)) {
    const idx = block.map(() => i++)
    const rounds = Math.max(...idx.map((k) => exercises[k].sets.length))
    for (let r = 0; r < rounds; r++) {
      for (const k of idx) if (r < exercises[k].sets.length) queue.push({ ex: k, set: r })
    }
  }
  return queue
}

export function createSession(
  workout: WorkoutId,
  sessions: Session[],
  settings: Settings,
  warmupLen: number,
  cooldownLen: number,
): ActiveSession {
  const info = weekInfo(settings.programStart)
  const slots = WORKOUTS[workout].slots
  const exercises: ExerciseLog[] = slots.map((slot) => {
    const exerciseId = resolveExercise(workout, slot, settings)
    const n = setsFor(slot, info.phase.id)
    // Base suggestions on the last normal (non-Recover) session, so Recover-week bands
    // don't compound session after session or carry over into the next cycle.
    const last = lastLogFor(sessions, exerciseId, { skipRecover: true }) ?? lastLogFor(sessions, exerciseId)
    const lastWasRecover = !!last && isRecoverWeek(last.session.week)
    const ex = getAnyExercise(exerciseId)
    // Recover week: suggest one band lighter than in normal training (once, not per session).
    const lighter = info.phase.id === 'recover' && !lastWasRecover
    return {
      slotId: slot.label,
      exerciseId,
      sets: Array.from({ length: n }, (_, k) => {
        const prev = last?.log.sets[Math.min(k, last.log.sets.length - 1)]
        let band = prev?.band ?? ex.band
        if (lighter && prev) band = Math.max(0, band - 1) as typeof band
        return {
          reps: prev?.reps ?? slot.repMin,
          band,
          ...(prev?.weight ? { weight: prev.weight, weightUnit: prev.weightUnit ?? settings.weightUnit } : {}),
          done: false,
        }
      }),
    }
  })
  return {
    id: crypto.randomUUID(),
    workout,
    week: info.week,
    startedAt: Date.now(),
    pausedAt: null,
    pausedMs: 0,
    stage: settings.showSafetyCheck ? 'safety' : 'warmup',
    warmup: Array(warmupLen).fill(false),
    cooldown: Array(cooldownLen).fill(false),
    slots,
    exercises,
    queue: buildQueue(slots, exercises),
    cursor: 0,
    rest: null,
  }
}

export function createCustomSession(
  plan: CustomPlan,
  sessions: Session[],
  settings: Settings,
  warmupLen: number,
  cooldownLen: number,
): ActiveSession {
  const info = weekInfo(settings.programStart)
  const slots: Slot[] = plan.items.map((item, i) => {
    const ex = getAnyExercise(item.exerciseId)
    return {
      label: String(i + 1),
      exerciseId: item.exerciseId,
      target: ex.group,
      minSets: item.sets,
      maxSets: item.sets,
      repMin: item.repMin,
      repMax: item.repMax,
      ...(item.timed ? { timed: true } : {}),
      per: item.per,
      rest: item.rest,
    }
  })
  const exercises: ExerciseLog[] = slots.map((slot, idx) => {
    const item = plan.items[idx]
    const last = lastLogFor(sessions, slot.exerciseId, { skipRecover: true }) ?? lastLogFor(sessions, slot.exerciseId)
    const ex = getAnyExercise(slot.exerciseId)
    const carried = carriedSets(sessions, plan, idx)
    return {
      slotId: slot.label,
      exerciseId: slot.exerciseId,
      ...(slot.timed ? { timed: true } : {}),
      sets: Array.from({ length: slot.maxSets }, (_, k) => {
        if (carried) {
          const { reps, loadType, band, weight, weightUnit } = carried[Math.min(k, carried.length - 1)]
          return {
            reps,
            ...(loadType ? { loadType } : {}),
            band,
            ...(weight ? { weight, weightUnit: weightUnit ?? settings.weightUnit } : {}),
            done: false,
          }
        }
        const prev = last?.log.sets[Math.min(k, last.log.sets.length - 1)]
        const inferredLoadType =
          item.loadType ??
          prev?.loadType ??
          (prev?.weight ? 'weight' : !ex.isCore && ex.equipmentSlug === 'bodyweight' ? 'bodyweight' : 'band')
        const useWeight = inferredLoadType === 'weight'
        const weight = useWeight ? (item.weight ?? prev?.weight) : undefined
        const weightUnit = item.weightUnit ?? prev?.weightUnit ?? settings.weightUnit
        const band = item.band ?? prev?.band ?? ex.band
        return {
          reps: prev?.reps ?? slot.repMin,
          ...(inferredLoadType === 'bodyweight' ? { loadType: 'bodyweight' as const } : {}),
          band,
          ...(weight ? { weight, weightUnit } : {}),
          done: false,
        }
      }),
    }
  })
  return {
    id: crypto.randomUUID(),
    workout: 'Custom',
    planId: plan.id,
    planName: plan.name,
    week: info.week,
    startedAt: Date.now(),
    pausedAt: null,
    pausedMs: 0,
    stage: settings.showSafetyCheck ? 'safety' : 'warmup',
    warmup: Array(warmupLen).fill(false),
    cooldown: Array(cooldownLen).fill(false),
    slots,
    exercises,
    queue: buildQueue(slots, exercises),
    cursor: 0,
    rest: null,
  }
}

export function elapsedMs(s: ActiveSession, now: number): number {
  const end = s.pausedAt ?? now
  return Math.max(0, end - s.startedAt - s.pausedMs)
}

export function toSession(s: ActiveSession, now: number, effort = s.effort, notes = s.notes): Session {
  return {
    id: s.id,
    workout: s.workout,
    ...(s.planId ? { planId: s.planId } : {}),
    ...(s.planName ? { planName: s.planName } : {}),
    startedAt: s.startedAt,
    endedAt: now,
    durationSec: Math.round(elapsedMs(s, now) / 1000),
    week: s.week,
    warmupDone: s.warmup.some(Boolean),
    cooldownDone: s.cooldown.some(Boolean),
    exercises: s.exercises,
    effort,
    notes: notes?.trim() || undefined,
  }
}

/** First step at or after `from` that is not done yet; -1 when everything is done. */
export function nextOpenStep(s: Pick<ActiveSession, 'queue' | 'exercises'>, from: number): number {
  for (let i = from; i < s.queue.length; i++) {
    const st = s.queue[i]
    if (!s.exercises[st.ex].sets[st.set].done) return i
  }
  for (let i = 0; i < from && i < s.queue.length; i++) {
    const st = s.queue[i]
    if (!s.exercises[st.ex].sets[st.set].done) return i
  }
  return -1
}
