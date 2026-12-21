import { generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearGoogleKeyCache } from '../../worker/googleIdToken'
import { call, makeEnv, register } from './helpers'

const CLIENT_ID = 'mobile-client.apps.googleusercontent.com'
const googleKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

function idToken(claims: Record<string, unknown> = {}, { header = {}, key = googleKey.privateKey } = {}) {
  const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...header })
  const body = b64({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'google-1',
    email: 'alice@example.test',
    email_verified: true,
    name: 'Alice',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`
}

const env = () => makeEnv({ GOOGLE_MOBILE_CLIENT_IDS: `${CLIENT_ID}, second-client` })
type TestEnv = ReturnType<typeof env>
interface SignIn {
  token: string
  created: boolean
  code?: string
  user: { id: string; username: string; hasGoogle: boolean }
}

const google = (e: TestEnv, body: unknown, bearer?: string, cookie?: string) =>
  call(e, '/api/auth/mobile/google', { method: 'POST', body, cookie, headers: bearer === undefined ? {} : { authorization: `Bearer ${bearer}` } })
const read = async (res: Response) => (await res.json()) as SignIn
const withToken = (e: TestEnv, path: string, token: string, method = 'GET') =>
  call(e, path, { method, headers: { authorization: `Bearer ${token}` } })
const login = (e: TestEnv, username: string, password = 'correct horse battery') =>
  call(e, '/api/auth/mobile/login', { method: 'POST', body: { username, password } })

const fetchKeys = vi.fn()

beforeEach(() => {
  clearGoogleKeyCache()
  fetchKeys.mockReset().mockImplementation(async () =>
    Response.json(
      { keys: [{ ...googleKey.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] },
      { headers: { 'cache-control': 'public, max-age=3600' } },
    ),
  )
  vi.stubGlobal('fetch', fetchKeys)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('mobile Google sign-in', () => {
  it('asks before creating an account, then signs in to the same one', async () => {
    const e = env()
    const unknown = await google(e, { idToken: idToken() })
    expect(unknown.status).toBe(404)
    expect((await read(unknown)).code).toBe('account_not_found')

    const res = await google(e, { idToken: idToken(), createAccount: true })
    expect(res.status).toBe(201)
    expect(res.headers.get('set-cookie')).toBeNull()
    const created = await read(res)
    const again = await read(await google(e, { idToken: idToken() }))
    expect(again.user.id).toBe(created.user.id)
    expect(again.created).toBe(false)
    expect((await withToken(e, '/api/sync', again.token)).status).toBe(200)
  })

  it('reaches the account that website Google sign-in created', async () => {
    const e = env()
    await register(e, 'alice')
    await e.DB.prepare("UPDATE users SET google_sub = 'google-1' WHERE username = 'alice'").run()
    expect((await read(await google(e, { idToken: idToken() }))).user.username).toBe('alice')
  })

  it('refuses tokens that are forged, expired or meant for another app', async () => {
    const e = env()
    const [head, , signature] = idToken().split('.')
    const bad: Record<string, string> = {
      'other key': idToken({}, { key: otherKey.privateKey }),
      'changed claims': `${head}.${idToken({ sub: 'victim' }).split('.')[1]}.${signature}`,
      'unsigned': `${b64({ alg: 'none', kid: 'k1' })}.${idToken().split('.')[1]}.`,
      'unknown key id': idToken({}, { header: { kid: 'k2' } }),
      'audience': idToken({ aud: 'someone-else' }),
      'issuer': idToken({ iss: 'https://evil.example' }),
      'expired': idToken({ exp: Math.floor(Date.now() / 1000) - 3600 }),
      'no subject': idToken({ sub: '' }),
      'garbage': 'not.a.token',
      'empty': '',
    }
    for (const [name, token] of Object.entries(bad)) {
      expect((await google(e, { idToken: token, createAccount: true })).status, name).toBe(401)
    }
  })

  it('reuses downloaded keys and reports when they cannot be downloaded', async () => {
    const e = env()
    await google(e, { idToken: idToken() })
    await google(e, { idToken: idToken() })
    await google(e, { idToken: idToken({}, { header: { kid: 'k2' } }) })
    expect(fetchKeys).toHaveBeenCalledTimes(1)
    clearGoogleKeyCache()
    fetchKeys.mockResolvedValue(new Response('down', { status: 500 }))
    expect((await google(e, { idToken: idToken() })).status).toBe(503)
  })

  it('links Google to a password account signed in with a bearer token', async () => {
    const e = env()
    await register(e, 'alice')
    const { token } = await read(await login(e, 'alice'))
    const linked = await read(await google(e, { idToken: idToken() }, token))
    expect(linked.user).toMatchObject({ username: 'alice', hasGoogle: true })
    expect((await read(await google(e, { idToken: idToken() }))).user.username).toBe('alice')

    await register(e, 'bob')
    const bob = await read(await login(e, 'bob'))
    expect((await read(await google(e, { idToken: idToken() }, bob.token))).code).toBe('google_already_linked')
    expect((await read(await google(e, { idToken: idToken({ sub: 'google-2' }) }, token))).code).toBe('account_has_google')
  })

  it('does not link through a cookie or an invalid bearer token', async () => {
    const e = env()
    const { cookie } = await register(e, 'alice')
    expect((await google(e, { idToken: idToken() }, undefined, cookie)).status).toBe(404)
    expect((await google(e, { idToken: idToken(), createAccount: true }, 'wrong')).status).toBe(401)
  })

  it('is off until client ids are configured', async () => {
    expect((await google(makeEnv(), { idToken: idToken() })).status).toBe(503)
  })
})

describe('mobile sessions', () => {
  it('signs in with a password, and signing out cancels the token', async () => {
    const e = env()
    await register(e, 'alice')
    expect((await login(e, 'alice', 'wrong password')).status).toBe(401)
    const { token, user } = await read(await login(e, 'alice'))
    expect(user.username).toBe('alice')
    expect((await withToken(e, '/api/sync', token)).status).toBe(200)
    await withToken(e, '/api/auth/logout', token, 'POST')
    expect((await withToken(e, '/api/sync', token)).status).toBe(401)
  })

  it('does not accept MCP tokens, or fall back to the cookie when the bearer token is wrong', async () => {
    const e = env()
    const { cookie } = await register(e, 'alice')
    const mcp = (await (await call(e, '/api/tokens', { method: 'POST', cookie, body: { scopes: 'read' } })).json()) as { token: string }
    expect((await withToken(e, '/api/sync', mcp.token)).status).toBe(401)
    expect((await call(e, '/api/sync', { cookie, headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
  })

  it('stays signed in while used, and expires after 90 days without use', async () => {
    const day = 86_400_000
    vi.useFakeTimers({ toFake: ['Date'] })
    const e = env()
    await register(e, 'alice')
    const { token } = await read(await login(e, 'alice'))
    for (let i = 0; i < 4; i++) {
      vi.setSystemTime(Date.now() + 40 * day)
      expect((await withToken(e, '/api/sync', token)).status).toBe(200)
    }
    vi.setSystemTime(Date.now() + 91 * day)
    expect((await withToken(e, '/api/sync', token)).status).toBe(401)
  })
})
