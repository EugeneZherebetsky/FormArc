import { canonicalExerciseId } from '../src/data/exerciseIds'
import { withCarriedLoads } from '../src/lib/progress'
import { BODY_METRICS } from '../src/lib/tracking'
import type { CustomPlan, CustomPlanItem, ExerciseId, Session, Settings } from '../src/lib/types'
import { CHECKIN_PROMPT, describeCheckin } from './mcpCheckin'
import { describeBody, describePrograms, loadPrograms, logBodyEntry } from './mcpTracking'

export interface McpContext {
  db: D1Database
  assets: Fetcher
  requestUrl: string
  userId: string
  username: string
  displayName: string
  canWrite: boolean
}

interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

interface ToolDef {
  name: string
  description: string
  write?: boolean
  inputSchema: Record<string, unknown>
}

interface SessionRow {
  id: string
  workout: string
  plan_id: string | null
  plan_name: string | null
  started_at: number
  ended_at: number
  duration_sec: number
  week: number
  warmup_done: number
  cooldown_done: number
  exercises_json: string
  effort: number | null
  notes: string | null
}

interface PlanRow {
  id: string
  name: string
  notes: string | null
  items_json: string
  created_at: number
  updated_at: number
}

interface SettingsRow {
  value_json: string
}

interface SetLogLike {
  reps: number
  loadType?: 'band' | 'weight' | 'bodyweight'
  band?: number
  weight?: number
  weightUnit?: 'kg' | 'lb'
  done?: boolean
}

interface ExerciseLogLike {
  slotId: string
  exerciseId: number | string
  timed?: boolean
  sets: SetLogLike[]
}

interface RepDbRecord {
  id: string
  name_en: string
  category?: string
  difficulty?: string
  equipment?: string
  body_part?: string
  primary_muscles?: string[]
  secondary_muscles?: string[]
  met?: number
}

const BAND_NAMES = ['Light', 'Light-Medium', 'Medium', 'Medium-Heavy', 'Heavy', 'Doubled']

const CORE_EXERCISES_META: { id: number; name: string; bodyPart: string; equipment: string }[] = [
  { id: 1, name: 'Standing Band Chest Press', bodyPart: 'chest', equipment: 'resistance_band' },
  { id: 2, name: 'Banded Chest Flyes', bodyPart: 'chest', equipment: 'resistance_band' },
  { id: 4, name: 'Seated Band Row', bodyPart: 'back', equipment: 'resistance_band' },
  { id: 6, name: 'Bent-Over Single-Arm Band Row', bodyPart: 'back', equipment: 'resistance_band' },
  { id: 8, name: 'Lateral Raise', bodyPart: 'shoulders', equipment: 'resistance_band' },
  { id: 9, name: 'Face Pull', bodyPart: 'shoulders', equipment: 'resistance_band' },
  { id: 10, name: 'Standing Biceps Curl', bodyPart: 'upper_arms', equipment: 'resistance_band' },
  { id: 11, name: 'Hammer Curls', bodyPart: 'upper_arms', equipment: 'resistance_band' },
  { id: 12, name: 'Concentration Curls', bodyPart: 'upper_arms', equipment: 'resistance_band' },
  { id: 13, name: 'Overhead Triceps Extension', bodyPart: 'upper_arms', equipment: 'resistance_band' },
  { id: 14, name: 'Bent-Over Triceps Kickbacks', bodyPart: 'upper_arms', equipment: 'resistance_band' },
  { id: 15, name: 'Cross-Body Triceps Pressdown', bodyPart: 'upper_arms', equipment: 'resistance_band' },
  { id: 17, name: 'Split Squat', bodyPart: 'upper_legs', equipment: 'resistance_band' },
  { id: 21, name: 'Standing Calf Raise', bodyPart: 'lower_legs', equipment: 'resistance_band' },
  { id: 23, name: 'Reverse Wood Chop', bodyPart: 'core', equipment: 'resistance_band' },
  { id: 24, name: 'Banded Dead Bug', bodyPart: 'core', equipment: 'resistance_band' },
]

const CHECKIN_DESCRIPTION = 'Review the last training week and suggest changes for the next one.'

