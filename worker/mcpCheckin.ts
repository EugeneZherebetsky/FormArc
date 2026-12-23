// The weekly check-in: one week of training next to the week before it, and what the next week could change.
import { breakOn, daysBetween, plannedDates, walkTarget, weeksBetween, weightTarget } from '../src/lib/programs'
import { isRecoverWeek, parseISO, startOfWeek, startingSets, weekInfo } from '../src/lib/progress'
import { sessionProgression } from '../src/lib/progression'
import type { Load } from '../src/lib/progression'
import { addDaysISO, dateToISO } from '../src/lib/schedule'
import type { BodyLog, BodyMetric, Program } from '../src/lib/tracking'
import type { CustomPlan, ExerciseId, ExerciseLog, ScheduledWorkout, Session, WeightUnit } from '../src/lib/types'

export interface CheckinSource {
  today: string
  /** Any date of the week to look at. null for the last week that has ended, counting a Sunday as the end. */
  weekOf: string | null
  /** Finished workouts, oldest first, each with its date in the person's time zone. */
  sessions: (Session & { date: string })[]
  plans: CustomPlan[]
  programs: Program[]
  body: BodyLog
  schedule: ScheduledWorkout[]
  /** Start of the app's own 8-week cycle, which has lighter Recover weeks. */
  cycleStart: string | null
  weightUnit: WeightUnit
  isBodyweight: (id: ExerciseId) => boolean
  nameOf: (id: ExerciseId) => string
  bodyPartOf: (id: ExerciseId) => string | null
  formatLoad: (load: Load) => string
}

const round1 = (n: number) => Math.round(n * 10) / 10
const average = (values: number[]) => (values.length ? round1(values.reduce((a, b) => a + b, 0) / values.length) : null)
const weekFrom = (monday: string) => ({ from: monday, to: addDaysISO(parseISO(monday), 6) })
const doneSets = (e: ExerciseLog) => e.sets.filter((s) => s.done)
const label = (s: Pick<Session, 'planName' | 'workout'>) => s.planName ?? `Workout ${s.workout}`

const cycleWeek = (src: CheckinSource, date: string) => weekInfo(src.cycleStart, parseISO(date)).week
const inRecover = (src: CheckinSource, date: string) => isRecoverWeek(cycleWeek(src, date))

function checkedWeek(today: string, weekOf: string | null) {
  if (weekOf) return weekFrom(dateToISO(startOfWeek(parseISO(weekOf))))
  // Six days ago is in this week only on a Sunday, and in last week on any other day.
  return weekFrom(dateToISO(startOfWeek(parseISO(addDaysISO(parseISO(today), -6)))))
}

/** Matches scheduled workouts with finished ones: the same day first, then the same plan on another day of the week. */
function matchSchedule(planned: ScheduledWorkout[], sessions: CheckinSource['sessions'], today: string) {
  const free = new Set(sessions)
  const take = (fits: (s: CheckinSource['sessions'][number]) => boolean) => {
    const found = [...free].find(fits)
    if (found) free.delete(found)
    return found
  }
  const samePlan = (p: ScheduledWorkout, s: Session) => (p.kind === 'Custom' ? s.planId !== undefined && s.planId === p.planId : s.workout === p.kind)
  const done = new Map<ScheduledWorkout, string>()
  const rounds = [
    (p: ScheduledWorkout, s: CheckinSource['sessions'][number]) => s.date === p.date && samePlan(p, s),
    (p: ScheduledWorkout, s: CheckinSource['sessions'][number]) => samePlan(p, s),
  ]
  for (const fits of rounds) {
    for (const p of planned) {
      const found = done.has(p) ? undefined : take((s) => fits(p, s))
      if (found) done.set(p, found.date)
    }
  }
  return planned.map((p) => ({
    date: p.date,
    workout: p.planName ?? `Workout ${p.kind}`,
    status: done.has(p) ? 'done' : p.date >= today ? 'open' : 'missed',
    ...(done.has(p) && done.get(p) !== p.date ? { doneOn: done.get(p) } : {}),
  }))
}

/**
 * Exercises whose every set reached the top of the range, as the app suggests them before a workout.
 * They count from today, with the latest workouts and plans, so a week whose next week is over has none.
 */
function readyForMore(src: CheckinSource, next: { from: string; to: string }) {
  return src.plans.flatMap((plan) => {
    // Recover weeks can start on any weekday, so look at the days this plan is scheduled for.
    const daysLeft = daysBetween(next.from, next.to).filter((d) => d >= src.today)
    const scheduled = daysLeft.filter((d) => src.schedule.some((x) => x.planId === plan.id && x.date === d))
    const normalDay = (scheduled.length ? scheduled : daysLeft).find((d) => !inRecover(src, d))
    if (!normalDay) return []
    const running = {
      planId: plan.id,
      week: cycleWeek(src, normalDay),
      slots: plan.items,
      exercises: plan.items.map((item, i): ExerciseLog => ({
        slotId: String(i + 1),
        exerciseId: item.exerciseId,
        ...(item.timed ? { timed: true } : {}),
        // The library's band is only for exercises never done before, which get no suggestion.
        sets: startingSets(plan, src.sessions, i, src.weightUnit, { band: 0, bodyweight: src.isBodyweight(item.exerciseId) }),
      })),
    }
    return plan.items.flatMap((item, i) => {
      const p = sessionProgression(running, src.sessions, i)
      if (!p || p.accepted) return []
      return [
        {
          planId: plan.id,
          plan: plan.name,
          item: i + 1,
          exerciseId: item.exerciseId,
          name: src.nameOf(item.exerciseId),
          lastSets: p.from.map((s) => ({ reps: s.reps, load: src.formatLoad(s) })),
          suggestedLoads: p.to?.map(src.formatLoad) ?? null,
        },
      ]
    })
  })
}

