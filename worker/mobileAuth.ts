// Sign-in for the mobile app. Same accounts and sessions as the website, but the session token is
// returned in the body and sent back as "Authorization: Bearer <token>" instead of a cookie.
import {
  SESSION_TTL_SEC,
  checkPasswordLogin,
  createAuthSession,
  createGoogleUser,
  getAuthenticatedUser,
  googleIdentity,
  ipRateLimited,
  readBearerToken,
  toPublicUser,
  tooManyAttempts,
} from './auth'
import { verifyGoogleIdToken } from './googleIdToken'
import type { GoogleProfile } from './googleIdToken'
import { json } from './http'
import { SigningKeysUnavailable } from './jwt'
import { takeMobileCode } from './mobileCodes'
import type { ApiContext, UserRow } from './types'

async function signedIn(ctx: ApiContext, user: UserRow, created = false): Promise<Response> {
  const token = await createAuthSession(ctx.db, user.id, ctx.now)
  return json({ token, expiresAt: ctx.now + SESSION_TTL_SEC * 1000, created, user: toPublicUser(user) }, created ? 201 : 200)
}

/** Signs in with a checked Google profile. With a bearer token, links it to that account instead. */
async function signInWithGoogle(ctx: ApiContext, profile: GoogleProfile, createAccount: boolean): Promise<Response> {
  const { request, db, now } = ctx
  // Linking needs an explicit bearer token: a browser cookie alone must not be able to link accounts.
  const linking = readBearerToken(request) !== null
  const currentUser = linking ? await getAuthenticatedUser(request, db) : null
  if (linking && !currentUser) return json({ error: 'Sign in required.' }, 401)

  const { sub, email } = googleIdentity(profile)
  const findUser = () => db.prepare('SELECT * FROM users WHERE google_sub = ?1').bind(sub).first<UserRow>()
  const googleUser = await findUser()

  if (googleUser) {
    if (currentUser && currentUser.id !== googleUser.id) {
      return json({ error: 'This Google account is already used by another FormArc account.', code: 'google_already_linked' }, 409)
    }
    if (email && googleUser.email !== email) {
      await db.prepare('UPDATE users SET email = ?1 WHERE id = ?2').bind(email, googleUser.id).run()
      googleUser.email = email
    }
    return signedIn(ctx, googleUser)
  }

  if (currentUser) {
    if (currentUser.hasGoogle) {
      return json({ error: 'This FormArc account is linked to a different Google account.', code: 'account_has_google' }, 409)
    }
    await db
      .prepare('UPDATE users SET google_sub = ?1, email = COALESCE(email, ?2) WHERE id = ?3')
      .bind(sub, email, currentUser.id)
      .run()
    return signedIn(ctx, (await findUser())!)
  }

  // Ask first: someone with a password account should link it, not end up with a second, empty account.
  if (!createAccount) {
    return json({ error: 'No FormArc account uses this Google account yet.', code: 'account_not_found' }, 404)
  }
  try {
    await createGoogleUser(db, profile, now)
  } catch (err) {
    // A repeated tap can create the account twice at once; use the one that was saved.
    const saved = await findUser()
    if (!saved) throw err
    return signedIn(ctx, saved)
  }
  return signedIn(ctx, (await findUser())!, true)
}

/** Mobile sign-in routes. Returns null when no route matches. */
export async function handleMobileAuthRoutes(ctx: ApiContext): Promise<Response | null> {
  const { request, env, db, path, method, now } = ctx

  if (path === '/api/auth/mobile/login' && method === 'POST') {
    const result = await checkPasswordLogin(ctx)
    return result instanceof Response ? result : signedIn(ctx, result)
  }

  if (path === '/api/auth/mobile/google' && method === 'POST') {
    const clientIds = (env.GOOGLE_MOBILE_CLIENT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    if (clientIds.length === 0) return json({ error: 'Google sign-in is not configured on this server.' }, 503)
    if (await ipRateLimited(request, env, 'google')) return tooManyAttempts(60)

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const idToken = typeof body?.idToken === 'string' ? body.idToken : ''
    let profile: GoogleProfile | null
    try {
      profile = await verifyGoogleIdToken(idToken, clientIds, now)
    } catch (err) {
      if (err instanceof SigningKeysUnavailable) {
        return json({ error: 'Google sign-in is temporarily unavailable. Please try again.' }, 503)
      }
      throw err
    }
    if (!profile) return json({ error: 'Google sign-in failed. Please try again.', code: 'google_token_invalid' }, 401)

    return signInWithGoogle(ctx, profile, body?.createAccount === true)
  }

  if (path === '/api/auth/mobile/google/exchange' && method === 'POST') {
    if (await ipRateLimited(request, env, 'google')) return tooManyAttempts(60)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const code = typeof body?.code === 'string' ? body.code : ''
    const verifier = typeof body?.verifier === 'string' ? body.verifier : ''
    const taken = await takeMobileCode(db, code, verifier, now)
    if (!taken) return json({ error: 'Google sign-in failed. Please try again.', code: 'code_invalid' }, 401)
    const res = await signInWithGoogle(ctx, taken.profile, body?.createAccount === true)
    // After "account_not_found" the app asks, and sends the same code again with createAccount.
    if (res.status === 404) await taken.giveBack()
    return res
  }

  return null
}
