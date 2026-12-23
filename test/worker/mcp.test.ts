import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('MCP weekly check-in', () => {
  // Monday 5 January to Sunday 11 January 2026.
  const at = (date: string) => Date.parse(`${date}T12:00:00Z`)
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-01-12') })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const top = { ...kg(40), reps: 12 }
  const scheduled = (...dates: string[]) =>
    Object.fromEntries(dates.map((date) => [date, { date, kind: 'Custom', planId: 'p1', planName: 'Push' }]))

  it('puts the week next to the one before it and shows what comes next', async () => {
    const { tool, push } = await setUp('read')
    await push({
      settings: { ...DEFAULT_SETTINGS, timeZone: 'Europe/Budapest', updatedAt: 5, schedule: scheduled('2026-01-05', '2026-01-07', '2026-01-09', '2026-01-12') },
      customPlans: [plan([item()], at('2025-12-01'))],
      tracking: ['2025-12-30.weight:82', '2026-01-06.weight:81', '2026-01-08.weight:80.5', '2026-01-08.walk:4'].map((x) => {
        const [id, value] = x.split(':')
        return { kind: 'body', id, updatedAt: 5, value: Number(value) }
      }),
      sessions: [
        workout(at('2025-12-30'), 'bench-press', kg(40)),
        workout(at('2026-01-05'), 'bench-press', kg(40), { effort: 7 }),
        // 23:30 UTC on Wednesday is Thursday in Budapest.
        workout(Date.parse('2026-01-07T23:30:00Z'), 'bench-press', top, { effort: 8, notes: 'Good' }),
      ],
    })
    const r = await tool('get_weekly_checkin', { weekOf: '2026-01-10' })
    expect(r).toMatchObject({
      weekIsOver: true,
      week: { from: '2026-01-05', to: '2026-01-11', workouts: 2, sets: 4, averageEffortRpe: 7.5, setsByBodyPart: { chest: 4 }, averageWeightKg: 80.8, walkedKm: 4, walkDaysRecorded: 1 },
      previousWeek: { from: '2025-12-29', to: '2026-01-04', workouts: 1, averageWeightKg: 82, walkedKm: null },
      workouts: [{ date: '2026-01-05' }, { date: '2026-01-08', notes: 'Good', exercises: [{ name: 'Bench Press' }] }],
      program: null,
      nextWeek: { from: '2026-01-12', to: '2026-01-18', recoverDays: [], scheduled: [{ date: '2026-01-12', workout: 'Push', planId: 'p1' }] },
    })
    expect(r.scheduled).toEqual([
      { date: '2026-01-05', workout: 'Push', status: 'done' },
      { date: '2026-01-07', workout: 'Push', status: 'done', doneOn: '2026-01-08' },
      { date: '2026-01-09', workout: 'Push', status: 'missed' },
    ])
  })

  it('names exercises ready for a heavier load, but not before a Recover week', async () => {
    const { tool, push } = await setUp('read')
    const settings = { ...DEFAULT_SETTINGS, updatedAt: 5 }
    const last = workout(at('2026-01-07'), 'bench-press', {}, { exercises: [{ slotId: '1', exerciseId: 'bench-press', sets: [{ band: 0, done: true, ...top }, { band: 0, done: true, ...top }] }] })
    await push({ settings, customPlans: [plan([item(), item({ exerciseId: 'band-pull-apart' })], at('2025-12-01'))], sessions: [last] })
    expect((await tool('get_weekly_checkin', { weekOf: '2026-01-07' })).readyForMore).toEqual([
      {
        planId: 'p1', plan: 'Push', item: 1, exerciseId: 'bench-press', name: 'Bench Press',
        lastSets: [{ reps: 12, load: '40 kg' }, { reps: 12, load: '40 kg' }], suggestedLoads: ['42.5 kg', '42.5 kg'],
      },
    ])
    // The eighth week of the cycle starts on 12 January.
    await push({ settings: { ...settings, updatedAt: 6, programStart: '2025-11-24' } })
    expect(await tool('get_weekly_checkin', { weekOf: '2026-01-07' })).toMatchObject({ readyForMore: [], nextWeek: { recoverDays: { length: 7 } } })
  })

  it('goes by the days of the workouts when the Recover week starts midweek', async () => {
    const { tool, push } = await setUp('read')
    const sets = [{ band: 0, done: true, ...top }, { band: 0, done: true, ...top }]
    await push({
      customPlans: [plan([item()], at('2025-12-01'))],
      sessions: [workout(at('2026-01-07'), 'bench-press', {}, { exercises: [{ slotId: '1', exerciseId: 'bench-press', sets }] })],
    })
    // The eighth week of the cycle starts on Thursday 15 January.
    const checkin = async (updatedAt: number, ...dates: string[]) => {
      await push({ settings: { ...DEFAULT_SETTINGS, updatedAt, programStart: '2025-11-27', schedule: scheduled(...dates) } })
      return tool<{ readyForMore: Obj[]; nextWeek: Obj }>('get_weekly_checkin', { weekOf: '2026-01-07' })
    }
    const late = await checkin(6, '2026-01-16')
    expect(late.nextWeek.recoverDays).toEqual(['2026-01-15', '2026-01-16', '2026-01-17', '2026-01-18'])
    expect(late.readyForMore).toEqual([])
    expect((await checkin(7, '2026-01-13', '2026-01-16')).readyForMore).toHaveLength(1)
  })

  it('suggests a heavier load from the latest workouts, and none for a week long ago', async () => {
    const { tool, push } = await setUp('read')
    const both = (set: Obj) => ({ exercises: [{ slotId: '1', exerciseId: 'bench-press', sets: [{ band: 0, done: true, ...set }, { band: 0, done: true, ...set }] }] })
    await push({ customPlans: [plan([item()], at('2025-12-01'))], sessions: [workout(at('2026-01-07'), 'bench-press', {}, both(top))] })
    const ready = async (now: string) => {
      vi.setSystemTime(at(now))
      return (await tool('get_weekly_checkin', { weekOf: '2026-01-07' })).readyForMore
    }
    expect(await ready('2026-01-13')).toHaveLength(1)
    expect(await ready('2026-01-20')).toEqual([])
    // Lifted heavier on Monday already, so the suggestion of the week before is out of date.
    await push({ sessions: [workout(at('2026-01-12'), 'bench-press', {}, both({ ...kg(42.5), reps: 9 }))] })
    expect(await ready('2026-01-13')).toEqual([])
  })

  it('uses earlier loads for a plan that was saved later without any', async () => {
    const { tool, push } = await setUp('read')
    const sets = [{ band: 0, done: true, ...top }, { band: 0, done: true, ...top }]
    const noLoad = item({ loadType: undefined, weight: undefined, weightUnit: undefined })
    await push({
      customPlans: [plan([noLoad], at('2026-01-09'))],
      sessions: [workout(at('2026-01-07'), 'bench-press', {}, { exercises: [{ slotId: '1', exerciseId: 'bench-press', sets }] })],
    })
    expect(await tool('get_weekly_checkin', { weekOf: '2026-01-07' })).toMatchObject({ readyForMore: [{ suggestedLoads: ['42.5 kg', '42.5 kg'] }] })
  })

  it('shows the program targets of both weeks', async () => {
    const { tool, push } = await setUp('read')
    const value = {
      name: 'Winter', startDate: '2026-01-07', endDate: '2026-01-18', days: [{ planId: 'p1', planName: 'Push' }, null, { planId: 'p1', planName: 'Push' }],
      weeks: [{ focus: 'Start', walkKm: 20 }], breaks: [{ from: '2026-01-14', to: '2026-01-15', label: 'Trip' }], startWeightKg: 82, targetWeightKg: 80,
    }
    await push({ tracking: [{ kind: 'program', id: 'winter', updatedAt: 5, value }] })
    expect(await tool('get_weekly_checkin', { weekOf: '2026-01-05' })).toMatchObject({
      program: { week: 1, weekCount: 2, focus: 'Start', plannedWorkouts: 1, weightTargetKg: 81, walkTargetKm: 20, breaks: [] },
      nextWeek: { program: { week: 2, plannedWorkouts: 1, weightTargetKg: 80, breaks: ['Trip'] } },
    })
    await expect(tool('get_weekly_checkin', { weekOf: 'monday' })).rejects.toThrow('weekOf')
  })

  it('takes the last finished week, and the current one on a Sunday', async () => {
    const { tool } = await setUp('read')
    const from = async (now: string) => {
      vi.setSystemTime(at(now))
      return ((await tool('get_weekly_checkin')).week as Obj).from
    }
    expect(await from('2026-01-11')).toBe('2026-01-05')
    expect(await from('2026-01-12')).toBe('2026-01-05')
    expect(await from('2026-01-17')).toBe('2026-01-05')
  })

  it('offers the check-in as a prompt', async () => {
    const { rpc } = await setUp('read')
    expect(await rpc('prompts/list')).toMatchObject({ prompts: [{ name: 'weekly_checkin' }] })
    const { messages } = (await rpc('prompts/get', { name: 'weekly_checkin' })) as { messages: { content: { text: string } }[] }
    expect(messages[0].content.text).toContain('get_weekly_checkin')
  })
})