export function describeCheckin(src: CheckinSource) {
  const { today, body } = src
  const week = checkedWeek(today, src.weekOf)
  const before = weekFrom(addDaysISO(parseISO(week.from), -7))
  const next = weekFrom(addDaysISO(parseISO(week.from), 7))
  const within = (r: { from: string; to: string }, date: string) => r.from <= date && date <= r.to
  const sessionsIn = (r: { from: string; to: string }) => src.sessions.filter((s) => within(r, s.date))
  const planned = (r: { from: string; to: string }) =>
    src.schedule.filter((x) => within(r, x.date)).sort((a, b) => a.date.localeCompare(b.date))

  const totals = (r: { from: string; to: string }) => {
    const list = sessionsIn(r)
    const setsByBodyPart: Record<string, number> = {}
    for (const e of list.flatMap((s) => s.exercises)) {
      const part = src.bodyPartOf(e.exerciseId)
      const n = doneSets(e).length
      if (part && n) setsByBodyPart[part] = (setsByBodyPart[part] ?? 0) + n
    }
    const values = (metric: BodyMetric) => daysBetween(r.from, r.to).flatMap((d) => body[d]?.[metric] ?? [])
    const walk = values('walk')
    return {
      ...r,
      workouts: list.length,
      minutes: Math.round(list.reduce((n, s) => n + s.durationSec, 0) / 60),
      sets: list.reduce((n, s) => n + s.exercises.reduce((m, e) => m + doneSets(e).length, 0), 0),
      averageEffortRpe: average(list.flatMap((s) => s.effort ?? [])),
      setsByBodyPart,
      averageWeightKg: average(values('weight')),
      walkedKm: walk.length ? round1(walk.reduce((a, b) => a + b, 0)) : null,
      walkDaysRecorded: walk.length,
    }
  }

  const programWeek = (r: { from: string; to: string }) => {
    const program = src.programs.find((p) => p.startDate <= r.to && r.from <= p.endDate)
    if (!program) return null
    const ranges = weeksBetween(program.startDate, program.endDate)
    const i = ranges.findIndex((x) => within(x, r.from) || within(r, x.from))
    const days = daysBetween(ranges[i].from, ranges[i].to)
    return {
      programId: program.id,
      name: program.name,
      goal: program.goal ?? null,
      week: i + 1,
      weekCount: ranges.length,
      focus: program.weeks[i]?.focus ?? null,
      plannedWorkouts: plannedDates(program, ranges[i]).length,
      weightTargetKg: weightTarget(program, i, ranges.length) ?? null,
      walkTargetKm: walkTarget(program, i, ranges[i]) ?? null,
      breaks: [...new Set(days.flatMap((d) => breakOn(program, d)?.label ?? []))],
    }
  }

  return {
    today,
    weekIsOver: week.to < today,
    week: totals(week),
    previousWeek: totals(before),
    workouts: sessionsIn(week).map((s) => ({
      date: s.date,
      workout: label(s),
      minutes: Math.round(s.durationSec / 60),
      effortRpe: s.effort ?? null,
      notes: s.notes ?? null,
      exercises: s.exercises
        .filter((e) => doneSets(e).length > 0)
        .map((e) => ({
          exerciseId: e.exerciseId,
          name: src.nameOf(e.exerciseId),
          sets: doneSets(e).map((x) => ({ value: x.reps, unit: e.timed ? 'sec' : 'reps', load: src.formatLoad(x) })),
          setsNotDone: e.sets.length - doneSets(e).length,
        })),
    })),
    scheduled: matchSchedule(planned(week), sessionsIn(week), today),
    program: programWeek(week),
    readyForMore: readyForMore(src, next),
    nextWeek: {
      ...next,
      /** Days in a Recover week, which uses lighter loads. It can start on any weekday. */
      recoverDays: daysBetween(next.from, next.to).filter((d) => inRecover(src, d)),
      scheduled: planned(next).map((p) => ({ date: p.date, workout: p.planName ?? `Workout ${p.kind}`, planId: p.planId ?? null })),
      program: programWeek(next),
    },
  }
}

/** What an assistant is asked to do with the week. The same text serves the MCP prompt and a scheduled run. */
export const CHECKIN_PROMPT = `Do my weekly FormArc check-in.

1. Call get_weekly_checkin once. It has the week, the week before it, my program and next week's schedule. Call another tool only when something in it needs a closer look.
2. Tell me briefly how the week went: workouts done against planned, effort, body weight and walking against the targets. Say when a value was not recorded, and don't guess it.
3. Suggest at most three changes for next week, each with its reason from the data. Exercises in readyForMore reached the top of their range. Don't add load on nextWeek.recoverDays, during a break, or when effort was 9 or higher. The app offers the heavier load itself before the workout, so changing the plan for that is optional.
4. Change nothing yet. Ask me which suggestions to apply, and save only those. In save_plan, send every exercise of the plan, and leave out the load where it should stay the same.

You are not a doctor. If my notes mention pain or an injury, suggest easing off and asking a professional.`
