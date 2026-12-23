import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'

const ORIGIN = 'https://app.test'
const source = readFileSync('sw/sw.js', 'utf8')
const html = (script: string) => `<script type="module" src="${script}"></script>`

type Entry = [path: string, hash: string]
type Req = { url: string; method?: string; mode?: string; destination?: string }

/** Runs the service worker with a small stand-in for the browser's caches and the network. */
function browser() {
  const stores = new Map<string, Map<string, Response>>()
  const urlOf = (r: string | Req) => (typeof r === 'string' ? r : r.url)
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? stores.set(name, new Map()).get(name)!
      return {
        match: async (r: string | Req, opts?: { ignoreSearch?: boolean }) =>
          (opts?.ignoreSearch ? [...store].find(([key]) => key.split('?')[0] === urlOf(r).split('?')[0])?.[1] : store.get(urlOf(r)))?.clone(),
        put: async (r: string | Req, res: Response) => void store.set(urlOf(r), res),
        keys: async () => [...store.keys()].map((url) => ({ url })),
        delete: async (r: string | Req) => store.delete(urlOf(r)),
      }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  const server = new Map<string, { type: string; body: string }>()
  const requested: string[] = []
  const net = { online: true, tabs: 1 }
  const fetch = async (r: string | Req) => {
    const url = new URL(urlOf(r), ORIGIN)
    requested.push(url.pathname)
    if (!net.online) throw new TypeError('Failed to fetch')
    // Like the real server, which answers an unknown path with the start page.
    const file = server.get(url.pathname) ?? server.get('/')!
    return new Response(file.body, { headers: { 'content-type': file.type } })
  }
  const start = (precache: Entry[]) => {
    const handlers: Record<string, (e: object) => void> = {}
    const self = { location: { origin: ORIGIN }, clients: { claim: async () => {}, matchAll: async () => Array(net.tabs) }, addEventListener: (n: string, fn: (e: object) => void) => (handlers[n] = fn) }
    new Function('self', 'caches', 'fetch', source.replace('= __PRECACHE__', () => `= ${JSON.stringify(precache)}`))(self, caches, fetch)
    const life = async (name: string) => {
      const work: Promise<unknown>[] = []
      handlers[name]({ waitUntil: (p: Promise<unknown>) => work.push(p) })
      await Promise.all(work)
    }
    const open = async (path: string, over: Partial<Req> = {}) => {
      const work: Promise<unknown>[] = []
      let answer: Promise<Response> | undefined
      const request = { url: new URL(path, ORIGIN).href, method: 'GET', mode: 'no-cors', destination: '', ...over }
      handlers.fetch({ request, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => work.push(p) })
      const res = await answer
      await Promise.all(work)
      return res ? { type: res.headers.get('content-type'), body: await res.text() } : null
    }
    return { install: () => life('install'), activate: () => life('activate'), open }
  }
  return { start, server, requested, net, stores }
}

const V1: Entry[] = [['/assets/a1.js', '1'], ['/data.json', '1'], ['/', '1']]
const V2: Entry[] = [['/assets/a2.js', '2'], ['/data.json', '1'], ['/', '2']]
const navigate = { mode: 'navigate' }

describe('service worker', () => {
  let b: ReturnType<typeof browser>
  const publish = (script: string, body: string) => {
    b.server.set('/', { type: 'text/html', body: html(script) })
    b.server.set(script, { type: 'text/javascript', body })
  }
  beforeEach(() => {
    b = browser()
    publish('/assets/a1.js', 'one')
    b.server.set('/data.json', { type: 'application/json', body: '[]' })
    b.server.set('/pic.webp', { type: 'image/webp', body: 'picture' })
  })

  it('opens every address of the app without internet', async () => {
    const sw = b.start(V1)
    await sw.install()
    b.net.online = false
    for (const path of ['/', '/?auth=x', '/some/page']) expect((await sw.open(path, navigate))?.body).toContain('a1.js')
    expect((await sw.open('/assets/a1.js'))?.body).toBe('one')
  })

  it('leaves the server API, other files and other sites alone', async () => {
    const sw = b.start(V1)
    await sw.install()
    expect(await sw.open('/api/sync')).toBeNull()
    expect(await sw.open('/api/auth/google/callback', navigate)).toBeNull()
    expect(await sw.open('/mcp')).toBeNull()
    expect(await sw.open('/robots.txt', navigate)).toBeNull()
    expect(await sw.open('/', { method: 'POST' })).toBeNull()
    expect(await sw.open('https://other.test/x.webp')).toBeNull()
  })

  it('downloads only what changed, and keeps the old version working until it is replaced', async () => {
    const old = b.start(V1)
    await old.install()
    publish('/assets/a2.js', 'two')
    b.requested.length = 0
    const next = b.start(V2)
    await next.install()
    expect(b.requested.sort()).toEqual(['/', '/assets/a2.js'])
    expect((await old.open('/', navigate))?.body).toContain('a1.js')
    await next.activate()
    expect((await next.open('/', navigate))?.body).toContain('a2.js')
    expect([...b.stores.get('formarc-app-v1')!.keys()].sort()).toEqual([`${ORIGIN}/?v=2`, `${ORIGIN}/assets/a2.js?v=2`, `${ORIGIN}/data.json?v=1`])
  })

  it('keeps the old scripts while another tab still runs them', async () => {
    await b.start(V1).install()
    publish('/assets/a2.js', 'two')
    b.server.delete('/assets/a1.js')
    const next = b.start(V2)
    await next.install()
    b.net.tabs = 2
    await next.activate()
    expect((await next.open('/assets/a1.js'))?.body).toBe('one')
    expect((await next.open('/', navigate))?.body).toContain('a2.js')
    b.net.tabs = 1
    await next.activate()
    expect([...b.stores.get('formarc-app-v1')!.keys()]).not.toContain(`${ORIGIN}/assets/a1.js?v=1`)
  })

  it('does not install a version that is only partly published', async () => {
    // The new script isn't there yet, so the server answers with the start page.
    await expect(b.start(V2).install()).rejects.toThrow('/assets/a2.js')
    // The script is there, but the start page is still the old one.
    b.server.set('/assets/a2.js', { type: 'text/javascript', body: 'two' })
    await expect(b.start(V2).install()).rejects.toThrow('another version')
  })

  it('keeps pictures it has seen, refreshes them, and never saves a page as a picture', async () => {
    const sw = b.start(V1)
    const image = { destination: 'image' }
    expect((await sw.open('/pic.webp', image))?.body).toBe('picture')
    b.server.set('/pic.webp', { type: 'image/webp', body: 'new picture' })
    expect((await sw.open('/pic.webp', image))?.body).toBe('picture')
    expect((await sw.open('/pic.webp', image))?.body).toBe('new picture')
    await sw.open('/missing.webp', image)
    b.net.online = false
    expect((await sw.open('/pic.webp', image))?.body).toBe('new picture')
    expect((await sw.open('/missing.webp', image))?.type).toBe('image/svg+xml')
  })
})
