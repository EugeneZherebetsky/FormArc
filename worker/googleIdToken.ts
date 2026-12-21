// Verifies Google ID tokens sent by the mobile app.
// Rules: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com'])

/** Allowed clock difference between Google and this server. */
const CLOCK_SKEW_SEC = 60

/** Shortest time between key downloads caused by a token naming a key we do not have. */
const MIN_REFETCH_MS = 60_000

export interface GoogleProfile {
  sub: string
  email?: string
  email_verified?: boolean
  name?: string
}

/** Google's keys could not be downloaded, so the token could be neither accepted nor refused. */
export class GoogleKeysUnavailable extends Error {}

type SigningKey = JsonWebKey & { kid?: string }

let cache: { keys: SigningKey[]; fetchedAt: number; expiresAt: number } | null = null

/** Forgets the downloaded keys. For tests. */
export function clearGoogleKeyCache(): void {
  cache = null
}

async function findKey(kid: string, now: number): Promise<SigningKey | null> {
  if (cache && now < cache.expiresAt) {
    const known = cache.keys.find((k) => k.kid === kid)
    if (known) return known
    if (now - cache.fetchedAt < MIN_REFETCH_MS) return null
  }
  const res = await fetch(JWKS_URL).catch(() => null)
  const body = res?.ok ? ((await res.json().catch(() => null)) as { keys?: SigningKey[] } | null) : null
  if (!res || !Array.isArray(body?.keys)) throw new GoogleKeysUnavailable('Could not download Google signing keys.')
  const maxAgeSec = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 300)
  cache = { keys: body.keys, fetchedAt: now, expiresAt: now + maxAgeSec * 1000 }
  return body.keys.find((k) => k.kid === kid) ?? null
}

function decodeBase64Url(part: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(part)))
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Returns the Google profile in a genuine, unexpired token issued to one of clientIds, otherwise null. */
export async function verifyGoogleIdToken(token: string, clientIds: string[], now: number): Promise<GoogleProfile | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const header = decodeJson(parts[0])
  const claims = decodeJson(parts[1])
  if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string') return null

  if (typeof claims.iss !== 'string' || !ISSUERS.has(claims.iss)) return null
  if (typeof claims.aud !== 'string' || !clientIds.includes(claims.aud)) return null
  if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SEC <= now / 1000) return null
  if (typeof claims.sub !== 'string' || !claims.sub) return null

  const jwk = await findKey(header.kid, now)
  if (!jwk) return null
  let signature: Uint8Array<ArrayBuffer>
  try {
    signature = decodeBase64Url(parts[2])
  } catch {
    return null
  }
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify'])
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  if (!(await crypto.subtle.verify(algorithm, key, signature, signed))) return null

  return {
    sub: claims.sub,
    ...(typeof claims.email === 'string' ? { email: claims.email } : {}),
    ...(typeof claims.email_verified === 'boolean' ? { email_verified: claims.email_verified } : {}),
    ...(typeof claims.name === 'string' ? { name: claims.name } : {}),
  }
}
