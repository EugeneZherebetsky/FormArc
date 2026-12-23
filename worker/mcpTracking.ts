// MCP tools for training programs and body data.
import { breakOn, currentProgram, plannedDates, plannedOn, walkTarget, weeksBetween, weightTarget } from '../src/lib/programs'
import { BODY_METRICS, bodyLogOf, cleanTracking, isDateISO, programsOf } from '../src/lib/tracking'
import type { BodyLog, BodyMetric, Program } from '../src/lib/tracking'
import { loadTracking, upsertTrackingStmts } from './tracking'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const UNITS = Object.fromEntries(BODY_METRICS.map((m) => [m.id, m.unit]))
const DEFAULT_BODY_DAYS = 90

const round1 = (n: number) => Math.round(n * 10) / 10

export async function loadPrograms(db: D1Database, userId: string): Promise<{ programs: Program[]; body: BodyLog }> {
  const items = cleanTracking(await loadTracking(db, userId))
  return { programs: programsOf(items), body: bodyLogOf(items) }
}

/** Targets and results of each week, counted the same way as in the printable report. */
function weeksOf(program: Program, workouts: { date: string; planId: string | null }[], body: BodyLog) {
  const planIds = new Set(program.days.flatMap((d) => (d ? [d.planId] : [])))
  const ranges = weeksBetween(program.startDate, program.endDate)
  return ranges.map((range, i) => {
    const inWeek = (date: string) => range.from <= date && date <= range.to
    const values = (metric: BodyMetric) =>
      Object.entries(body).flatMap(([date, day]) => (inWeek(date) && day[metric] !== undefined ? [day[metric]] : []))
    const sum = (list: number[]) => round1(list.reduce((a, b) => a + b, 0))
    const weight = values('weight')
    const walk = values('walk')
    return {
      week: i + 1,
      ...range,
      focus: program.weeks[i]?.focus ?? null,
      breaks: program.breaks.filter((b) => b.from <= range.to && range.from <= b.to).map((b) => b.label),
      plannedWorkouts: plannedDates(program, range).length,
      doneWorkouts: workouts.filter((w) => inWeek(w.date) && w.planId !== null && planIds.has(w.planId)).length,
      weightTargetKg: weightTarget(program, i, ranges.length) ?? null,
      averageWeightKg: weight.length ? round1(sum(weight) / weight.length) : null,
      walkTargetKm: walkTarget(program, i, range) ?? null,
      walkedKm: walk.length ? sum(walk) : null,
    }
  })
}

export function describePrograms(
  programs: Program[],
  body: BodyLog,
  workouts: { date: string; planId: string | null }[],
  today: string,
  programId: string | null,
) {
  const detailed = programId ? programs.find((p) => p.id === programId) : currentProgram(programs, today)
  if (programId && !detailed) throw new Error(`Program "${programId}" not found. Use list_programs without programId to see all programs.`)
  return {
    today,
    count: programs.length,
    programs: programs.map((p) => ({
      id: p.id,
      name: p.name,
      goal: p.goal ?? null,
      startDate: p.startDate,
      endDate: p.endDate,
      status: today < p.startDate ? 'upcoming' : today > p.endDate ? 'finished' : 'running',
      ...(p === detailed
        ? {
            days: Object.fromEntries(p.days.map((d, i) => [WEEKDAYS[i], d])),
            breaks: p.breaks,
            startWeightKg: p.startWeightKg ?? null,
            targetWeightKg: p.targetWeightKg ?? null,
            walkTrainingDayKm: p.walkTrainingKm ?? null,
            walkRestDayKm: p.walkRestKm ?? null,
            nutrition: { kcal: p.kcal ?? null, proteinG: p.proteinG ?? null, fatG: p.fatG ?? null, carbsG: p.carbsG ?? null },
            todayPlan: plannedOn(p, today),
            todayBreak: breakOn(p, today)?.label ?? null,
            weeks: weeksOf(p, workouts, body),
          }
        : {}),
    })),
  }
}

export function describeBody(body: BodyLog, today: string, args: Record<string, unknown>) {
  const to = isDateISO(args.to) ? args.to : today
  const start = new Date(`${to}T00:00:00Z`)
  start.setUTCDate(start.getUTCDate() - (DEFAULT_BODY_DAYS - 1))
  const from = isDateISO(args.from) ? args.from : start.toISOString().slice(0, 10)
  const days = Object.keys(body)
    .filter((date) => from <= date && date <= to)
    .sort()
    .map((date) => ({ date, ...body[date] }))
  const summary = BODY_METRICS.flatMap((m) => {
    const points = days.flatMap((d) => (d[m.id] === undefined ? [] : [{ date: d.date, value: d[m.id] as number }]))
    if (points.length === 0) return []
    const first = points[0]
    const last = points[points.length - 1]
    return [
      {
        metric: m.id,
        unit: m.unit,
        entries: points.length,
        first,
        last,
        // Distances add up over the days. The other values change from one day to the next.
        ...(m.id === 'walk'
          ? { total: round1(points.reduce((n, p) => n + p.value, 0)) }
          : { change: round1(last.value - first.value) }),
      },
    ]
  })
  return { from, to, units: UNITS, count: days.length, summary, days }
}

/** Saves one day's values. Metrics that aren't named stay as they are, and null deletes one. */
export async function logBodyEntry(db: D1Database, userId: string, today: string, args: Record<string, unknown>) {
  const date = args.date === undefined ? today : args.date
  if (!isDateISO(date)) throw new Error('date must be a valid yyyy-mm-dd calendar date.')
  // The person's time zone may be unknown, so allow the date it is where the day starts first.
  const latest = new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10)
  if (date > latest) throw new Error('date must not be in the future.')

  const unknown = Object.keys(args).find((k) => k !== 'date' && !BODY_METRICS.some((m) => m.id === k))
  if (unknown) throw new Error(`Unknown metric "${unknown}". Use: ${BODY_METRICS.map((m) => m.id).join(', ')}.`)
  const changes = BODY_METRICS.flatMap((m) => {
    const value = args[m.id]
    if (value === undefined) return []
    if (value !== null && (typeof value !== 'number' || !(value >= m.min && value <= m.max))) {
      throw new Error(`${m.id} must be a number from ${m.min} to ${m.max} in ${m.unit}, or null to delete it.`)
    }
    return [{ metric: m.id, value: value === null ? null : Math.round(value * 100) / 100 }]
  })
  if (changes.length === 0) throw new Error('Give at least one value, such as weight or walk.')

  const { body } = await loadPrograms(db, userId)
  const now = Date.now()
  await db.batch(
    upsertTrackingStmts(
      db,
      userId,
      changes.map((c) => ({ kind: 'body', id: `${date}.${c.metric}`, updatedAt: now, value: c.value })),
      now,
    ),
  )
  return {
    ok: true,
    date,
    saved: changes.map((c) => ({ ...c, unit: UNITS[c.metric], previous: body[date]?.[c.metric] ?? null })),
  }
}
