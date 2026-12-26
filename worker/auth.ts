// Accounts and sessions: password and Google sign-in, cookies, rate limiting.
import { hashPassword, pkceChallenge, randomHex, safeEqual, sha256Hex, toBase64Url } from './crypto'
import { json, readCookie, redirectWithCookies } from './http'
import type { GoogleProfile } from './googleIdToken'
import { appRedirect, createMobileCode, isChallenge } from './mobileCodes'
import type { ApiContext, Env, PublicUser, UserRow } from './types'

export const COOKIE_NAME = 'bandfit_session'

export const OAUTH_COOKIE_NAME = 'bandfit_oauth_state'

export const SESSION_TTL_SEC = 60 * 60 * 24 * 90 // 90 days

/** A mobile session used with less than this left is extended, so people who keep using the app stay signed in. */
export const MOBILE_RENEW_BELOW_SEC = 60 * 60 * 24 * 60 // 60 days

export const MIN_PASSWORD_LENGTH = 8

export const MAX_PASSWORD_LENGTH = 256

/** Failed password logins allowed per username inside LOGIN_WINDOW_MS before it is locked. */
export const LOGIN_MAX_FAILURES = 10

export const LOGIN_WINDOW_MS = 15 * 60 * 1000

/** Salt used to hash a password for unknown usernames, so those requests take as long as real ones. */
export const DUMMY_SALT = '00000000000000000000000000000000'

export function sessionCookie(request: Request, token: string, maxAgeSec: number): string {
  const isHttps = new URL(request.url).protocol === 'https:'
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ]
  if (isHttps) parts.push('Secure')
  return parts.join('; ')
}