const TOOLS: ToolDef[] = [
  {
    name: 'get_training_summary',
    description: 'Get a summary of the user’s FormArc training activity over the last N days (sessions, total active minutes, sets, reps, average RPE, and breakdown by plan).',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 365, description: 'Lookback window in days (default: 30).' },
      },
    },
  },
  {
    name: 'list_sessions',
    description: 'List completed workout sessions with dates, duration, RPE, notes, and logged exercises/sets.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Optional start date inclusive (yyyy-mm-dd).' },
        to: { type: 'string', description: 'Optional end date inclusive (yyyy-mm-dd).' },
        planName: { type: 'string', description: 'Optional case-insensitive substring filter on workout/plan name.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Maximum sessions to return (default: 20).' },
      },
    },
  },
  {
    name: 'get_exercise_progress',
    description: 'Get chronological performance history (sets, reps or hold seconds, band/weight loads, heaviest weight) for a specific exercise ID.',
    inputSchema: {
      type: 'object',
      required: ['exerciseId'],
      properties: {
        exerciseId: {
          oneOf: [{ type: 'string' }, { type: 'integer' }],
          description: 'RepDB slug (e.g. "banded-squat", "bench-press") or core guide number (e.g. 1, 10, 17).',
        },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Maximum matching sessions (default: 25).' },
      },
    },
  },
  {
    name: 'list_plans',
    description: 'List all of the user’s custom training day plans (up to 10) with their exercises, target sets/reps/duration, rest, and loads. Loads are the ones the next workout starts with: the last ones lifted with the plan, unless the plan was changed since.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_schedule',
    description: 'Get the user’s planned workouts from their FormArc schedule, including whether each date has already been completed.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Optional start date inclusive (yyyy-mm-dd). Defaults to today.' },
        to: { type: 'string', description: 'Optional end date inclusive (yyyy-mm-dd).' },
        timeZone: { type: 'string', description: 'Optional IANA time zone (e.g. "America/Los_Angeles", "Europe/Budapest") for local calendar-date matching. Defaults to the user’s saved time zone or UTC.' },
      },
    },
  },
  {
    name: 'list_programs',
    description:
      'List the user’s training programs (dates, goal, status). The running or next program, or the one given as programId, also has its weekdays, breaks, nutrition targets and, for each week, planned and done workouts plus weight and walking against their targets. Read-only: programs are edited in the FormArc website.',
    inputSchema: {
      type: 'object',
      properties: {
        programId: { type: 'string', description: 'Optional program ID to show in detail instead of the running or next one.' },
      },
    },
  },
  {
    name: 'get_body_metrics',
    description:
      'Get the user’s body data by day: weight (kg), walking distance (km) and measurements (cm), with first, last and change for each metric.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Optional start date inclusive (yyyy-mm-dd). Defaults to 90 days up to the end date.' },
        to: { type: 'string', description: 'Optional end date inclusive (yyyy-mm-dd). Defaults to today.' },
      },
    },
  },
  {
    name: 'get_weekly_checkin',
    description:
      'Everything for a weekly check-in in one call: one Monday-to-Sunday week next to the week before it (workouts, sets, effort, average weight, walking), which scheduled workouts were done or missed, program targets, exercises ready for a heavier load as of today (none when the following week is over), and the following week’s schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        weekOf: { type: 'string', description: 'Any date (yyyy-mm-dd) of the week to look at. Default: the last week that has ended, or this week on a Sunday.' },
      },
    },
  },
  {
    name: 'search_exercises',
    description: 'Search FormArc’s 744-exercise library by keyword, equipment, body part, category, or difficulty to find valid exercise IDs.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword to match against exercise name, muscles, or ID.' },
        equipment: { type: 'string', description: 'Equipment slug (e.g. bodyweight, band, dumbbell, barbell, kettlebell, cable). "band" and "resistance_band" find all band exercises; "loop_band" only those with a loop band.' },
        bodyPart: { type: 'string', description: 'Body part slug (chest, back, shoulders, upper_arms, upper_legs, lower_legs, core).' },
        category: { type: 'string', description: 'Category (strength, stretching, cardio, olympic, plyometrics).' },
        difficulty: { type: 'string', description: 'Difficulty (beginner, intermediate, advanced).' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Maximum results (default: 20). totalMatches in the result says how many there are.' },
      },
    },
  },
  {
    name: 'save_plan',
    write: true,
    description: 'Create or update one of the user’s custom training plans (enforces the 10-plan maximum). When updating, send the full list of exercises. An exercise without a load keeps the one it has now, and notes stay unless given. Requires a Read & Write API token.',
    inputSchema: {
      type: 'object',
      required: ['name', 'items'],
      properties: {
        id: { type: 'string', description: 'Optional existing plan ID to update. Omit to create a new plan.' },
        name: { type: 'string', description: 'Plan name (e.g. "Hotel Band Full Body").' },
        notes: { type: 'string', description: 'Optional short description or focus note.' },
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          items: {
            type: 'object',
            required: ['exerciseId', 'sets', 'repMin', 'repMax'],
            properties: {
              exerciseId: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
              sets: { type: 'integer', minimum: 1, maximum: 10 },
              repMin: { type: 'integer', minimum: 1, maximum: 600 },
              repMax: { type: 'integer', minimum: 1, maximum: 600 },
              timed: { type: 'boolean', description: 'True for timed holds in seconds (e.g. Plank, Child’s Pose).' },
              per: { type: 'string', enum: ['', 'side', 'leg'] },
              rest: { type: 'integer', minimum: 0, maximum: 600, description: 'Rest in seconds (default 60; 0 = superset).' },
              loadType: { type: 'string', enum: ['bodyweight', 'band', 'weight'] },
              band: { type: 'integer', minimum: 0, maximum: 5 },
              weight: { type: 'number', minimum: 0.5, maximum: 1000 },
              weightUnit: { type: 'string', enum: ['kg', 'lb'] },
            },
          },
        },
      },
    },
  },
  {
    name: 'schedule_workout',
    write: true,
    description: 'Schedule one of the user’s custom training plans on a specific calendar date (yyyy-mm-dd). Requires a Read & Write API token.',
    inputSchema: {
      type: 'object',
      required: ['date', 'planId'],
      properties: {
        date: { type: 'string', description: 'Calendar date in yyyy-mm-dd format.' },
        planId: { type: 'string', description: 'ID of one of the user’s custom plans (from list_plans).' },
        note: { type: 'string', description: 'Optional short note (max 120 chars).' },
      },
    },
  },
  {
    name: 'log_body_entry',
    write: true,
    description:
      'Save body data for one day. Always kg, km and cm: convert pounds, miles and inches first. Replaces the day’s value of each metric given and leaves the others alone; null deletes a value. Requires a Read & Write API token.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Calendar date in yyyy-mm-dd format (default: today).' },
        ...Object.fromEntries(
          BODY_METRICS.map((m) => [m.id, { type: ['number', 'null'], minimum: m.min, maximum: m.max, description: `${m.en}, ${m.unit}.` }]),
        ),
      },
    },
  },
  {
    name: 'unschedule_workout',
    write: true,
    description: 'Remove a scheduled workout from a calendar date (yyyy-mm-dd). Requires a Read & Write API token.',
    inputSchema: {
      type: 'object',
      required: ['date'],
      properties: {
        date: { type: 'string', description: 'Calendar date in yyyy-mm-dd format.' },
      },
    },
  },
]

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const VALID_CORE_EXERCISE_IDS = new Set(Array.from({ length: 24 }, (_, i) => i + 1))

