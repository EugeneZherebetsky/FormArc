import { describe, expect, it } from 'vitest'
import { mergeSettings, settleSession, settleTime } from '../../src/lib/sync'
import { DEFAULT_SETTINGS } from '../../src/lib/types'
import type { Session } from '../../src/lib/types'
import { call, makeEnv, register } from './helpers'

const session = (id: string, endedAt = 2_000) => ({
  id,
  workout: 'Custom',
  startedAt: 1_000,
  endedAt,
  durationSec: 60,
  week: 1,
  exercises: [{ slotId: '1', exerciseId: 1, sets: [{ reps: 10, band: 2, done: true }] }],
})
const plan = (id: string, name = 'Plan', updatedAt = 1_000) => ({
  id,
  name,
  items: [{ exerciseId: 1, sets: 3, repMin: 8, repMax: 12, per: '', rest: 60 }],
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

  const push = async (env: ReturnType<typeof makeEnv>, cookie: string, body: unknown) =>
    (await (await call(env, '/api/sync/push', { method: 'POST', cookie, body })).json()) as {
      rejected: { sessions: string[]; plans: string[]; settings: boolean }
      stale: { plans: string[]; settings: boolean }
    }

  it('keeps the newer plan when an older copy arrives later', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await push(env, cookie, { customPlans: [plan('p1', 'New', 5_000)] })
    expect((await push(env, cookie, { customPlans: [plan('p1', 'Old', 4_000)] })).stale.plans).toEqual(['p1'])
    const single = await call(env, '/api/plans', { method: 'POST', cookie, body: plan('p1', 'Old', 4_000) })
    expect(await single.json()).toMatchObject({ applied: false })
    expect((await pull(env, cookie)).customPlans[0].name).toBe('New')
    await push(env, cookie, { customPlans: [plan('p1', 'Newest', 6_000)] })
    expect((await pull(env, cookie)).customPlans[0].name).toBe('Newest')
  })

  it('keeps a plan that was edited after it was deleted on another device', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await push(env, cookie, { customPlans: [plan('p1', 'Edited', 5_000)] })
    await push(env, cookie, { deletions: { plans: { p1: 4_000 } } })
    expect((await pull(env, cookie)).customPlans).toHaveLength(1)
    await push(env, cookie, { deletions: { plans: { p1: 6_000 } } })
    expect((await pull(env, cookie)).customPlans).toHaveLength(0)
  })

  it('keeps newer settings, and still saves settings without a change time', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const put = async (body: unknown) => (await call(env, '/api/settings', { method: 'PUT', cookie, body })).json()
    expect(await put({ lang: 'ru', updatedAt: 5_000 })).toMatchObject({ applied: true })
    expect(await put({ lang: 'en', updatedAt: 4_000 })).toMatchObject({ applied: false })
    expect((await push(env, cookie, { settings: { lang: 'en', updatedAt: 4_000 } })).stale.settings).toBe(true)
    expect((await pull(env, cookie)).settings?.lang).toBe('ru')
    expect(await put({ lang: 'en' })).toMatchObject({ applied: true })
    expect((await pull(env, cookie)).settings).toEqual({ lang: 'en' })
  })

  it('does not let a device with a fast clock block later changes', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const nextYear = Date.now() + 365 * 86_400_000
    await push(env, cookie, { customPlans: [plan('p1', 'Fast', nextYear)], settings: { lang: 'ru', updatedAt: nextYear } })
    await push(env, cookie, { customPlans: [plan('p1', 'Later', Date.now() + 1_000)], settings: { lang: 'en', updatedAt: Date.now() + 1_000 } })
    const data = await pull(env, cookie)
    expect(data.customPlans[0].name).toBe('Later')
    expect(data.settings?.lang).toBe('en')
    expect(data.settings?.updatedAt).toBeLessThanOrEqual(Date.now())
  })

  it('reports broken items and saves the rest', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const badSet = { ...session('bad'), exercises: [{ slotId: '1', exerciseId: 1, sets: [{ target: 10, band: 2, done: true }] }] }
    const badPlan = { ...plan('badPlan'), items: [{ exerciseId: 1, sets: 3 }] }
    const res = await push(env, cookie, { sessions: [badSet, session('ok')], customPlans: [badPlan, plan('okPlan')], settings: [1] })
    expect(res.rejected).toEqual({ sessions: ['bad'], plans: ['badPlan'], settings: true, tracking: [] })
    const data = await pull(env, cookie)
    expect(data.sessions.map((s) => s.id)).toEqual(['ok'])
    expect(data.customPlans.map((p) => p.id)).toEqual(['okPlan'])
  })

  it('reports a workout whose id belongs to another account instead of claiming it was saved', async () => {
    const env = makeEnv()
    const a = await register(env, 'alice')
    const b = await register(env, 'bob')
    await push(env, a.cookie, { sessions: [session('s1')], customPlans: [plan('p1')] })
    const res = await push(env, b.cookie, { sessions: [session('s1')], customPlans: [plan('p1')] })
    expect(res.rejected).toMatchObject({ sessions: ['s1'], plans: ['p1'] })
    expect((await call(env, '/api/sessions', { method: 'POST', cookie: b.cookie, body: session('s1') })).status).toBe(409)
  })

  it('returns the time it stored, so a device with a fast clock stops sending its old copy', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const ahead = Date.now() + 3_600_000
    const save = async (path: string, method: string, body: unknown) =>
      ((await (await call(env, path, { method, cookie, body })).json()) as { serverTime: number }).serverTime
    const sentPlan = plan('p1', 'Fast', ahead)
    const sentSettings = { ...DEFAULT_SETTINGS, updatedAt: ahead }
    const localPlan = settleTime(sentPlan, sentPlan, await save('/api/plans', 'POST', sentPlan))
    const localSettings = settleTime(sentSettings, sentSettings, await save('/api/settings', 'PUT', sentSettings))
    const stored = await pull(env, cookie)
    expect(stored.customPlans[0].updatedAt).toBe(localPlan.updatedAt)
    expect(mergeSettings(localSettings, stored.settings as typeof localSettings).localIsNewer).toBe(false)
  })

  it('moves a workout that ended in the future back to now, on the server and on the device', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const ahead = Date.now() + 3_600_000
    const sent = { ...session('s1', ahead), startedAt: ahead - 1_800_000 } as unknown as Session
    const res = await call(env, '/api/sessions', { method: 'POST', cookie, body: sent })
    const { serverTime } = (await res.json()) as { serverTime: number }
    const stored = (await pull(env, cookie)).sessions[0] as unknown as Session
    expect([stored.startedAt, stored.endedAt]).toEqual([serverTime - 1_800_000, serverTime])
    expect(settleSession(sent, sent, serverTime)).toMatchObject({ startedAt: stored.startedAt, endedAt: stored.endedAt })
  })

  it('does not let a plan deletion from a fast clock block later changes', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await push(env, cookie, { deletions: { plans: { p1: Date.now() + 3_600_000 } } })
    expect((await pull(env, cookie)).deletions.plans.p1).toBeLessThanOrEqual(Date.now())
  })

  it('deletes a plan that was stored with a time in the future', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await push(env, cookie, { customPlans: [plan('p1')] })
    const ahead = Date.now() + 3_600_000
    await env.DB.prepare('UPDATE custom_plans SET updated_at = ?1').bind(ahead).run()
    await push(env, cookie, { deletions: { plans: { p1: ahead + 1 } } })
    expect((await pull(env, cookie)).customPlans).toEqual([])
  })
})
