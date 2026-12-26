// One-time codes that hand a finished Google sign-in from the browser window to the iPhone app.
// The app sends a challenge when it opens the window and proves it with the verifier when it trades in the
// code, so another app that catches the formarc:// link can't use it.
import { pkceChallenge, randomHex, sha256Hex } from './crypto'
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

interface CodeRow {
  code_hash: string
  challenge: string
  profile_json: string
  expires_at: number
}

/**
 * Takes a code out of use and returns its Google profile, or null when the code is unknown, used, expired or
 * not this app's. `giveBack` makes the code valid again, for a question that has to be answered first.
 */
export async function takeMobileCode(
  db: D1Database,
  code: string,
  verifier: string,
  now: number,
): Promise<{ profile: GoogleProfile; giveBack: () => Promise<void> } | null> {
  if (!code || !verifier) return null
  // One statement checks and deletes, so that of two requests at the same time only one gets the code.
  const row = await db
    .prepare('DELETE FROM mobile_codes WHERE code_hash = ?1 AND challenge = ?2 AND expires_at > ?3 RETURNING *')
    .bind(await sha256Hex(code), await pkceChallenge(verifier), now)
    .first<CodeRow>()
  if (!row) return null
  return {
    profile: JSON.parse(row.profile_json) as GoogleProfile,
    giveBack: async () => {
      await db
        .prepare('INSERT INTO mobile_codes (code_hash, challenge, profile_json, expires_at) VALUES (?1, ?2, ?3, ?4)')
        .bind(row.code_hash, row.challenge, row.profile_json, row.expires_at)
        .run()
    },
  }
}
