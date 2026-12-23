import { describe, expect, it } from 'vitest'
import { createCustomSession } from '../../src/lib/session'
import { DEFAULT_SETTINGS } from '../../src/lib/types'
import type { CustomPlan, CustomPlanItem, Session } from '../../src/lib/types'
import { call, makeEnv, register } from './helpers'

const DAY = 86_400_000
const LIBRARY = [
  { id: 'banded-squat', name_en: 'Banded Squat', equipment: 'loop_band', body_part: 'upper_legs' },
  { id: 'band-pull-apart', name_en: 'Band Pull Apart', equipment: 'resistance_band', body_part: 'back' },
  { id: 'bench-press', name_en: 'Bench Press', equipment: 'barbell', body_part: 'chest' },
]

type Obj = Record<string, unknown>

async function setUp(scopes = 'read,write') {
  const env = makeEnv({ ASSETS: { fetch: async () => Response.json(LIBRARY) } as unknown as Fetcher })
  const { cookie } = await register(env, 'alice')
  const { token } = (await (await call(env, '/api/tokens', { method: 'POST', cookie, body: { scopes } })).json()) as { token: string }
  const rpc = async (method: string, params?: Obj) => {
    const res = await call(env, '/mcp', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: '2.0', id: 1, method, params } })
    return ((await res.json()) as { result: Obj }).result
  }
  const tool = async <T = Obj>(name: string, args: Obj = {}): Promise<T> => {
    const r = (await rpc('tools/call', { name, arguments: args })) as { isError?: boolean; content: { text: string }[]; structuredContent: T }
    if (r.isError) throw new Error(r.content[0].text)
    return r.structuredContent
  }
  const push = async (body: Obj) => expect(await (await call(env, '/api/sync/push', { method: 'POST', cookie, body })).json()).toMatchObject({ ok: true })
  const pull = async () => (await (await call(env, '/api/sync', { cookie })).json()) as { sessions: Session[]; customPlans: CustomPlan[] }
  return { rpc, tool, push, pull }
}

const item = (over: Partial<CustomPlanItem> = {}): CustomPlanItem => ({
  exerciseId: 'bench-press', sets: 2, repMin: 8, repMax: 12, per: '', rest: 60, loadType: 'weight', weight: 40, weightUnit: 'kg', ...over,
})
const plan = (items: CustomPlanItem[], at: number): CustomPlan => ({ id: 'p1', name: 'Push', notes: 'Slow', items, createdAt: at, updatedAt: at })
const workout = (at: number, exerciseId: string | number, set: Obj, over: Obj = {}) => ({
  id: `s${at}`, workout: 'Custom', planId: 'p1', planName: 'Push', startedAt: at, endedAt: at + 1000, durationSec: 1, week: 3,
  warmupDone: true, cooldownDone: true,
  exercises: [{ slotId: '1', exerciseId, sets: [{ band: 0, done: true, reps: 10, ...set }, { band: 0, done: true, reps: 9, ...set }] }],
  ...over,
})
const kg = (weight: number) => ({ loadType: 'weight', weight, weightUnit: 'kg' })

describe('MCP plans', () => {
  it('keeps the loads last lifted when an assistant edits a plan', async () => {
    const { tool, push, pull } = await setUp()
    const now = Date.now()
    await push({ customPlans: [plan([item()], now - 3 * DAY)], sessions: [workout(now - DAY, 'bench-press', kg(47.5))] })

    const { plans } = await tool<{ plans: CustomPlan[] }>('list_plans')
    await tool('save_plan', { id: 'p1', name: 'Push', items: plans[0].items.map((x) => ({ ...x, repMax: 10 })) })

    const saved = await pull()
    expect(saved.customPlans[0].items[0]).toMatchObject({ repMax: 10, weight: 47.5 })
    const start = createCustomSession(saved.customPlans[0], saved.sessions, DEFAULT_SETTINGS, 0, 0)
    expect(start.exercises[0].sets.map((s) => s.weight)).toEqual([47.5, 47.5])
  })
})

describe('MCP plan edits', () => {
  it('keeps the current load and notes when they are not sent', async () => {
    const { tool, push, pull } = await setUp()
    const now = Date.now()
    await push({ customPlans: [plan([item(), item({ weight: 20 })], now - 3 * DAY)] })
    const reps = { exerciseId: 'bench-press', sets: 2, repMin: 5, repMax: 8 }
    await tool('save_plan', { id: 'p1', name: 'Push', items: [reps, { ...reps, weight: 22.25 }, reps] })
    const [saved] = (await pull()).customPlans
    expect(saved.notes).toBe('Slow')
    expect(saved.items.map((x) => [x.loadType, x.weight])).toEqual([['weight', 40], ['weight', 22.25], [undefined, undefined]])
    await tool('save_plan', { id: 'p1', name: 'Push', notes: '', items: [{ ...reps, band: 2 }] })
    expect((await pull()).customPlans[0]).toMatchObject({ items: [{ loadType: 'band', band: 2 }] })
    expect((await pull()).customPlans[0].notes ?? null).toBeNull()
  })
})

