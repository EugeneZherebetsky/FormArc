import { describe, expect, it } from 'vitest'
import { call, makeEnv, register } from './helpers'

const session = (id: string, endedAt = 2_000) => ({
  id,
  workout: 'Custom',
  startedAt: 1_000,
  endedAt,
  durationSec: 60,
  week: 1,
  exercises: [{ exerciseId: 1, sets: [] }],
})
const plan = (id: string, name = 'Plan', updatedAt = 1_000) => ({
  id,
  name,
  items: [{ exerciseId: 1, sets: 3, reps: '10', rest: 60 }],
  createdAt: 1_000,
  updatedAt,
})

interface SyncBody {
  sessions: { id: string }[]
  customPlans: { id: string; name: string }[]
  settings: Record<string, unknown> | null
  deletions: { sessions: Record<string, number>; plans: Record<string, number> }
}

async function pull(env: ReturnType<typeof makeEnv>, cookie: string): Promise<SyncBody> {
  return (await (await call(env, '/api/sync', { cookie })).json()) as SyncBody
}

describe('sync', () => {
  it('round-trips sessions, plans and settings for one user', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const push = await call(env, '/api/sync/push', {
      method: 'POST',
      cookie,
      body: { sessions: [session('s1')], customPlans: [plan('p1')], settings: { units: 'kg' } },
    })
    expect(push.status).toBe(200)
    const data = await pull(env, cookie)
    expect(data.sessions.map((s) => s.id)).toEqual(['s1'])
    expect(data.customPlans.map((p) => p.id)).toEqual(['p1'])
    expect(data.settings).toEqual({ units: 'kg' })
  })

  it('keeps each user’s data isolated', async () => {
    const env = makeEnv()
    const a = await register(env, 'alice')
    const b = await register(env, 'bob')
    await call(env, '/api/sync/push', { method: 'POST', cookie: a.cookie, body: { sessions: [session('s1')], customPlans: [plan('p1')], settings: { x: 1 } } })
    const bob = await pull(env, b.cookie)
    expect(bob.sessions).toEqual([])
    expect(bob.customPlans).toEqual([])
    expect(bob.settings).toBeNull()
  })

  it('does not let one user overwrite another user’s session by reusing its id', async () => {
    const env = makeEnv()
    const a = await register(env, 'alice')
    const b = await register(env, 'bob')
    await call(env, '/api/sessions', { method: 'POST', cookie: a.cookie, body: session('shared') })
    await call(env, '/api/sessions', { method: 'POST', cookie: b.cookie, body: { ...session('shared'), durationSec: 999 } })
    const row = await env.DB.prepare('SELECT duration_sec FROM sessions WHERE id = ?1').bind('shared').first<{ duration_sec: number }>()
    expect(row?.duration_sec).toBe(60)
  })

  it('does not let one user overwrite another user’s plan by reusing its id', async () => {
    const env = makeEnv()
    const a = await register(env, 'alice')
    const b = await register(env, 'bob')
    await call(env, '/api/plans', { method: 'POST', cookie: a.cookie, body: plan('shared', 'Alice plan') })
    await call(env, '/api/plans', { method: 'POST', cookie: b.cookie, body: plan('shared', 'Hijacked') })
    const alice = await pull(env, a.cookie)
    expect(alice.customPlans.map((p) => p.name)).toEqual(['Alice plan'])
  })

  it('a deletion wins over an older copy pushed later from another device', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await call(env, '/api/sync/push', { method: 'POST', cookie, body: { sessions: [session('s1', 2_000)] } })
    await call(env, '/api/sync/push', { method: 'POST', cookie, body: { deletions: { sessions: { s1: 5_000 } } } })
    await call(env, '/api/sync/push', { method: 'POST', cookie, body: { sessions: [session('s1', 2_000)] } })
    const data = await pull(env, cookie)
    expect(data.sessions).toEqual([])
    expect(data.deletions.sessions.s1).toBe(5_000)
  })

  it('caps custom plans at 10 per user', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    for (let i = 0; i < 10; i++) {
      const res = await call(env, '/api/plans', { method: 'POST', cookie, body: plan(`p${i}`) })
      expect(res.status).toBe(200)
    }
    expect((await call(env, '/api/plans', { method: 'POST', cookie, body: plan('p10') })).status).toBe(400)
    const pushed = await call(env, '/api/sync/push', { method: 'POST', cookie, body: { customPlans: [plan('p11')] } })
    expect(pushed.status).toBe(200)
    expect(((await pushed.json()) as { skippedPlans: string[] }).skippedPlans).toEqual(['p11'])
    expect((await pull(env, cookie)).customPlans).toHaveLength(10)
    // Updating an existing plan is still allowed at the cap.
    expect((await call(env, '/api/plans', { method: 'POST', cookie, body: plan('p0', 'Renamed') })).status).toBe(200)
  })

  it('saves workouts and settings even when a plan in the same push is over the limit', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await call(env, '/api/sync/push', { method: 'POST', cookie, body: { customPlans: Array.from({ length: 10 }, (_, i) => plan(`p${i}`)) } })
    const res = await call(env, '/api/sync/push', {
      method: 'POST',
      cookie,
      body: { sessions: [session('s1')], customPlans: [plan('extra', 'Extra', 9_000), plan('p0', 'Renamed', 9_000)], settings: { units: 'lb' } },
    })
    expect(res.status).toBe(200)
    const data = await pull(env, cookie)
    expect(data.sessions.map((s) => s.id)).toEqual(['s1'])
    expect(data.settings).toEqual({ units: 'lb' })
    expect(data.customPlans.find((p) => p.id === 'p0')?.name).toBe('Renamed')
    expect(data.customPlans.some((p) => p.id === 'extra')).toBe(false)
  })

  it('rejects malformed payloads', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    expect((await call(env, '/api/sessions', { method: 'POST', cookie, body: { id: 'x' } })).status).toBe(400)
    expect((await call(env, '/api/plans', { method: 'POST', cookie, body: { id: 'p', name: ' ', items: [] } })).status).toBe(400)
    expect((await call(env, '/api/settings', { method: 'PUT', cookie, body: [1, 2] })).status).toBe(400)
  })
})