export async function createAuthSession(db: D1Database, userId: string, now: number): Promise<string> {
  const token = randomHex(32)
  const tokenHash = await sha256Hex(token)
  const expiresAt = now + SESSION_TTL_SEC * 1000
  await db
    .prepare('INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(tokenHash, userId, now, expiresAt)
    .run()
  return token
}

export function oauthStateCookie(request: Request, value: string, maxAgeSec: number): string {
  const isHttps = new URL(request.url).protocol === 'https:'
  const parts = [
    `${OAUTH_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/api/auth/google/callback',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ]
  if (isHttps) parts.push('Secure')
  return parts.join('; ')
}

export async function uniqueUsernameForGoogle(db: D1Database, email?: string, name?: string): Promise<string> {
  const raw = (email ? email.split('@')[0] : name ?? 'user').toLowerCase().replace(/[^a-z0-9_-]+/g, '')
  let base = raw.replace(/^[^a-z0-9]+/, '').slice(0, 18)
  if (base.length < 3) base = `user_${randomHex(3)}`
  for (let i = 0; i < 8; i++) {
    const candidate = i === 0 ? base : `${base.slice(0, 18)}_${randomHex(2)}`
    const exists = await db.prepare('SELECT id FROM users WHERE username = ?1').bind(candidate).first()
    if (!exists) return candidate
  }
  return `user_${randomHex(6)}`
}

export function toPublicUser(row: Pick<UserRow, 'id' | 'username' | 'display_name' | 'email' | 'google_sub'>): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    ...(row.email ? { email: row.email } : {}),
    hasGoogle: Boolean(row.google_sub),
  }
}

/** The token in "Authorization: Bearer <token>", or null when the request does not use bearer sign-in. */
export function readBearerToken(request: Request): string | null {
  const match = /^Bearer(?:\s+(.*))?$/i.exec(request.headers.get('authorization')?.trim() ?? '')
  return match ? (match[1] ?? '').trim() : null
}

/** The signed-in user, from the mobile app's bearer token or the website's cookie. */
export async function getAuthenticatedUser(request: Request, db: D1Database): Promise<PublicUser | null> {
  const bearer = readBearerToken(request)
  const token = bearer ?? readCookie(request, COOKIE_NAME)
  if (!token) return null
  const tokenHash = await sha256Hex(token)
  const now = Date.now()
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.email, u.google_sub, s.expires_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
    )
    .bind(tokenHash, now)
    .first<UserRow & { expires_at: number }>()
  if (!row) return null
  if (bearer && row.expires_at - now < MOBILE_RENEW_BELOW_SEC * 1000) {
    await db
      .prepare('UPDATE auth_sessions SET expires_at = ?1 WHERE token_hash = ?2')
      .bind(now + SESSION_TTL_SEC * 1000, tokenHash)
      .run()
  }
  return toPublicUser(row)
}

/** The parts of a Google profile stored on an account. */
export function googleIdentity(profile: GoogleProfile): { sub: string; email: string | null; name: string | null } {
  return {
    sub: profile.sub,
    email: profile.email && profile.email_verified !== false ? profile.email.trim().toLowerCase() : null,
    name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 40) : null,
  }
}

/** Creates an account for a Google profile and returns its id. */
export async function createGoogleUser(db: D1Database, profile: GoogleProfile, now: number): Promise<string> {
  const { sub, email, name } = googleIdentity(profile)
  const userId = crypto.randomUUID()
  const username = await uniqueUsernameForGoogle(db, email ?? undefined, name ?? undefined)
  const displayName = name ?? (email ? email.split('@')[0].slice(0, 40) : username)
  await db
    .prepare(
      'INSERT INTO users (id, username, display_name, password_hash, password_salt, google_sub, email, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
    )
    .bind(userId, username, displayName, '', '', sub, email, now)
    .run()
  return userId
}

/** True when this client IP has made too many sign-in attempts recently (Cloudflare rate limiting binding). */
export async function ipRateLimited(request: Request, env: Env, scope: string): Promise<boolean> {
  if (!env.AUTH_RATE_LIMITER) return false
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const { success } = await env.AUTH_RATE_LIMITER.limit({ key: `${scope}:${ip}` })
  return !success
}

export function tooManyAttempts(retryAfterSec: number): Response {
  return json(
    { error: 'Too many attempts. Please wait a few minutes and try again.' },
    429,
    { 'retry-after': String(Math.max(1, Math.ceil(retryAfterSec))) },
  )
}

/** Seconds until this username may try a password again, or 0 when it is not locked. */
export async function loginLockSeconds(db: D1Database, username: string, now: number): Promise<number> {
  const row = await db
    .prepare('SELECT failures, window_start FROM login_failures WHERE username = ?1')
    .bind(username)
    .first<{ failures: number; window_start: number }>()
  if (!row || row.failures < LOGIN_MAX_FAILURES) return 0
  const remainingMs = row.window_start + LOGIN_WINDOW_MS - now
  return remainingMs > 0 ? remainingMs / 1000 : 0
}

export async function recordLoginFailure(db: D1Database, username: string, now: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM login_failures WHERE window_start < ?1').bind(now - LOGIN_WINDOW_MS),
    db
      .prepare(
        `INSERT INTO login_failures (username, failures, window_start) VALUES (?1, 1, ?2)
        ON CONFLICT(username) DO UPDATE SET
          failures = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE failures + 1 END,
          window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`,
      )
      .bind(username, now, LOGIN_WINDOW_MS),
  ])
}

export function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const u = raw.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(u)) return null
  return u
}

/** Checks the username and password in the request body. Returns the account, or the error response to send. */
export async function checkPasswordLogin(ctx: ApiContext): Promise<UserRow | Response> {
  const { request, env, db, now } = ctx
  if (await ipRateLimited(request, env, 'login')) return tooManyAttempts(60)
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const username = normalizeUsername(body?.username)
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password) {
    return json({ error: 'Invalid username or password.' }, 401)
  }

  const lockedFor = await loginLockSeconds(db, username, now)
  if (lockedFor > 0) return tooManyAttempts(lockedFor)

  const row = await db.prepare('SELECT * FROM users WHERE username = ?1').bind(username).first<UserRow>()
  const hasPassword = Boolean(row?.password_hash && row?.password_salt)
  // Always hash, even for unknown users, so response time does not reveal which usernames exist.
  const computed = await hashPassword(password, hasPassword ? row!.password_salt : DUMMY_SALT)
  if (!row || !hasPassword || !safeEqual(computed, row.password_hash)) {
    await recordLoginFailure(db, username, now)
    return json({ error: 'Invalid username or password.' }, 401)
  }
  await db.prepare('DELETE FROM login_failures WHERE username = ?1').bind(username).run()
  return row
}

/** Sign-up, sign-in (password and Google), sign-out and /me. Returns null when no route matches. */
export async function handleAuthRoutes(ctx: ApiContext): Promise<Response | null> {
  const { request, env, db, url, path, method, now, googleEnabled } = ctx
  if (path === '/api/auth/me' && method === 'GET') {
    const user = await getAuthenticatedUser(request, db)
    return json({ user, googleEnabled })
  }

  if (path === '/api/auth/google' && method === 'GET') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return json({ error: 'Google sign-in is not configured on this server.' }, 503)
    }
    if (await ipRateLimited(request, env, 'google')) return tooManyAttempts(60)
    // The iPhone app opens this page in a sign-in window and gets a one-time code back (see mobileCodes.ts).
    const appChallenge = url.searchParams.get('app_challenge')
    if (appChallenge !== null && !isChallenge(appChallenge)) return json({ error: 'Invalid app_challenge.' }, 400)
    const state = randomHex(24)
    const verifierBytes = new Uint8Array(32)
    crypto.getRandomValues(verifierBytes)
    const codeVerifier = toBase64Url(verifierBytes)
    const codeChallenge = await pkceChallenge(codeVerifier)
    const redirectUri = `${url.origin}/api/auth/google/callback`

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID)
    authUrl.searchParams.set('redirect_uri', redirectUri)
    authUrl.searchParams.set('response_type', 'code')
    authUrl.searchParams.set('scope', 'openid email profile')
    authUrl.searchParams.set('state', state)
    authUrl.searchParams.set('code_challenge', codeChallenge)
    authUrl.searchParams.set('code_challenge_method', 'S256')
    authUrl.searchParams.set('prompt', 'select_account')

    return redirectWithCookies(authUrl.toString(), [
      oauthStateCookie(request, [state, codeVerifier, ...(appChallenge ? [appChallenge] : [])].join('.'), 600),
    ])
  }

  if (path === '/api/auth/google/callback' && method === 'GET') {
    const clearOAuth = oauthStateCookie(request, '', 0)
    const [savedState = '', codeVerifier = '', appChallenge = ''] = (readCookie(request, OAUTH_COOKIE_NAME) ?? '').split('.')
    const fail = (reason: string) =>
      redirectWithCookies(appChallenge ? appRedirect({ error: reason }) : `/?auth_error=${reason}`, [clearOAuth])
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return fail('google_not_configured')
    }
    const errParam = url.searchParams.get('error')
    if (errParam) {
      return fail(errParam === 'access_denied' ? 'google_cancelled' : 'google_failed')
    }
    const code = url.searchParams.get('code') ?? ''
    const state = url.searchParams.get('state') ?? ''

    if (!code || !state || !savedState || !codeVerifier || !safeEqual(state, savedState)) {
      return fail('google_state_invalid')
    }

    const redirectUri = `${url.origin}/api/auth/google/callback`
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      }),
    })
    if (!tokenRes.ok) {
      return fail('google_token_failed')
    }
    const tokenBody = (await tokenRes.json().catch(() => null)) as { access_token?: string } | null
    if (!tokenBody?.access_token) {
      return fail('google_token_failed')
    }

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { authorization: `Bearer ${tokenBody.access_token}` },
    })
    if (!profileRes.ok) {
      return fail('google_profile_failed')
    }
    const profile = (await profileRes.json().catch(() => null)) as GoogleProfile | null
    if (!profile?.sub) {
      return fail('google_profile_failed')
    }

    if (appChallenge) {
      return redirectWithCookies(appRedirect({ code: await createMobileCode(db, profile, appChallenge, now) }), [clearOAuth])
    }

    const { sub: googleSub, email: verifiedEmail } = googleIdentity(profile)

    const existingGoogleUser = await db
      .prepare('SELECT * FROM users WHERE google_sub = ?1')
      .bind(googleSub)
      .first<UserRow>()

    const currentUser = await getAuthenticatedUser(request, db)

    if (existingGoogleUser) {
      if (currentUser && currentUser.id !== existingGoogleUser.id && !currentUser.hasGoogle) {
        return redirectWithCookies('/?auth_error=google_already_linked', [clearOAuth])
      }
      if (verifiedEmail && existingGoogleUser.email !== verifiedEmail) {
        await db.prepare('UPDATE users SET email = ?1 WHERE id = ?2').bind(verifiedEmail, existingGoogleUser.id).run()
      }
      const token = await createAuthSession(db, existingGoogleUser.id, now)
      return redirectWithCookies('/', [clearOAuth, sessionCookie(request, token, SESSION_TTL_SEC)])
    }

    // Link Google sign-in onto the currently authenticated password account
    if (currentUser) {
      await db
        .prepare('UPDATE users SET google_sub = ?1, email = COALESCE(email, ?2) WHERE id = ?3')
        .bind(googleSub, verifiedEmail, currentUser.id)
        .run()
      return redirectWithCookies('/?auth=google_linked', [clearOAuth])
    }

    const userId = await createGoogleUser(db, profile, now)
    const token = await createAuthSession(db, userId, now)
    return redirectWithCookies('/?auth=google_created', [clearOAuth, sessionCookie(request, token, SESSION_TTL_SEC)])
  }

  if (path === '/api/auth/register' && method === 'POST') {
    if (await ipRateLimited(request, env, 'register')) return tooManyAttempts(60)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const username = normalizeUsername(body?.username)
    const password = typeof body?.password === 'string' ? body.password : ''
    const displayName =
      typeof body?.displayName === 'string' && body.displayName.trim() ? body.displayName.trim().slice(0, 40) : username ?? ''

    if (!username) {
      return json({ error: 'Username must be 3–24 characters (letters, numbers, _ or -).' }, 400)
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, 400)
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return json({ error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters.` }, 400)
    }

    const existing = await db.prepare('SELECT id FROM users WHERE username = ?1').bind(username).first()
    if (existing) {
      return json({ error: 'That username is already taken.' }, 409)
    }

    const userId = crypto.randomUUID()
    const salt = randomHex(16)
    const hash = await hashPassword(password, salt)

    await db
      .prepare('INSERT INTO users (id, username, display_name, password_hash, password_salt, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(userId, username, displayName, hash, salt, now)
      .run()

    const token = await createAuthSession(db, userId, now)
    return json(
      { user: { id: userId, username, displayName, hasGoogle: false } },
      201,
      { 'set-cookie': sessionCookie(request, token, SESSION_TTL_SEC) },
    )
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const row = await checkPasswordLogin(ctx)
    if (row instanceof Response) return row
    const token = await createAuthSession(db, row.id, now)
    return json({ user: toPublicUser(row) }, 200, { 'set-cookie': sessionCookie(request, token, SESSION_TTL_SEC) })
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const token = readBearerToken(request) ?? readCookie(request, COOKIE_NAME)
    if (token) {
      const tokenHash = await sha256Hex(token)
      await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?1').bind(tokenHash).run()
    }
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(request, '', 0) })
  }

  return null
}