describe('MCP exercise history', () => {
  it('includes workouts saved under the old exercise number', async () => {
    const { tool, push } = await setUp()
    const now = Date.now()
    await push({ sessions: [workout(now - 2 * DAY, 16, { band: 1 }), workout(now - DAY, 'banded-squat', { band: 2 })] })
    for (const exerciseId of ['banded-squat', 16, '16']) {
      expect(await tool('get_exercise_progress', { exerciseId })).toMatchObject({ exerciseId: 'banded-squat', sessionsCount: 2 })
    }
  })

  it('names the unit of the heaviest weight', async () => {
    const { tool, push } = await setUp()
    const sets = [{ reps: 5, band: 0, done: true, ...kg(50) }, { reps: 5, band: 0, done: true, weight: 90, weightUnit: 'lb' }]
    await push({ sessions: [workout(Date.now() - DAY, 'bench-press', {}, { exercises: [{ slotId: '1', exerciseId: 'bench-press', sets }] })] })
    expect(await tool('get_exercise_progress', { exerciseId: 'bench-press' })).toMatchObject({ history: [{ maxWeight: 50, maxWeightUnit: 'kg' }] })
  })
})

describe('MCP exercise search', () => {
  it('finds every kind of band with one filter', async () => {
    const { tool } = await setUp()
    const ids = async (equipment: string) =>
      (await tool<{ exercises: { id: string | number }[] }>('search_exercises', { equipment, limit: 100 })).exercises.map((x) => x.id)
    for (const name of ['band', 'resistance_band', 'Resistance Bands']) {
      expect(await ids(name)).toEqual(expect.arrayContaining([1, 'banded-squat', 'band-pull-apart']))
      expect(await ids(name)).not.toContain('bench-press')
    }
    expect(await ids('loop_band')).toEqual(['banded-squat'])
    expect(await tool('search_exercises', { equipment: 'band', limit: 2 })).toMatchObject({ count: 2, totalMatches: 18 })
  })
})

describe('MCP programs and body data', () => {
  const at = (date: string) => Date.parse(`${date}T12:00:00Z`)
  const program = (id: string, startDate: string, endDate: string) => ({
    kind: 'program', id, updatedAt: 5,
    value: {
      name: id, startDate, endDate, days: [{ planId: 'p1', planName: 'Push' }, null, { planId: 'p1', planName: 'Push' }],
      weeks: [{ focus: 'Start', walkKm: 20 }], breaks: [{ from: '2026-01-14', to: '2026-01-15', label: 'Trip' }], startWeightKg: 82, targetWeightKg: 80,
    },
  })
  const body = (id: string, value: number) => ({ kind: 'body', id, updatedAt: 5, value })

  it('shows planned and done work of each program week', async () => {
    const { tool, push } = await setUp('read')
    await push({
      // Monday 5 January to Sunday 18 January.
      tracking: [program('winter', '2026-01-05', '2026-01-18'), program('old', '2025-01-06', '2025-01-12'), body('2026-01-06.weight', 81), body('2026-01-07.weight', 82), body('2026-01-06.walk', 5)],
      sessions: [workout(at('2026-01-05'), 'bench-press', kg(40)), workout(at('2026-01-06'), 'bench-press', kg(40), { planId: 'other' })],
    })
    const all = await tool<{ count: number; programs: Obj[] }>('list_programs')
    expect(all.programs.map((p) => [p.id, p.status, 'weeks' in p])).toEqual([['winter', 'finished', false], ['old', 'finished', false]])
    const { programs } = await tool<{ programs: Obj[] }>('list_programs', { programId: 'winter' })
    expect(programs[0].weeks).toEqual([
      { week: 1, from: '2026-01-05', to: '2026-01-11', focus: 'Start', breaks: [], plannedWorkouts: 2, doneWorkouts: 1, weightTargetKg: 81, averageWeightKg: 81.5, walkTargetKm: 20, walkedKm: 5 },
      { week: 2, from: '2026-01-12', to: '2026-01-18', focus: null, breaks: ['Trip'], plannedWorkouts: 1, doneWorkouts: 0, weightTargetKg: 80, averageWeightKg: null, walkTargetKm: null, walkedKm: null },
    ])
    await expect(tool('list_programs', { programId: 'nope' })).rejects.toThrow('not found')
  })

  it('saves, reads, replaces and deletes body values', async () => {
    const { tool } = await setUp()
    await tool('log_body_entry', { date: '2026-01-05', weight: 82, waist: 90 })
    expect(await tool('log_body_entry', { date: '2026-01-05', weight: 81.5 })).toMatchObject({ saved: [{ metric: 'weight', value: 81.5, unit: 'kg', previous: 82 }] })
    await tool('log_body_entry', { date: '2026-01-07', weight: 81, walk: 4.2 })
    await tool('log_body_entry', { date: '2026-01-05', waist: null })
    expect(await tool('get_body_metrics', { to: '2026-01-31' })).toMatchObject({
      from: '2025-11-03',
      days: [{ date: '2026-01-05', weight: 81.5 }, { date: '2026-01-07', weight: 81, walk: 4.2 }],
      summary: [{ metric: 'weight', change: -0.5 }, { metric: 'walk', total: 4.2 }],
    })
  })

  it('refuses values the app would not keep', async () => {
    const { tool } = await setUp()
    await expect(tool('log_body_entry', { weight: 5 })).rejects.toThrow('weight must be')
    await expect(tool('log_body_entry', { weigth: 80 })).rejects.toThrow('Unknown metric')
    await expect(tool('log_body_entry', { date: '2999-01-01', weight: 80 })).rejects.toThrow('future')
    await expect(tool('log_body_entry', {})).rejects.toThrow('at least one')
  })

  it('hides and refuses writing with a read-only token', async () => {
    const { rpc, tool } = await setUp('read')
    const { tools } = (await rpc('tools/list')) as unknown as { tools: { name: string }[] }
    expect(tools.map((x) => x.name)).toEqual(expect.arrayContaining(['list_programs', 'get_body_metrics']))
    expect(tools.map((x) => x.name)).not.toContain('log_body_entry')
    await expect(tool('log_body_entry', { weight: 80 })).rejects.toThrow('Read & Write')
  })
})
