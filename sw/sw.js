// Service worker: keeps the app on the device, so it opens without internet.
// The build replaces __PRECACHE__ (vite.config.ts) with the app's files and a hash of each file's content.
//
// - App files come from the device. A new version downloads in the background and waits until the person
//   takes it, or until every FormArc tab is closed, so a page never mixes two versions.
// - Pictures and fonts come from the device too, and are refreshed in the background for the next time.
// - /api and /mcp always go to the server. The app keeps its own copy of the account's data (src/lib/store.ts).

/** @type {[path: string, hash: string][]} */
const PRECACHE = __PRECACHE__

const APP_CACHE = 'formarc-app-v1'
const MEDIA_CACHE = 'formarc-media-v1'
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']

// The hash is part of the key, so an old and a new version can share the cache and unchanged files are kept.
const keyOf = ([path, hash]) => `${self.location.origin}${path}?v=${hash}`
const KEYS = new Map(PRECACHE.map((entry) => [entry[0], keyOf(entry)]))

async function store(cache, [path], key) {
  if (await cache.match(key)) return
  const res = await fetch(path, { cache: 'reload' })
  const isHtml = (res.headers.get('content-type') ?? '').includes('text/html')
  // The server answers an unknown path with the start page, which must not be saved as a script.
  if (!res.ok || isHtml !== (path === '/')) throw new Error(`Could not download ${path}`)
  if (path === '/') {
    // While a new version is being published, the server can still answer with the old start page.
    const html = await res.clone().text()
    const scripts = html.match(/\/assets\/[^"']+/g) ?? []
    if (scripts.length === 0 || !scripts.every((s) => KEYS.has(s))) throw new Error('The start page is from another version')
  }
  await cache.put(key, res)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE)
      await Promise.all(PRECACHE.map((entry) => store(cache, entry, keyOf(entry))))
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE)
      const current = new Set(KEYS.values())
      // Another tab still runs the old version and may need its scripts. The next version cleans them up.
      const otherTabs = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).length > 1
      for (const req of await cache.keys()) {
        const inUse = otherTabs && new URL(req.url).pathname.startsWith('/assets/')
        if (!current.has(req.url) && !inUse) await cache.delete(req)
      }
      for (const name of await caches.keys()) {
        if (name.startsWith('formarc-') && name !== APP_CACHE && name !== MEDIA_CACHE) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting()
})

async function fromApp(request, path) {
  const cache = await caches.open(APP_CACHE)
  return (await cache.match(KEYS.get(path))) ?? fetch(request)
}

// Shown offline instead of the browser's broken-picture icon.
const NO_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#8a94a6" opacity=".14"/><path d="M34 40h28v20H34zM36 57l9-9 6 6 4-4 6 7" fill="none" stroke="#8a94a6" stroke-width="2.5" stroke-linejoin="round"/></svg>'

/** A script of the version before this one, for a tab that was open during the update. */
async function fromOldVersion(request) {
  const cache = await caches.open(APP_CACHE)
  return (await cache.match(request.url, { ignoreSearch: true })) ?? fetch(request)
}

async function fromMedia(event) {
  const { request } = event
  const cache = await caches.open(MEDIA_CACHE)
  const saved = await cache.match(request.url)
  const refresh = fetch(request).then(async (res) => {
    const isHtml = (res.headers.get('content-type') ?? '').includes('text/html')
    if (res.status === 200 && !isHtml) await cache.put(request.url, res.clone())
    return res
  })
  if (!saved) {
    if (request.destination !== 'image') return refresh
    return refresh.catch(() => new Response(NO_PICTURE, { headers: { 'content-type': 'image/svg+xml' } }))
  }
  event.waitUntil(refresh.catch(() => undefined))
  return saved
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (FONT_HOSTS.includes(url.hostname)) return event.respondWith(fromMedia(event))
  if (url.origin !== self.location.origin) return
  const { pathname } = url
  if (pathname === '/mcp' || pathname.startsWith('/api/')) return
  if (KEYS.has(pathname)) return event.respondWith(fromApp(request, pathname))
  if (pathname.startsWith('/assets/')) return event.respondWith(fromOldVersion(request))
  if (pathname.endsWith('.webp')) return event.respondWith(fromMedia(event))
  // Every other address of the app is the same start page. Files such as /robots.txt are not.
  if (request.mode === 'navigate' && !pathname.includes('.')) event.respondWith(fromApp(request, '/'))
})
