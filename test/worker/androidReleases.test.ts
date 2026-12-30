import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearGithubKeyCache } from '../../worker/androidReleases'
import worker from '../../worker/index'
import { ORIGIN, makeEnv } from './helpers'

const githubKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

function buildToken(claims: Record<string, unknown> = {}, key = githubKey.privateKey) {
  const head = b64({ alg: 'RS256', kid: 'gh1', typ: 'JWT' })
  const body = b64({
    iss: 'https://token.actions.githubusercontent.com',
    aud: 'formarc-android-release',
    repository: 'EugeneZherebetsky/FormArc_Android',
    repository_id: '1497994764',
    ref: 'refs/heads/main',
    workflow_ref: 'EugeneZherebetsky/FormArc_Android/.github/workflows/android.yml@refs/heads/main',
    event_name: 'push',
    exp: Math.floor(Date.now() / 1000) + 300,
    ...claims,
  })
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`
}

/** Workers KV in memory, with the calls androidReleases.ts uses. */
function fakeKv() {
  const values = new Map<string, Uint8Array<ArrayBuffer>>()
  return {
    values,
    async get(key: string, type: 'json' | 'stream') {
      const value = values.get(key)
      if (!value) return null
      return type === 'json' ? JSON.parse(new TextDecoder().decode(value)) : new Response(value).body
    },
    async put(key: string, value: string | ReadableStream) {
      values.set(key, new Uint8Array(await new Response(value).arrayBuffer()))
    },
    async delete(key: string) {
      values.delete(key)
    },
    async list({ prefix }: { prefix: string }) {
      return { keys: [...values.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }
    },
  }
}

let kv: ReturnType<typeof fakeKv>
let env: ReturnType<typeof makeEnv>

beforeEach(() => {
  clearGithubKeyCache()
  kv = fakeKv()
  // No database: updates must work without it.
  env = makeEnv({ APP_RELEASES: kv as unknown as KVNamespace, DB: undefined })
  vi.stubGlobal('fetch', async () => Response.json({ keys: [{ ...githubKey.publicKey.export({ format: 'jwk' }), kid: 'gh1' }] }))
  vi.stubGlobal('FixedLengthStream', class extends TransformStream {
    // Without this, the size would be taken as TransformStream's own first argument.
    constructor() {
      super()
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

const get = (path: string) => worker.fetch(new Request(`${ORIGIN}/api/android/${path}`), env)

function send(method: string, path: string, body?: Uint8Array<ArrayBuffer> | object, token = buildToken()) {
  const bytes = body instanceof Uint8Array ? body : new TextEncoder().encode(JSON.stringify(body ?? {}))
  const headers = { authorization: `Bearer ${token}`, 'content-length': String(bytes.length) }
  return worker.fetch(new Request(`${ORIGIN}/api/android/${path}`, { method, headers, body: bytes }), env)
}

async function upload(versionCode: number, parts = [randomBytes(3000), randomBytes(1000)]) {
  const apk = Buffer.concat(parts)
  for (const [n, part] of parts.entries()) {
    expect((await send('PUT', `releases/${versionCode}/parts/${n}`, new Uint8Array(part))).status).toBe(200)
  }
  const release = {
    versionName: `1.${versionCode}`,
    size: apk.length,
    sha256: createHash('sha256').update(apk).digest('hex'),
    parts: parts.length,
  }
  expect((await send('POST', `releases/${versionCode}`, release)).status).toBe(200)
  return { apk, release }
}

async function publish(versionCode: number) {
  const uploaded = await upload(versionCode)
  expect((await send('POST', `releases/${versionCode}/live`)).status).toBe(200)
  return uploaded
}

const bytes = async (res: Response) => Buffer.from(await res.arrayBuffer())

describe('Android releases', () => {
  it('offers a version only once it is live, and serves the same bytes', async () => {
    expect((await get('latest')).status).toBe(404)
    const { apk, release } = await upload(14)
    expect((await get('latest')).status).toBe(404)
    expect((await bytes(await get('apk/14'))).equals(apk)).toBe(true)

    expect((await send('POST', 'releases/14/live')).status).toBe(200)
    expect(await (await get('latest')).json()).toEqual({
      versionCode: 14,
      versionName: '1.14',
      size: 4000,
      sha256: release.sha256,
      url: '/api/android/apk/14',
    })
    const download = await get('download')
    expect(download.headers.get('content-type')).toBe('application/vnd.android.package-archive')
    expect(download.headers.get('content-disposition')).toContain('FormArc-1.14.apk')
    expect((await bytes(download)).equals(apk)).toBe(true)
  })

  it('refuses a version that is not newer', async () => {
    await publish(14)
    for (const path of ['releases/14', 'releases/13', 'releases/14/live']) {
      expect((await send('POST', path)).status).toBe(409)
    }
    expect((await send('PUT', 'releases/14/parts/0', randomBytes(5))).status).toBe(409)
  })

  it('keeps only the live version and the one before it', async () => {
    for (const code of [14, 15, 16]) await publish(code)
    expect((await get('apk/14')).status).toBe(404)
    expect((await get('apk/15')).status).toBe(200)
    expect([...kv.values.keys()].filter((k) => k.includes(':14'))).toEqual([])
  })

  it('accepts only the Android build of main', async () => {
    const bad: Record<string, string> = {
      'no token': '',
      'other key': buildToken({}, otherKey.privateKey),
      'expired': buildToken({ exp: Math.floor(Date.now() / 1000) - 120 }),
      'other audience': buildToken({ aud: 'https://github.com/EugeneZherebetsky' }),
      'other issuer': buildToken({ iss: 'https://accounts.google.com' }),
      'other repository': buildToken({ repository_id: '1' }),
      'other branch': buildToken({ ref: 'refs/heads/feature' }),
      'other workflow': buildToken({ workflow_ref: 'EugeneZherebetsky/FormArc_Android/.github/workflows/x.yml@refs/heads/main' }),
      'pull request': buildToken({ event_name: 'pull_request' }),
    }
    for (const [name, token] of Object.entries(bad)) {
      expect((await send('PUT', 'releases/14/parts/0', randomBytes(5), token)).status, name).toBe(401)
      expect((await send('POST', 'releases/14/live', {}, token)).status, name).toBe(401)
    }
    expect(kv.values.size).toBe(0)
  })

  it('refuses a broken description or part', async () => {
    const good = { versionName: '1.10', size: 10, sha256: 'a'.repeat(64), parts: 1 }
    for (const change of [{ versionName: '1"\r\n' }, { size: 0 }, { size: 2 ** 40 }, { sha256: 'A' }, { parts: 0 }, { parts: 99 }]) {
      expect((await send('POST', 'releases/14', { ...good, ...change })).status).toBe(400)
    }
    expect((await send('PUT', 'releases/14/parts/0', new Uint8Array())).status).toBe(400)
    expect((await send('POST', 'releases/14/live')).status).toBe(404)
  })

  it('says so when the server has no storage for versions', async () => {
    env = makeEnv()
    expect((await get('latest')).status).toBe(503)
  })
})
