import { useEffect } from 'react'
import { getAnyExercise, loadCatalog } from '../data/catalog'
import { WORKOUTS } from '../data/program'
import { routineFor } from '../data/routines'
import { resolveExercise } from './progress'
import { dateToISO } from './schedule'
import type { Store } from './store'
import type { CustomPlan, Settings } from './types'

/** Pictures of the warm-up, the cool-down, every plan and the built-in workouts scheduled from today on. */
export function planPictures(
  plans: Pick<CustomPlan, 'items'>[],
  settings: Settings,
  routines: Store['routines'] = {},
  today = dateToISO(new Date()),
): string[] {
  const kinds = new Set(Object.values(settings.schedule).flatMap((d) => (d.date >= today && d.kind !== 'Custom' ? [d.kind] : [])))
  const builtIn = [...kinds].flatMap((kind) =>
    WORKOUTS[kind].slots.map((slot) => ({ exerciseId: resolveExercise(kind, slot, settings) })),
  )
  const ids = [...routineFor('warmup', routines.warmup, false), ...routineFor('cooldown', routines.cooldown, false), ...plans.flatMap((p) => p.items), ...builtIn].flatMap((x) => x.exerciseId ?? [])
  return [...new Set(ids.flatMap((id) => getAnyExercise(id).images))]
}

/** Loads these pictures ahead, so the service worker has them for a workout without internet. */
export function useOfflinePictures(plans: CustomPlan[], settings: Settings, routines: Store['routines']) {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const stop = new AbortController()
    const run = async () => {
      // Only a page under the service worker's control saves what it loads.
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) return
      if ((await loadCatalog()).length === 0) return
      for (const url of planPictures(plans, settings, routines)) {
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
  }, [plans, settings, routines])
}
