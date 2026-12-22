import { addDaysISO, dateToISO, parseISODate } from './schedule'
import { startOfWeek } from './progress'
import type { Program, ProgramBreak, ProgramDay } from './tracking'
import type { ScheduledWorkout } from './types'

export interface WeekRange {
  from: string
  to: string
}

const nextDay = (iso: string, n = 1) => addDaysISO(parseISODate(iso), n)

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = nextDay(d)) out.push(d)
  return out
}

/** Monday-to-Sunday weeks covering the dates. The first and last week are cut to the range. */
export function weeksBetween(from: string, to: string): WeekRange[] {
  const out: WeekRange[] = []
  let monday = dateToISO(startOfWeek(parseISODate(from)))
  while (monday <= to) {
    const sunday = nextDay(monday, 6)
    out.push({ from: monday < from ? from : monday, to: sunday > to ? to : sunday })
    monday = nextDay(monday, 7)
  }
  return out
}

export function breakOn(program: Pick<Program, 'breaks'>, date: string): ProgramBreak | undefined {
  return program.breaks.find((b) => b.from <= date && date <= b.to)
}

/** The workout the program plans for a date, if any. */
export function plannedOn(program: Program, date: string): ProgramDay | null {
  if (date < program.startDate || date > program.endDate || breakOn(program, date)) return null
  return program.days[(parseISODate(date).getDay() + 6) % 7] ?? null
}

export function plannedDates(program: Program, range: WeekRange = { from: program.startDate, to: program.endDate }): string[] {
  return daysBetween(range.from, range.to).filter((d) => plannedOn(program, d))
}

/** The week's walking target: the typed one, or the daily distances added up without break days. */
export function walkTarget(program: Program, week: number, range: WeekRange): number | undefined {
  const typed = program.weeks[week]?.walkKm
  if (typed !== undefined) return typed
  const { walkTrainingKm, walkRestKm } = program
  if (walkTrainingKm === undefined && walkRestKm === undefined) return undefined
  const total = daysBetween(range.from, range.to)
    .filter((d) => !breakOn(program, d))
    .reduce((sum, d) => sum + ((plannedOn(program, d) ? walkTrainingKm : walkRestKm) ?? 0), 0)
  return Math.round(total * 10) / 10
}

/** The week's weight target: the typed one, or an even step from the start weight to the target weight. */
export function weightTarget(program: Program, week: number, weekCount: number): number | undefined {
  const typed = program.weeks[week]?.weightKg
  if (typed !== undefined) return typed
  const { startWeightKg: a, targetWeightKg: b } = program
  if (b === undefined) return undefined
  if (a === undefined) return week === weekCount - 1 ? b : undefined
  return Math.round((a + ((b - a) * (week + 1)) / weekCount) * 10) / 10
}

/** The program running on a date, or else the next one to start. */
export function currentProgram(programs: Program[], today: string): Program | null {
  const running = programs.find((p) => p.startDate <= today && today <= p.endDate)
  if (running) return running
  return programs.filter((p) => p.startDate > today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? null
}

/**
 * Puts the program's workouts from today on into the schedule, and takes out the ones that its
 * previous version put there. Workouts that the person scheduled, moved or removed stay that way.
 */
export function applyToSchedule(
  schedule: Record<string, ScheduledWorkout>,
  prev: Program | null,
  next: Program | null,
  today: string,
): { schedule: Record<string, ScheduledWorkout>; occupied: number } {
  const out = { ...schedule }
  const removedByUser = new Set<string>()
  if (prev) {
    for (const date of plannedDates(prev)) {
      if (date < today) continue
      const planId = plannedOn(prev, date)?.planId
      const item = out[date]
      if (!item) {
        if (next && plannedOn(next, date)?.planId === planId) removedByUser.add(date)
      } else if (item.kind === 'Custom' && item.planId === planId && !item.note) {
        delete out[date]
      }
    }
  }
  let occupied = 0
  if (next) {
    for (const date of plannedDates(next)) {
      const day = plannedOn(next, date)
      if (date < today || !day || removedByUser.has(date)) continue
      const item = out[date]
      if (item) {
        if (item.planId !== day.planId) occupied++
        continue
      }
      out[date] = { date, kind: 'Custom', planId: day.planId, ...(day.planName ? { planName: day.planName } : {}) }
    }
  }
  return { schedule: out, occupied }
}
