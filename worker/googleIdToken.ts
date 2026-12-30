// Verifies Google ID tokens sent by the mobile app.
// Rules: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
import { SigningKeys, verifyJwt } from './jwt'

const googleKeys = new SigningKeys('https://www.googleapis.com/oauth2/v3/certs')

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com'])

export interface GoogleProfile {
  sub: string
  email?: string
  email_verified?: boolean
  name?: string
}

/** Forgets the downloaded keys. For tests. */
export function clearGoogleKeyCache(): void {
  googleKeys.clear()
}

/** Returns the Google profile in a genuine, unexpired token issued to one of clientIds, otherwise null. */
export async function verifyGoogleIdToken(token: string, clientIds: string[], now: number): Promise<GoogleProfile | null> {
  const claims = await verifyJwt(
    token,
    googleKeys,
    now,
    ({ iss, aud, sub }) =>
      typeof iss === 'string' && ISSUERS.has(iss) && typeof aud === 'string' && clientIds.includes(aud) && typeof sub === 'string' && sub !== '',
  )
  if (!claims) return null
  return {
    sub: claims.sub as string,
    ...(typeof claims.email === 'string' ? { email: claims.email } : {}),
    ...(typeof claims.email_verified === 'boolean' ? { email_verified: claims.email_verified } : {}),
    ...(typeof claims.name === 'string' ? { name: claims.name } : {}),
  }
}
