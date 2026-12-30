// Checks tokens (JWT, RS256) signed by another service, with the public keys that service publishes.

/** Shortest time between key downloads caused by a token naming a key we do not have. */
const MIN_REFETCH_MS = 60_000

/** Allowed clock difference between the other service and this server. */
export const CLOCK_SKEW_SEC = 60

/** The keys could not be downloaded, so the token could be neither accepted nor refused. */
export class SigningKeysUnavailable extends Error {}

type SigningKey = JsonWebKey & { kid?: string }

/** The published keys of one service, kept in memory for as long as it allows. */
export class SigningKeys {
  private readonly url: string
  private cache: { keys: SigningKey[]; fetchedAt: number; expiresAt: number } | null = null

  constructor(url: string) {
    this.url = url
  }

  /** Forgets the downloaded keys. For tests. */
  clear(): void {
    this.cache = null
  }

  async find(kid: string, now: number): Promise<SigningKey | null> {
    if (this.cache && now < this.cache.expiresAt) {
      const known = this.cache.keys.find((k) => k.kid === kid)
      if (known) return known
      if (now - this.cache.fetchedAt < MIN_REFETCH_MS) return null
    }
    const res = await fetch(this.url).catch(() => null)
    const body = res?.ok ? ((await res.json().catch(() => null)) as { keys?: SigningKey[] } | null) : null
    if (!res || !Array.isArray(body?.keys)) throw new SigningKeysUnavailable(`Could not download signing keys from ${this.url}`)
    const maxAgeSec = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 300)
    this.cache = { keys: body.keys, fetchedAt: now, expiresAt: now + maxAgeSec * 1000 }
    return body.keys.find((k) => k.kid === kid) ?? null
  }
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

/**
 * Returns the claims of a genuine, unexpired token that `accept` agrees with, otherwise null.
 * `accept` must check who issued the token and who it is for.
 */
export async function verifyJwt(
  token: string,
  keys: SigningKeys,
  now: number,
  accept: (claims: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown> | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const header = decodeJson(parts[0])
  const claims = decodeJson(parts[1])
  if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string') return null
  if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SEC <= now / 1000) return null
  if (!accept(claims)) return null

  const jwk = await keys.find(header.kid, now)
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
  return (await crypto.subtle.verify(algorithm, key, signature, signed)) ? claims : null
}
