import { useEffect } from 'react'
import { getAnyExercise, loadCatalog } from '../data/catalog'
import { COOL_DOWN, WARM_UP } from '../data/program'
import type { CustomPlan } from './types'

/** Pictures of the warm-up, the cool-down and every exercise in the plans. */
export function planPictures(plans: Pick<CustomPlan, 'items'>[]): string[] {
  const ids = [...WARM_UP, ...COOL_DOWN, ...plans.flatMap((p) => p.items)].flatMap((x) => x.exerciseId ?? [])
  return [...new Set(ids.flatMap((id) => getAnyExercise(id).images))]
}

/** Loads the plans' pictures ahead, so the service worker has them for a workout without internet. */
export function useOfflinePictures(plans: CustomPlan[]) {
  useEffect(() => {
    if (plans.length === 0 || !('serviceWorker' in navigator)) return
    const stop = new AbortController()
    const run = async () => {
      // Only a page under the service worker's control saves what it loads.
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) return
      if ((await loadCatalog()).length === 0) return
      for (const url of planPictures(plans)) {
        if (stop.signal.aborted || !navigator.onLine) return
        if (await caches.match(new URL(url, window.location.href).href)) continue
        await fetch(url, { signal: stop.signal, priority: 'low' }).catch(() => undefined)
      }
    }
    // Later than the app's own start and first sync.
    const timer = window.setTimeout(() => void run().catch(() => undefined), 4000)
    return () => {
      window.clearTimeout(timer)
      stop.abort()
    }
  }, [plans])
}
