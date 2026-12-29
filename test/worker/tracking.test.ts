import { describe, expect, it } from 'vitest'
import { adoptTimes, cleanTracking, mergeTracking, settleTimes, trackingToPush } from '../../src/lib/tracking'
import { call, makeEnv, register } from './helpers'

const weight = (updatedAt: number, value: number | null) => ({ kind: 'body', id: '2027-01-04.weight', updatedAt, value })
const program = (updatedAt: number, name = 'Winter') => ({
  kind: 'program',
  id: 'p1',
  updatedAt,
  value: { name, startDate: '2027-01-04', endDate: '2027-02-21', days: [null], weeks: [{ focus: 'It’s "quoted"' }], breaks: [] },
})

type Env = ReturnType<typeof makeEnv>
const save = (env: Env, cookie: string, items: unknown[]) => call(env, '/api/tracking', { method: 'POST', cookie, body: { items } })
const pull = async (env: Env, cookie: string) =>
  ((await (await call(env, '/api/sync', { cookie })).json()) as { tracking: { id: string; value: unknown; updatedAt: number }[] }).tracking

describe('programs and body data', () => {
  it('round-trips items unchanged, including deletions', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    expect(await (await save(env, cookie, [weight(5, 80.5), program(5)])).json()).toMatchObject({ ok: true, applied: true })
    expect(await pull(env, cookie)).toEqual([weight(5, 80.5), program(5)])
    await save(env, cookie, [weight(6, null)])
    expect(await pull(env, cookie)).toContainEqual(weight(6, null))
  })

  it('stores an edited warm-up and rejects other lists', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const list = (id: string, value: unknown) => ({ kind: 'routine', id, updatedAt: 5, value })
    const good = [list('cooldown', null), list('warmup', { moves: [{ base: 'march' }, { name: 'Гребля', seconds: 60 }] })]
    const res = await call(env, '/api/sync/push', { method: 'POST', cookie, body: { tracking: [...good, list('lunch', null), list('warmup', { moves: [] })] } })
    expect(((await res.json()) as { rejected: { tracking: string[] } }).rejected.tracking).toEqual(['lunch', 'warmup'])
    expect(await pull(env, cookie)).toEqual(good)
  })

  it('keeps the newer version when an older one arrives later', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await save(env, cookie, [program(9, 'New')])
    expect(await (await save(env, cookie, [program(3, 'Old')])).json()).toMatchObject({ ok: true, applied: false })
    expect(await pull(env, cookie)).toEqual([program(9, 'New')])
  })

  it('keeps accounts apart even when they use the same ids', async () => {
    const env = makeEnv()
    const a = await register(env, 'alice')
    const b = await register(env, 'bob')
    await save(env, a.cookie, [weight(5, 80)])
    await save(env, b.cookie, [weight(6, 60)])
    expect(await pull(env, a.cookie)).toEqual([weight(5, 80)])
  })

  it('is not changed by an app that syncs without knowing about it', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await save(env, cookie, [weight(5, 80), program(5)])
    await call(env, '/api/sync/push', { method: 'POST', cookie, body: { sessions: [], customPlans: [], settings: { units: 'kg' } } })
    expect(await pull(env, cookie)).toHaveLength(2)
  })

  it('saves the good items of a push and names the broken ones', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const res = await call(env, '/api/sync/push', {
      method: 'POST',
      cookie,
      body: { tracking: [weight(5, 80), { ...weight(5, 80), id: 'nonsense' }, { ...program(5), value: { name: '' } }] },
    })
    expect(((await res.json()) as { rejected: { tracking: string[] } }).rejected.tracking).toEqual(['nonsense', 'p1'])
    expect(await pull(env, cookie)).toEqual([weight(5, 80)])
  })

  it('does not let a clock that runs fast win over later changes', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    await save(env, cookie, [weight(Date.now() + 86_400_000, 80)])
    await new Promise((r) => setTimeout(r, 5))
    await save(env, cookie, [weight(Date.now(), 81)])
    expect((await pull(env, cookie))[0].value).toBe(81)
  })

  it('needs a signed-in user', async () => {
    expect((await save(makeEnv(), '', [weight(5, 80)])).status).toBe(401)
  })

  it('lets another device change a value saved by a device whose clock is ahead', async () => {
    const env = makeEnv()
    const { cookie } = await register(env, 'alice')
    const sent = cleanTracking([weight(Date.now() + 3_600_000, 80)])
    const { serverTime } = (await (await save(env, cookie, sent)).json()) as { serverTime: number }
    const ahead = settleTimes(sent, sent, serverTime)
    expect(await pull(env, cookie)).toEqual(ahead)

    await save(env, cookie, [weight(serverTime + 1, 79)])
    const stored = cleanTracking(await pull(env, cookie))
    expect(trackingToPush(adoptTimes(ahead, stored), stored)).toEqual([])
    expect(mergeTracking(ahead, stored)).toEqual([expect.objectContaining({ value: 79 })])
  })
})