function isCalendarDate(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_DATE_RE.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() })
    return true
  } catch {
    return false
  }
}

function resolveTimeZone(explicit?: unknown, saved?: unknown): string {
  if (isValidTimeZone(explicit)) return explicit.trim()
  if (isValidTimeZone(saved)) return saved.trim()
  return 'UTC'
}

function formatCalendarDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms))
}

function toUtcDateStr(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function formatSetLoad(s: Omit<SetLogLike, 'reps'>): string {
  if (s.loadType === 'bodyweight') return 'Bodyweight'
  if (typeof s.weight === 'number' && Number.isFinite(s.weight) && s.weight > 0) {
    return `${s.weight} ${s.weightUnit ?? 'kg'}`
  }
  const b = typeof s.band === 'number' ? BAND_NAMES[s.band] : undefined
  return b ?? 'Band'
}

/** Numbers can arrive as text. Old numbers become the ID that replaced them. */
function toExerciseId(raw: string | number): ExerciseId {
  const text = String(raw).trim().toLowerCase()
  return canonicalExerciseId(/^\d+$/.test(text) ? Number(text) : text)
}

/** "band" and "resistance_band" both mean every kind of band, as in the app's own filter. */
function matchesEquipment(equipment: string, filter: string): boolean {
  const slug = filter.replace(/[\s-]+/g, '_')
  if (['band', 'bands', 'resistance_band', 'resistance_bands'].includes(slug)) return equipment === 'resistance_band' || equipment === 'loop_band'
  return equipment === slug
}

async function savedTimeZone(db: D1Database, userId: string): Promise<string> {
  const row = await db.prepare('SELECT value_json FROM app_settings WHERE key = ?1').bind(`settings:${userId}`).first<SettingsRow>()
  return resolveTimeZone(undefined, row ? (JSON.parse(row.value_json) as { timeZone?: string }).timeZone : undefined)
}

function toPlan(p: PlanRow): CustomPlan {
  return {
    id: p.id,
    name: p.name,
    ...(p.notes ? { notes: p.notes } : {}),
    items: JSON.parse(p.items_json) as CustomPlanItem[],
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  }
}

function toSession(r: SessionRow): Session {
  return {
    id: r.id,
    workout: r.workout as Session['workout'],
    ...(r.plan_id ? { planId: r.plan_id } : {}),
    ...(r.plan_name ? { planName: r.plan_name } : {}),
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSec: r.duration_sec,
    week: r.week,
    warmupDone: Boolean(r.warmup_done),
    cooldownDone: Boolean(r.cooldown_done),
    exercises: JSON.parse(r.exercises_json) as Session['exercises'],
    ...(r.effort ? { effort: r.effort } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
  }
}

/** Plans with the loads their next workout starts with. The stored plan keeps the loads it was saved with. */
async function withCurrentLoads(db: D1Database, userId: string, rows: PlanRow[]): Promise<CustomPlan[]> {
  if (rows.length === 0) return []
  const res = await db
    .prepare('SELECT * FROM sessions WHERE user_id = ?1 AND plan_id IS NOT NULL AND ended_at >= ?2 ORDER BY started_at ASC')
    .bind(userId, Math.min(...rows.map((p) => p.updated_at)))
    .all<SessionRow>()
  const sessions = (res.results ?? []).map(toSession)
  return rows.map((p) => withCarriedLoads(toPlan(p), sessions))
}

let cachedCatalog: RepDbRecord[] | null = null

async function getCatalog(assets: Fetcher, requestUrl: string): Promise<RepDbRecord[]> {
  if (cachedCatalog) return cachedCatalog
  try {
    const res = await assets.fetch(new Request(new URL('/repdb/exercises.json', requestUrl).toString()))
    if (!res.ok) return []
    const list = (await res.json()) as RepDbRecord[]
    if (Array.isArray(list)) cachedCatalog = list
    return cachedCatalog ?? []
  } catch {
    return []
  }
}

async function runTool(ctx: McpContext, name: string, args: Record<string, unknown>): Promise<unknown> {
  const def = TOOLS.find((t) => t.name === name)
  if (!def) throw new Error(`Unknown tool: ${name}`)
  if (def.write && !ctx.canWrite) {
    throw new Error(`Tool "${name}" requires a Read & Write API token.`)
  }

  const { db, userId } = ctx

  if (name === 'get_training_summary') {
    const days = typeof args.days === 'number' && Number.isFinite(args.days) ? Math.min(365, Math.max(1, Math.floor(args.days))) : 30
    const cutoff = Date.now() - days * 86_400_000
    const res = await db
      .prepare('SELECT * FROM sessions WHERE user_id = ?1 AND started_at >= ?2 ORDER BY started_at DESC')
      .bind(userId, cutoff)
      .all<SessionRow>()
    const rows = res.results ?? []
    let totalDurationSec = 0
    let totalSets = 0
    let totalReps = 0
    let effortSum = 0
    let effortCount = 0
    const byPlan: Record<string, number> = {}
    const dates = new Set<string>()

    for (const r of rows) {
      totalDurationSec += r.duration_sec
      dates.add(toUtcDateStr(r.started_at))
      const label = r.plan_name ?? `Workout ${r.workout}`
      byPlan[label] = (byPlan[label] ?? 0) + 1
      if (typeof r.effort === 'number') {
        effortSum += r.effort
        effortCount += 1
      }
      const exs = JSON.parse(r.exercises_json) as ExerciseLogLike[]
      for (const ex of exs) {
        for (const s of ex.sets) {
          if (!s.done) continue
          totalSets += 1
          if (!ex.timed) totalReps += s.reps
        }
      }
    }

    return {
      user: ctx.displayName,
      windowDays: days,
      sessionCount: rows.length,
      activeDays: dates.size,
      totalActiveMinutes: Math.round(totalDurationSec / 60),
      totalSets,
      totalReps,
      avgEffortRpe: effortCount > 0 ? Math.round((effortSum / effortCount) * 10) / 10 : null,
      sessionsByPlan: byPlan,
      recentDates: [...dates].sort().reverse().slice(0, 15),
    }
  }

  if (name === 'list_sessions') {
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.min(100, Math.max(1, Math.floor(args.limit))) : 20
    const fromMs = isCalendarDate(args.from) ? Date.parse(`${args.from}T00:00:00Z`) : 0
    const toMs = isCalendarDate(args.to) ? Date.parse(`${args.to}T23:59:59.999Z`) : Number.MAX_SAFE_INTEGER
    const planFilter = typeof args.planName === 'string' && args.planName.trim() ? args.planName.trim().toLowerCase() : null

    const res = await db
      .prepare('SELECT * FROM sessions WHERE user_id = ?1 AND started_at >= ?2 AND started_at <= ?3 ORDER BY started_at DESC LIMIT ?4')
      .bind(userId, fromMs, toMs, planFilter ? 200 : limit)
      .all<SessionRow>()

    const items = (res.results ?? [])
      .filter((r) => !planFilter || (r.plan_name ?? `Workout ${r.workout}`).toLowerCase().includes(planFilter))
      .slice(0, limit)
      .map((r) => {
        const exercises = (JSON.parse(r.exercises_json) as ExerciseLogLike[]).map((ex) => ({
          exerciseId: ex.exerciseId,
          timed: Boolean(ex.timed),
          completedSets: ex.sets
            .filter((s) => s.done)
            .map((s) => ({
              value: s.reps,
              unit: ex.timed ? 'sec' : 'reps',
              load: formatSetLoad(s),
            })),
        }))
        return {
          id: r.id,
          date: toUtcDateStr(r.started_at),
          startedAt: new Date(r.started_at).toISOString(),
          workout: r.plan_name ?? `Workout ${r.workout}`,
          durationMin: Math.round(r.duration_sec / 60),
          effortRpe: r.effort,
          notes: r.notes,
          exercises,
        }
      })

    return { count: items.length, sessions: items }
  }

  if (name === 'get_exercise_progress') {
    const rawId = args.exerciseId
    if (typeof rawId !== 'string' && typeof rawId !== 'number') {
      throw new Error('exerciseId must be a string or integer.')
    }
    const target = toExerciseId(rawId)
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.min(100, Math.max(1, Math.floor(args.limit))) : 25

    const res = await db
      .prepare('SELECT id, started_at, workout, plan_name, exercises_json FROM sessions WHERE user_id = ?1 ORDER BY started_at ASC')
      .bind(userId)
      .all<SessionRow>()

    const entries: unknown[] = []
    for (const r of res.results ?? []) {
      const exs = JSON.parse(r.exercises_json) as ExerciseLogLike[]
      for (const ex of exs) {
        if (toExerciseId(ex.exerciseId) !== target) continue
        const done = ex.sets.filter((s) => s.done)
        if (!done.length) continue
        const inKg = (s: SetLogLike) => (s.weightUnit === 'lb' ? (s.weight ?? 0) / 2.2046226218 : (s.weight ?? 0))
        const heaviest = done.filter((s) => (s.weight ?? 0) > 0).sort((a, b) => inKg(b) - inKg(a))[0]
        entries.push({
          date: toUtcDateStr(r.started_at),
          sessionId: r.id,
          workout: r.plan_name ?? `Workout ${r.workout}`,
          timed: Boolean(ex.timed),
          totalValue: done.reduce((acc, s) => acc + s.reps, 0),
          maxWeight: heaviest?.weight ?? null,
          maxWeightUnit: heaviest ? (heaviest.weightUnit ?? 'kg') : null,
          sets: done.map((s) => ({ value: s.reps, load: formatSetLoad(s) })),
        })
      }
    }
    const trimmed = entries.slice(-limit)
    return { exerciseId: target, sessionsCount: trimmed.length, history: trimmed }
  }

  if (name === 'list_plans') {
    const res = await db
      .prepare('SELECT * FROM custom_plans WHERE user_id = ?1 ORDER BY updated_at DESC')
      .bind(userId)
      .all<PlanRow>()
    const plans = (await withCurrentLoads(db, userId, res.results ?? [])).map((p) => ({
      id: p.id,
      name: p.name,
      notes: p.notes ?? null,
      items: p.items,
      updatedAt: new Date(p.updatedAt).toISOString(),
    }))
    return { count: plans.length, maxPlans: 10, plans }
  }

  if (name === 'get_schedule') {
    const [settingsRow, sessionsRes] = await Promise.all([
      db.prepare('SELECT value_json FROM app_settings WHERE key = ?1').bind(`settings:${userId}`).first<SettingsRow>(),
      db.prepare('SELECT started_at FROM sessions WHERE user_id = ?1').bind(userId).all<{ started_at: number }>(),
    ])
    const settings = settingsRow
      ? (JSON.parse(settingsRow.value_json) as {
          schedule?: Record<string, Record<string, unknown>>
          timeZone?: string
        })
      : {}
    const timeZone = resolveTimeZone(args.timeZone, settings.timeZone)
    const from = isCalendarDate(args.from) ? args.from : formatCalendarDate(Date.now(), timeZone)
    const to = isCalendarDate(args.to) ? args.to : '9999-12-31'

    const completedDates = new Set((sessionsRes.results ?? []).map((s) => formatCalendarDate(s.started_at, timeZone)))
    const schedule = settings.schedule ?? {}

    const items = Object.values(schedule)
      .filter((it) => typeof it.date === 'string' && it.date >= from && it.date <= to)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((it) => ({
        ...it,
        completed: completedDates.has(String(it.date)),
      }))

    return { timeZone, from, to: to === '9999-12-31' ? null : to, count: items.length, schedule: items }
  }

  if (name === 'list_programs') {
    const timeZone = await savedTimeZone(db, userId)
    const [{ programs, body }, sessionsRes] = await Promise.all([
      loadPrograms(db, userId),
      db.prepare('SELECT started_at, plan_id FROM sessions WHERE user_id = ?1').bind(userId).all<{ started_at: number; plan_id: string | null }>(),
    ])
    const workouts = (sessionsRes.results ?? []).map((s) => ({ date: formatCalendarDate(s.started_at, timeZone), planId: s.plan_id }))
    const programId = typeof args.programId === 'string' && args.programId.trim() ? args.programId.trim() : null
    return describePrograms(programs, body, workouts, formatCalendarDate(Date.now(), timeZone), programId)
  }

  if (name === 'get_body_metrics') {
    const [timeZone, { body }] = await Promise.all([savedTimeZone(db, userId), loadPrograms(db, userId)])
    return describeBody(body, formatCalendarDate(Date.now(), timeZone), args)
  }

  if (name === 'log_body_entry') {
    return logBodyEntry(db, userId, formatCalendarDate(Date.now(), await savedTimeZone(db, userId)), args)
  }

  if (name === 'get_weekly_checkin') {
    if (args.weekOf !== undefined && !isCalendarDate(args.weekOf)) throw new Error('weekOf must be a valid yyyy-mm-dd calendar date.')
    const [settingsRow, { programs, body }, sessionsRes, plansRes, repdb] = await Promise.all([
      db.prepare('SELECT value_json FROM app_settings WHERE key = ?1').bind(`settings:${userId}`).first<SettingsRow>(),
      loadPrograms(db, userId),
      db.prepare('SELECT * FROM sessions WHERE user_id = ?1 ORDER BY started_at ASC').bind(userId).all<SessionRow>(),
      db.prepare('SELECT * FROM custom_plans WHERE user_id = ?1 ORDER BY created_at ASC').bind(userId).all<PlanRow>(),
      getCatalog(ctx.assets, ctx.requestUrl),
    ])
    const settings = settingsRow ? (JSON.parse(settingsRow.value_json) as Partial<Settings>) : {}
    const timeZone = resolveTimeZone(undefined, settings.timeZone)
    const library = new Map<ExerciseId, { name: string; bodyPart: string | null; bodyweight?: boolean }>([
      ...CORE_EXERCISES_META.map((c) => [c.id, c] as const),
      ...repdb.map((e) => [e.id, { name: e.name_en, bodyPart: e.body_part ?? null, bodyweight: (e.equipment ?? 'bodyweight') === 'bodyweight' }] as const),
    ])
    return describeCheckin({
      today: formatCalendarDate(Date.now(), timeZone),
      weekOf: args.weekOf ?? null,
      sessions: (sessionsRes.results ?? []).map((r) => ({ ...toSession(r), date: formatCalendarDate(r.started_at, timeZone) })),
      plans: (plansRes.results ?? []).map(toPlan),
      programs,
      body,
      schedule: Object.values(settings.schedule ?? {}).filter((x) => isCalendarDate(x.date)),
      cycleStart: settings.programStart ?? null,
      weightUnit: settings.weightUnit ?? 'kg',
      isBodyweight: (id) => library.get(canonicalExerciseId(id))?.bodyweight ?? false,
      nameOf: (id) => library.get(canonicalExerciseId(id))?.name ?? String(id),
      bodyPartOf: (id) => library.get(canonicalExerciseId(id))?.bodyPart ?? null,
      formatLoad: formatSetLoad,
    })
  }

  if (name === 'search_exercises') {
    const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
    const eq = typeof args.equipment === 'string' ? args.equipment.trim().toLowerCase() : ''
    const bp = typeof args.bodyPart === 'string' ? args.bodyPart.trim().toLowerCase() : ''
    const cat = typeof args.category === 'string' ? args.category.trim().toLowerCase() : ''
    const diff = typeof args.difficulty === 'string' ? args.difficulty.trim().toLowerCase() : ''
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.min(100, Math.max(1, Math.floor(args.limit))) : 20

    const results: unknown[] = []

    for (const c of CORE_EXERCISES_META) {
      if (eq && !matchesEquipment(c.equipment, eq)) continue
      if (bp && c.bodyPart !== bp) continue
      if (cat && cat !== 'strength') continue
      if (diff) continue
      if (q && !c.name.toLowerCase().includes(q) && String(c.id) !== q) continue
      results.push({ id: c.id, name: c.name, equipment: c.equipment, bodyPart: c.bodyPart, category: 'strength', source: 'core' })
    }

    const repdb = await getCatalog(ctx.assets, ctx.requestUrl)
    for (const e of repdb) {
      const itemEq = (e.equipment ?? 'bodyweight').toLowerCase()
      if (eq && !matchesEquipment(itemEq, eq)) continue
      if (bp && (e.body_part ?? '').toLowerCase() !== bp) continue
      if (cat && (e.category ?? '').toLowerCase() !== cat) continue
      if (diff && (e.difficulty ?? '').toLowerCase() !== diff) continue
      if (q) {
        const hay = `${e.id} ${e.name_en} ${(e.primary_muscles ?? []).join(' ')} ${itemEq}`.toLowerCase()
        if (!hay.includes(q)) continue
      }
      results.push({
        id: e.id,
        name: e.name_en,
        equipment: itemEq,
        bodyPart: e.body_part ?? null,
        category: e.category ?? 'strength',
        difficulty: e.difficulty ?? null,
        primaryMuscles: e.primary_muscles ?? [],
        met: e.met ?? 4.0,
        source: 'repdb',
      })
    }

    return { count: Math.min(results.length, limit), totalMatches: results.length, exercises: results.slice(0, limit) }
  }

  if (name === 'save_plan') {
    const planName = typeof args.name === 'string' ? args.name.trim().slice(0, 80) : ''
    if (!planName) throw new Error('Plan name is required.')
    if (!Array.isArray(args.items) || args.items.length === 0 || args.items.length > 30) {
      throw new Error('Plan must contain between 1 and 30 exercises.')
    }
    const repdb = await getCatalog(ctx.assets, ctx.requestUrl)
    const validRepDbIds = repdb.length > 0 ? new Set(repdb.map((e) => e.id)) : null

    const cleanItems = args.items.map((raw, idx) => {
      if (!raw || typeof raw !== 'object') throw new Error(`Invalid item at index ${idx}.`)
      const it = raw as Record<string, unknown>
      const exId = it.exerciseId
      if (typeof exId === 'number') {
        if (!Number.isInteger(exId) || !VALID_CORE_EXERCISE_IDS.has(exId)) {
          throw new Error(`Unknown numeric exerciseId ${exId} at index ${idx}. Use search_exercises to find valid IDs.`)
        }
      } else if (typeof exId === 'string') {
        if (!/^[0-9a-zA-Z_-]{1,80}$/.test(exId) || (validRepDbIds && !validRepDbIds.has(exId))) {
          throw new Error(`Unknown exerciseId "${exId}" at index ${idx}. Use search_exercises to find valid IDs.`)
        }
      } else {
        throw new Error(`Invalid exerciseId at index ${idx}.`)
      }
      const sets = Number(it.sets)
      const repMin = Number(it.repMin)
      const repMax = Number(it.repMax)
      const rest = it.rest === undefined ? 60 : Number(it.rest)
      if (!Number.isInteger(sets) || sets < 1 || sets > 10) throw new Error(`Invalid sets at index ${idx}.`)
      if (!Number.isInteger(repMin) || repMin < 1 || repMin > 600) throw new Error(`Invalid repMin at index ${idx}.`)
      if (!Number.isInteger(repMax) || repMax < repMin || repMax > 600) throw new Error(`Invalid repMax at index ${idx}.`)
      if (!Number.isInteger(rest) || rest < 0 || rest > 600) throw new Error(`Invalid rest at index ${idx}.`)
      const per = it.per === 'side' || it.per === 'leg' ? it.per : ''
      const givenType = it.loadType === 'weight' || it.loadType === 'band' || it.loadType === 'bodyweight' ? it.loadType : undefined
      // Without a type, the app would guess it from earlier workouts and could drop the weight or band.
      const loadType = givenType ?? (typeof it.weight === 'number' ? 'weight' : Number.isInteger(it.band) ? 'band' : undefined)
      const band = Number.isInteger(it.band) && Number(it.band) >= 0 && Number(it.band) <= 5 ? Number(it.band) : undefined
      const weight =
        loadType !== 'bodyweight' && typeof it.weight === 'number' && Number.isFinite(it.weight) && it.weight > 0 && it.weight <= 1000
          ? Math.round(it.weight * 100) / 100
          : undefined
      const weightUnit = it.weightUnit === 'kg' || it.weightUnit === 'lb' ? it.weightUnit : undefined
      return {
        exerciseId: exId,
        sets,
        repMin,
        repMax,
        ...(it.timed === true ? { timed: true } : {}),
        per,
        rest,
        ...(loadType ? { loadType } : {}),
        ...(band !== undefined ? { band } : {}),
        ...(weight !== undefined ? { weight, weightUnit: weightUnit ?? 'kg' } : {}),
      }
    })

    const id = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : `plan-${crypto.randomUUID().slice(0, 8)}`
    const notes = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim().slice(0, 200) : null
    const now = Date.now()

    const existing = await db
      .prepare('SELECT * FROM custom_plans WHERE id = ?1 AND user_id = ?2')
      .bind(id, userId)
      .first<PlanRow>()

    if (!existing) {
      const countRow = await db
        .prepare('SELECT COUNT(*) as n FROM custom_plans WHERE user_id = ?1')
        .bind(userId)
        .first<{ n: number }>()
      if ((countRow?.n ?? 0) >= 10) {
        throw new Error('Maximum of 10 custom plans reached. Delete or update an existing plan instead.')
      }
    }

    // Saving sets the plan's loads again, so an exercise sent without one gets the load it has now.
    const [current] = existing ? await withCurrentLoads(db, userId, [existing]) : []
    const items = cleanItems.map((item, i) => {
      if (!current || item.loadType) return item
      const same = (x: { exerciseId: ExerciseId }) => canonicalExerciseId(x.exerciseId) === canonicalExerciseId(item.exerciseId)
      const now = current.items.filter(same)[cleanItems.slice(0, i).filter(same).length]
      if (!now) return item
      const { loadType, band, weight, weightUnit } = now
      return JSON.parse(JSON.stringify({ ...item, loadType, band, weight, weightUnit })) as CustomPlanItem
    })

    await db
      .prepare(
        `INSERT INTO custom_plans (id, user_id, name, notes, items_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           notes = excluded.notes,
           items_json = excluded.items_json,
           updated_at = excluded.updated_at
         WHERE custom_plans.user_id = excluded.user_id`,
      )
      .bind(id, userId, planName, args.notes === undefined ? (existing?.notes ?? null) : notes, JSON.stringify(items), existing?.created_at ?? now, now)
      .run()

    return { ok: true, id, name: planName, exerciseCount: cleanItems.length }
  }

  if (name === 'schedule_workout') {
    const date = args.date
    const planId = typeof args.planId === 'string' ? args.planId.trim() : ''
    if (!isCalendarDate(date)) throw new Error('date must be a valid yyyy-mm-dd calendar date.')
    if (!planId) throw new Error('planId is required.')

    const plan = await db
      .prepare('SELECT id, name FROM custom_plans WHERE id = ?1 AND user_id = ?2')
      .bind(planId, userId)
      .first<{ id: string; name: string }>()
    if (!plan) throw new Error(`Custom plan "${planId}" not found for this user.`)

    const note = typeof args.note === 'string' && args.note.trim() ? args.note.trim().slice(0, 120) : undefined
    const settingsRow = await db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?1')
      .bind(`settings:${userId}`)
      .first<SettingsRow>()
    const settings = settingsRow ? (JSON.parse(settingsRow.value_json) as Record<string, unknown>) : {}
    const schedule =
      settings.schedule && typeof settings.schedule === 'object' && !Array.isArray(settings.schedule)
        ? { ...(settings.schedule as Record<string, unknown>) }
        : {}

    const entry = {
      date,
      kind: 'Custom',
      planId: plan.id,
      planName: plan.name,
      ...(note ? { note } : {}),
    }
    schedule[date] = entry
    settings.schedule = schedule
    // Clients keep whichever settings copy has the newer change time.
    settings.updatedAt = Date.now()

    await db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .bind(`settings:${userId}`, JSON.stringify(settings), Date.now())
      .run()

    return { ok: true, scheduled: entry }
  }

  if (name === 'unschedule_workout') {
    const date = args.date
    if (!isCalendarDate(date)) throw new Error('date must be a valid yyyy-mm-dd calendar date.')

    const settingsRow = await db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?1')
      .bind(`settings:${userId}`)
      .first<SettingsRow>()
    if (!settingsRow) return { ok: true, removed: false, date }

    const settings = JSON.parse(settingsRow.value_json) as Record<string, unknown>
    const schedule =
      settings.schedule && typeof settings.schedule === 'object' && !Array.isArray(settings.schedule)
        ? { ...(settings.schedule as Record<string, unknown>) }
        : {}
    const existed = Object.prototype.hasOwnProperty.call(schedule, date)
    delete schedule[date]
    settings.schedule = schedule
    // Clients keep whichever settings copy has the newer change time.
    settings.updatedAt = Date.now()

    await db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .bind(`settings:${userId}`, JSON.stringify(settings), Date.now())
      .run()

    return { ok: true, removed: existed, date }
  }

  throw new Error(`Unhandled tool: ${name}`)
}

async function handleRpc(ctx: McpContext, msg: JsonRpcRequest): Promise<Record<string, unknown> | null> {
  const id = msg.id ?? null
  const method = msg.method

  // Notifications have no id and expect no JSON-RPC response body
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {}, prompts: {} },
        serverInfo: { name: 'formarc', version: '1.2.0' },
      },
    }
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }

  if (method === 'tools/list') {
    const visible = TOOLS.filter((t) => !t.write || ctx.canWrite).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }))
    return { jsonrpc: '2.0', id, result: { tools: visible } }
  }

  if (method === 'prompts/list') {
    return { jsonrpc: '2.0', id, result: { prompts: [{ name: 'weekly_checkin', title: 'Weekly check-in', description: CHECKIN_DESCRIPTION }] } }
  }

  if (method === 'prompts/get') {
    if (msg.params?.name !== 'weekly_checkin') {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown prompt: ${String(msg.params?.name)}` } }
    }
    return {
      jsonrpc: '2.0',
      id,
      result: { description: CHECKIN_DESCRIPTION, messages: [{ role: 'user', content: { type: 'text', text: CHECKIN_PROMPT } }] },
    }
  }

  if (method === 'tools/call') {
    const params = msg.params ?? {}
    const toolName = typeof params.name === 'string' ? params.name : ''
    const toolArgs =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {}
    try {
      const data = await runTool(ctx, toolName, toolArgs)
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
        },
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Tool execution failed.'
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: message }],
        },
      }
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${String(method)}` },
  }
}

export const MCP_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id',
}

export async function handleMcpPost(request: Request, ctx: McpContext): Promise<Response> {
  const payload = await request.json().catch(() => null)
  if (!payload || typeof payload !== 'object') {
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON.' } }),
      {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...MCP_CORS_HEADERS },
      },
    )
  }

  if (Array.isArray(payload)) {
    const replies = (await Promise.all(payload.map((m) => handleRpc(ctx, m as JsonRpcRequest)))).filter(Boolean)
    if (replies.length === 0) {
      return new Response(null, { status: 202, headers: { 'cache-control': 'no-store', ...MCP_CORS_HEADERS } })
    }
    return new Response(JSON.stringify(replies), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...MCP_CORS_HEADERS },
    })
  }

  const reply = await handleRpc(ctx, payload as JsonRpcRequest)
  if (!reply) {
    return new Response(null, { status: 202, headers: { 'cache-control': 'no-store', ...MCP_CORS_HEADERS } })
  }
  return new Response(JSON.stringify(reply), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...MCP_CORS_HEADERS },
  })
}
