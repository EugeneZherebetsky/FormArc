import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pkceChallenge } from '../../worker/crypto'
import { ORIGIN, call, makeEnv } from './helpers'

const VERIFIER = 'a-long-random-verifier-made-by-the-iphone-app'
const env = () => makeEnv({ GOOGLE_CLIENT_ID: 'web-client', GOOGLE_CLIENT_SECRET: 'secret' })
type TestEnv = ReturnType<typeof env>

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(
      url.includes('/token') ? { access_token: 'google-access' } : { sub: 'google-1', email: 'alice@example.test', email_verified: true, name: 'Alice' },
    ),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Goes through the sign-in window and returns the link that ends it. */
async function signInWindow(e: TestEnv, query: (state: string) => string = (state) => `code=google-code&state=${state}`) {
  const start = await call(e, `/api/auth/google?app_challenge=${await pkceChallenge(VERIFIER)}`)
  const google = new URL(start.headers.get('location')!)
  expect(google.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/google/callback`)
  const cookie = start.headers.get('set-cookie')!.split(';')[0]
  const end = await call(e, `/api/auth/google/callback?${query(google.searchParams.get('state')!)}`, { cookie })
  expect(end.headers.get('set-cookie')).not.toContain('bandfit_session')
  return new URL(end.headers.get('location')!)
}

const exchange = (e: TestEnv, body: Record<string, unknown>, bearer?: string) =>
  call(e, '/api/auth/mobile/google/exchange', { method: 'POST', body, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })

async function code(e: TestEnv): Promise<string> {
  const link = await signInWindow(e)
  expect(link.protocol).toBe('formarc:')
  return link.searchParams.get('code')!
}

describe('Google sign-in from the iPhone app', () => {
  it('asks before creating an account, then takes the code once', async () => {
    const e = env()
    const body = { code: await code(e), verifier: VERIFIER }
    const unknown = await exchange(e, body)
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toMatchObject({ code: 'account_not_found' })

    const created = await exchange(e, { ...body, createAccount: true })
    expect(created.status).toBe(201)
    const { token } = (await created.json()) as { token: string }
    const me = await call(e, '/api/auth/me', { headers: { authorization: `Bearer ${token}` } })
    expect(await me.json()).toMatchObject({ user: { email: 'alice@example.test', hasGoogle: true } })

    expect((await exchange(e, { ...body, createAccount: true })).status).toBe(401)
    expect((await exchange(e, { code: await code(e), verifier: VERIFIER })).status).toBe(200)
  })

  it('gives one session when the same code arrives twice at once', async () => {
    const e = env()
    const body = { code: await code(e), verifier: VERIFIER, createAccount: true }
    const statuses = (await Promise.all([exchange(e, body), exchange(e, body)])).map((r) => r.status)
    expect(statuses.sort()).toEqual([201, 401])
  })

  it('links Google to the signed-in password account', async () => {
    const e = env()
    await call(e, '/api/auth/register', { method: 'POST', body: { username: 'alice', password: 'correct horse battery' } })
    const login = await call(e, '/api/auth/mobile/login', { method: 'POST', body: { username: 'alice', password: 'correct horse battery' } })
    const { token } = (await login.json()) as { token: string }
    const res = await exchange(e, { code: await code(e), verifier: VERIFIER }, token)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ created: false, user: { username: 'alice', hasGoogle: true } })
  })

  it('refuses a wrong verifier, an expired code and a bad challenge', async () => {
    const e = env()
    const valid = await code(e)
    expect((await exchange(e, { code: valid, verifier: 'other', createAccount: true })).status).toBe(401)
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000, toFake: ['Date'] })
    expect((await exchange(e, { code: valid, verifier: VERIFIER, createAccount: true })).status).toBe(401)
    expect((await call(e, '/api/auth/google?app_challenge=short')).status).toBe(400)
  })

  it('returns errors to the app, and leaves the website flow alone', async () => {
    const e = env()
    expect((await signInWindow(e, () => 'error=access_denied')).href).toBe('formarc://auth?error=google_cancelled')
    expect((await signInWindow(e, () => 'code=x&state=wrong')).href).toBe('formarc://auth?error=google_state_invalid')

    const start = await call(e, '/api/auth/google')
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    const end = await call(e, `/api/auth/google/callback?code=x&state=${state}`, { cookie: start.headers.get('set-cookie')!.split(';')[0] })
    expect(end.headers.get('location')).toBe('/?auth=google_created')
    expect(end.headers.get('set-cookie')).toContain('bandfit_session')
  })
})
