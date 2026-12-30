// Android app updates: the app asks for the latest version here and downloads it.
//
// The FormArc_Android build publishes each version after a merge to its main branch. It signs in with the
// short-lived token GitHub gives to a running build, so there is no password or key to keep anywhere.
// An APK is larger than one KV value may be (25 MiB), so it is stored in parts.
import { json } from './http'
import { SigningKeys, SigningKeysUnavailable, verifyJwt } from './jwt'
import type { Env } from './types'

const ISSUER = 'https://token.actions.githubusercontent.com'
const AUDIENCE = 'formarc-android-release'
const REPOSITORY = 'EugeneZherebetsky/FormArc_Android'
/** Stays the same if the repository is renamed, and is never given to another one. */
const REPOSITORY_ID = '1497994764'
const WORKFLOW = `${REPOSITORY}/.github/workflows/android.yml@refs/heads/main`

const MAX_PART_BYTES = 25 * 1024 * 1024
const MAX_PARTS = 10

const githubKeys = new SigningKeys(`${ISSUER}/.well-known/jwks`)

export interface AndroidRelease {
  versionCode: number
  versionName: string
  size: number
  sha256: string
  parts: number
}

/** Forgets the downloaded keys. For tests. */
export function clearGithubKeyCache(): void {
  githubKeys.clear()
}

const LATEST_KEY = 'android:latest'
const releaseKey = (versionCode: number) => `android:release:${versionCode}`
const partKey = (versionCode: number, part: number) => `android:apk:${versionCode}:${part}`

/** Null if the request comes from the Android repository's build of main, otherwise the refusal. */
async function refusePublisher(request: Request, now: number): Promise<Response | null> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? ''
  try {
    const claims = await verifyJwt(
      token,
      githubKeys,
      now,
      (c) =>
        c.iss === ISSUER &&
        c.aud === AUDIENCE &&
        c.repository_id === REPOSITORY_ID &&
        c.ref === 'refs/heads/main' &&
        String(c.workflow_ref).toLowerCase() === WORKFLOW.toLowerCase() &&
        (c.event_name === 'push' || c.event_name === 'workflow_dispatch'),
    )
    return claims ? null : json({ error: 'Only the Android build of main can publish.' }, 401)
  } catch (err) {
    if (err instanceof SigningKeysUnavailable) return json({ error: 'Could not check the GitHub token. Try again.' }, 503)
    throw err
  }
}

function parseRelease(versionCode: number, body: unknown): AndroidRelease | null {
  const { versionName, size, sha256, parts } = (body ?? {}) as Record<string, unknown>
  if (typeof versionName !== 'string' || !/^[\w.-]{1,30}$/.test(versionName)) return null
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null
  if (typeof parts !== 'number' || !Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) return null
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > parts * MAX_PART_BYTES) return null
  return { versionCode, versionName, size, sha256, parts }
}

async function downloadApk(kv: KVNamespace, release: AndroidRelease): Promise<Response> {
  const part = (n: number) => kv.get(partKey(release.versionCode, n), 'stream')
  const first = await part(0)
  if (!first) return json({ error: 'This version is not available. Try again later.' }, 404)

  // Tells the browser the size, so that it can show progress.
  const { readable, writable } = new FixedLengthStream(release.size)
  const send = async () => {
    await first.pipeTo(writable, { preventClose: true })
    for (let n = 1; n < release.parts; n++) {
      const next = await part(n)
      if (!next) throw new Error(`Part ${n} of version ${release.versionCode} is missing`)
      await next.pipeTo(writable, { preventClose: true })
    }
    await writable.close()
  }
  // A cancelled or incomplete download ends the reply early. The app then sees a wrong size and does not install.
  send().catch((err) => writable.abort(err).catch(() => undefined))
  return new Response(readable, {
    headers: {
      'content-type': 'application/vnd.android.package-archive',
      'content-disposition': `attachment; filename="FormArc-${release.versionName}.apk"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

/** Keeps the new version and the one before it, which a phone may still be downloading. */
async function deleteOldReleases(kv: KVNamespace, keep: number[]): Promise<void> {
  for (const prefix of ['android:release:', 'android:apk:']) {
    const { keys } = await kv.list({ prefix })
    for (const { name } of keys) {
      if (!keep.includes(Number(name.split(':')[2]))) await kv.delete(name)
    }
  }
}

/** Handles /api/android/*. Needs no sign-in and no database, so that an app that can't sign in can still update. */
export async function handleAndroidRoutes(request: Request, env: Env, path: string, now: number): Promise<Response> {
  const kv = env.APP_RELEASES
  if (!kv) return json({ error: 'App updates are not set up on this server.' }, 503)
  const { method } = request
  const latest = () => kv.get<AndroidRelease>(LATEST_KEY, 'json')

  if (method === 'GET') {
    if (path === '/api/android/latest') {
      const release = await latest()
      if (!release) return json({ error: 'No version has been published yet.' }, 404)
      const { versionCode, versionName, size, sha256 } = release
      return json({ versionCode, versionName, size, sha256, url: `/api/android/apk/${versionCode}` })
    }
    const code = /^\/api\/android\/apk\/(\d{1,9})$/.exec(path)?.[1]
    if (code || path === '/api/android/download') {
      const release = code ? await kv.get<AndroidRelease>(releaseKey(Number(code)), 'json') : await latest()
      return release ? downloadApk(kv, release) : json({ error: 'This version is not available.' }, 404)
    }
    return json({ error: 'Not found.' }, 404)
  }

  // KV can't compare and write in one step, so the Android workflow runs its builds of main one at a time.
  // Publishing, in this order: every part, the release, then "live" once the build has checked the download.
  const match = /^\/api\/android\/releases\/([1-9]\d{0,8})(?:\/(live|parts\/(\d)))?$/.exec(path)
  if (!match || method !== (match[3] ? 'PUT' : 'POST')) return json({ error: 'Not found.' }, 404)
  const refusal = await refusePublisher(request, now)
  if (refusal) return refusal

  const versionCode = Number(match[1])
  const current = await latest()
  if (current && versionCode <= current.versionCode) {
    return json({ error: `Version ${current.versionCode} is already published. Raise versionCode.`, code: 'version_not_newer' }, 409)
  }

  if (match[3]) {
    const length = Number(request.headers.get('content-length'))
    if (!request.body || !(length > 0) || length > MAX_PART_BYTES) return json({ error: 'A part must have 1 byte to 25 MiB.' }, 400)
    await kv.put(partKey(versionCode, Number(match[3])), request.body)
    return json({ ok: true })
  }
  if (match[2] === 'live') {
    const release = await kv.get<AndroidRelease>(releaseKey(versionCode), 'json')
    if (!release) return json({ error: 'Upload this version first.' }, 404)
    await kv.put(LATEST_KEY, JSON.stringify(release))
    await deleteOldReleases(kv, [versionCode, current?.versionCode ?? 0])
    return json({ ok: true, ...release })
  }
  const release = parseRelease(versionCode, await request.json().catch(() => null))
  if (!release) return json({ error: 'Invalid release.' }, 400)
  await kv.put(releaseKey(versionCode), JSON.stringify(release))
  return json({ ok: true })
}
