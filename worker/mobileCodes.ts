// One-time codes that hand a finished Google sign-in from the browser window to the iPhone app.
// The app sends a challenge when it opens the window and proves it with the verifier when it trades in the
// code, so another app that catches the formarc:// link can't use it.
import { pkceChallenge, randomHex, safeEqual, sha256Hex } from './crypto'
import type { GoogleProfile } from './googleIdToken'

const CODE_TTL_MS = 5 * 60 * 1000

/** A base64url SHA-256, as pkceChallenge makes it. */
export function isChallenge(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value)
}

/** The link that closes the sign-in window and returns to the app. */
export function appRedirect(params: Record<string, string>): string {
  return `formarc://auth?${new URLSearchParams(params)}`
}

export async function createMobileCode(db: D1Database, profile: GoogleProfile, challenge: string, now: number): Promise<string> {
  const code = randomHex(32)
  const { sub, email, email_verified, name } = profile
  await db.batch([
    db.prepare('DELETE FROM mobile_codes WHERE expires_at < ?1').bind(now),
    db
      .prepare('INSERT INTO mobile_codes (code_hash, challenge, profile_json, expires_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256Hex(code), challenge, JSON.stringify({ sub, email, email_verified, name }), now + CODE_TTL_MS),
  ])
  return code
}

/** The Google profile behind a code, or null when the code is unknown, used, expired or not this app's. */
export async function readMobileCode(db: D1Database, code: string, verifier: string, now: number): Promise<GoogleProfile | null> {
  if (!code || !verifier) return null
  const row = await db
    .prepare('SELECT challenge, profile_json FROM mobile_codes WHERE code_hash = ?1 AND expires_at > ?2')
    .bind(await sha256Hex(code), now)
    .first<{ challenge: string; profile_json: string }>()
  if (!row || !safeEqual(await pkceChallenge(verifier), row.challenge)) return null
  return JSON.parse(row.profile_json) as GoogleProfile
}

export async function deleteMobileCode(db: D1Database, code: string): Promise<void> {
  await db.prepare('DELETE FROM mobile_codes WHERE code_hash = ?1').bind(await sha256Hex(code)).run()
}
