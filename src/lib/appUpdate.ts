// Registers the service worker (sw/sw.js), which lets the app open without internet, and tells when a new version waits.
import { useSyncExternalStore } from 'react'

const CHECK_EVERY_MS = 60 * 60_000
const TAKE_OVER_MS = 2000

let registration: ServiceWorkerRegistration | null = null
let waiting: ServiceWorker | null = null
const listeners = new Set<() => void>()

function setWaiting(next: ServiceWorker | null) {
  waiting = next
  listeners.forEach((fn) => fn())
}

export function startServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const register = async () => {
    const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    registration = reg
    const watch = (worker: ServiceWorker | null) =>
      worker?.addEventListener('statechange', () => {
        // Without a controller this is the first install: there is no older version to replace.
        if (worker.state === 'installed' && navigator.serviceWorker.controller) setWaiting(worker)
        if (worker.state === 'activated' || worker.state === 'redundant') if (waiting === worker) setWaiting(null)
      })
    if (reg.waiting && navigator.serviceWorker.controller) {
      watch(reg.waiting)
      setWaiting(reg.waiting)
    }
    watch(reg.installing)
    reg.addEventListener('updatefound', () => watch(reg.installing))

    // An app on the home screen can stay open for days without loading a page.
    let checkedAt = Date.now()
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_EVERY_MS) return
      checkedAt = Date.now()
      reg.update().catch(() => undefined)
    })
  }
  const start = () => void register().catch((err) => console.warn('FormArc can not open offline here', err))
  // After the page, so that the downloads don't slow down the first visit.
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}

/** Reloads the page, with the new version if one waits. A running workout is saved and stays open. */
export function reloadApp() {
  const next = registration?.waiting
  if (!next) {
    window.location.reload()
    return
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  next.postMessage('skip-waiting')
  // With a second tab open, Chrome sometimes leaves the new version waiting until a page loads.
  window.setTimeout(() => window.location.reload(), TAKE_OVER_MS)
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => waiting !== null,
  )
}
