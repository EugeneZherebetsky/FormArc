import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cleanPlans, cleanSessions, cleanSettings, parseBackup } from './backup'
import { todayISO, withCarriedLoads } from './progress'
import { StoreContext, readJSON, readLastUser, storageKeys, writeLastUser } from './store'
import type { Store } from './store'
import type { ActiveSession } from './session'
import { adoptTime, ApiError, countRejected, isConnectionError, mergeSettings, settleDeletions, settleSession, settleTime, syncApi } from './sync'
import type { SentChanges, SyncDeletions } from './sync'
import { applyToSchedule } from './programs'
import { adoptTimes, bodyLogOf, cleanTracking, mergeTracking, programsOf, routinesOf, settleTimes, stamp, trackingToPush } from './tracking'
import type { Program, RoutineId, RoutineMove, TrackingItem } from './tracking'
import { DEFAULT_SETTINGS } from './types'
import type { AuthUser, CustomPlan, Session, Settings, SyncStatus } from './types'

/** A change time that is newer than the copy being replaced, even when this device's clock runs slow. */
function changeTime(previous: number | undefined): number {
  return Math.max(Date.now(), (previous ?? 0) + 1)
}

function notSavedMessage(count: number): string {
  return `Everything else synced, but the server could not save ${count} item${count === 1 ? '' : 's'}. They are still on this device; export a backup to keep them safe.`
}

function planLimitMessage(skipped: number): string {
  return `Everything else synced, but ${skipped} custom plan${skipped === 1 ? ' was' : 's were'} not saved to the server: the limit is 10. Delete a plan, then sync again.`
}

const EMPTY_DELETIONS: SyncDeletions = { sessions: {}, plans: {} }

function cleanDeletions(v: unknown): SyncDeletions {
  const out: SyncDeletions = { sessions: {}, plans: {} }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  const obj = v as Record<string, unknown>
  if (obj.sessions && typeof obj.sessions === 'object' && !Array.isArray(obj.sessions)) {
    for (const [id, ts] of Object.entries(obj.sessions as Record<string, unknown>)) {
      if (typeof ts === 'number' && Number.isFinite(ts)) out.sessions[id] = ts
    }
  }
  if (obj.plans && typeof obj.plans === 'object' && !Array.isArray(obj.plans)) {
    for (const [id, ts] of Object.entries(obj.plans as Record<string, unknown>)) {
      if (typeof ts === 'number' && Number.isFinite(ts)) out.plans[id] = ts
    }
  }
  return out
}

function loadNamespace(userId: string | null) {
  const keys = storageKeys(userId)
  return {
    settings: cleanSettings(readJSON<unknown>(keys.settings, {})),
    sessions: cleanSessions(readJSON<unknown>(keys.sessions, [])).sessions,
    customPlans: cleanPlans(readJSON<unknown>(keys.plans, [])),
    deletions: cleanDeletions(readJSON<unknown>(keys.deletions, EMPTY_DELETIONS)),
    active: readJSON<ActiveSession | null>(keys.active, null),
    tracking: cleanTracking(readJSON<unknown>(keys.tracking, [])),
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false)

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [sessions, setSessions] = useState<Session[]>([])
  const [customPlans, setCustomPlans] = useState<CustomPlan[]>([])
  const [deletions, setDeletions] = useState<SyncDeletions>(EMPTY_DELETIONS)
  const [active, setActiveState] = useState<ActiveSession | null>(null)
  const [tracking, setTracking] = useState<TrackingItem[]>([])

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const [syncError, setSyncError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [guestSessions, setGuestSessions] = useState<Session[]>([])

  /** The open account, changed at once and not at the next render, so a slow reply can't reach another account. */
  const accountRef = useRef<string | null>(null)
  /** A change could not be sent. The next request that works is followed by a full sync. */
  const unsentRef = useRef(false)
  const reconnectingRef = useRef(false)
  const firstRetryRef = useRef(true)

  const stateRef = useRef({ user, settings, sessions, customPlans, deletions, tracking })
  useEffect(() => {
    stateRef.current = { user, settings, sessions, customPlans, deletions, tracking }
  }, [user, settings, sessions, customPlans, deletions, tracking])

  // Persist to the active user's own localStorage namespace (or guest namespace when signed out),
  // but never overwrite storage before the initial /api/auth/me check completes.
  const userId = user?.id ?? null
  useEffect(() => {
    if (authLoading) return
    const keys = storageKeys(userId)
    localStorage.setItem(keys.settings, JSON.stringify(settings))
  }, [authLoading, userId, settings])
  useEffect(() => {
    if (authLoading) return
    const keys = storageKeys(userId)
    localStorage.setItem(keys.sessions, JSON.stringify(sessions))
  }, [authLoading, userId, sessions])
  useEffect(() => {
    if (authLoading) return
    const keys = storageKeys(userId)
    localStorage.setItem(keys.plans, JSON.stringify(customPlans))
  }, [authLoading, userId, customPlans])
  useEffect(() => {
    if (authLoading) return
    const keys = storageKeys(userId)
    localStorage.setItem(keys.deletions, JSON.stringify(deletions))
  }, [authLoading, userId, deletions])
  useEffect(() => {
    if (authLoading) return
    const keys = storageKeys(userId)
    if (active) localStorage.setItem(keys.active, JSON.stringify(active))
    else localStorage.removeItem(keys.active)
  }, [authLoading, userId, active])

  useEffect(() => {
    if (authLoading) return
    localStorage.setItem(storageKeys(userId).tracking, JSON.stringify(tracking))
  }, [authLoading, userId, tracking])

  const handleSyncError = useCallback((err: unknown) => {
    if (isConnectionError(err)) {
      unsentRef.current = true
      setSyncStatus('offline')
      setSyncError(null)
      return
    }
    if (err instanceof ApiError) {
      if (err.status === 401) {
        setSyncStatus('unauthorized')
        setSyncError('Session expired. Please sign in again.')
        return
      }
      setSyncStatus('error')
      setSyncError(err.message)
      return
    }
    setSyncStatus('error')
    setSyncError(err instanceof Error ? err.message : 'Sync failed.')
  }, [])

  /** Shows an account with the data saved on this device. The caller syncs it. */
  const openAccount = useCallback((next: AuthUser, ns: ReturnType<typeof loadNamespace>) => {
    accountRef.current = next.id
    writeLastUser(next)
    setUser(next)
    setSettings(ns.settings)
    setSessions(ns.sessions)
    setCustomPlans(ns.customPlans)
    setDeletions(ns.deletions)
    setActiveState(ns.active)
    setTracking(ns.tracking)
    setGuestSessions(loadNamespace(null).sessions)
  }, [])

  /** Takes over the server's time for changes that were just saved, unless another account was opened meanwhile. */
  const settleSaved = useCallback((accountId: string, sentChanges: SentChanges, serverTime: number) => {
    if (accountRef.current !== accountId) return
    const { plans, settings: sentSettings, sessions: sentSessions, deletedPlans, tracking: sentTracking } = sentChanges
    if (plans) setCustomPlans((list) => list.map((p) => settleTime(p, plans.find((x) => x.id === p.id), serverTime)))
    if (sentSettings) setSettings((cur) => settleTime(cur, sentSettings, serverTime))
    if (sentSessions) {
      const sent = new Map(sentSessions.map((x) => [x.id, x]))
      setSessions((list) => list.map((x) => settleSession(x, sent.get(x.id), serverTime)))
    }
    if (sentTracking) setTracking((cur) => settleTimes(cur, sentTracking, serverTime))
    if (deletedPlans) setDeletions((d) => ({ ...d, plans: settleDeletions(d.plans, deletedPlans, serverTime) }))
  }, [])

  const syncWithLocal = useCallback(
    async (accountId: string, saved: {
      settings: Settings
      sessions: Session[]
      customPlans: CustomPlan[]
      deletions: SyncDeletions
      tracking: TrackingItem[]
    }): Promise<{ ok: boolean; message: string }> => {
      setSyncStatus('syncing')
      setSyncError(null)
      try {
        const remote = await syncApi.pull()
        if (accountRef.current !== accountId) return { ok: false, message: 'Sync failed.' }
        // Merge what is on the screen now: a workout may have been saved during the download.
        const local = stateRef.current.user?.id === accountId ? stateRef.current : saved
        // This sync covers every change up to here. A later one that can't be sent sets it again.
        unsentRef.current = false
        const remoteSessions = cleanSessions(remote.sessions).sessions
        const remotePlans = cleanPlans(remote.customPlans)
        const remoteSettings = remote.settings ? cleanSettings(remote.settings) : null
        const remoteDel = cleanDeletions(remote.deletions)
        const remoteTracking = cleanTracking(remote.tracking)
        const pushTracking = trackingToPush(adoptTimes(local.tracking, remoteTracking), remoteTracking)

        // Merge tombstones (latest deletedAt wins for each id)
        const mergedDelSessions: Record<string, number> = { ...remoteDel.sessions }
        const pushDelSessions: Record<string, number> = {}
        for (const [id, ts] of Object.entries(local.deletions.sessions)) {
          if ((mergedDelSessions[id] ?? 0) < ts) {
            mergedDelSessions[id] = ts
            pushDelSessions[id] = ts
          }
        }
        const mergedDelPlans: Record<string, number> = { ...remoteDel.plans }
        const pushDelPlans: Record<string, number> = {}
        for (const [id, ts] of Object.entries(local.deletions.plans)) {
          if ((mergedDelPlans[id] ?? 0) < ts) {
            mergedDelPlans[id] = ts
            pushDelPlans[id] = ts
          }
        }

        // Merge sessions while respecting tombstones
        const mergedSessionsMap = new Map<string, Session>()
        for (const s of remoteSessions) {
          const delTs = mergedDelSessions[s.id]
          if (delTs !== undefined && delTs >= s.endedAt) continue
          mergedSessionsMap.set(s.id, s)
        }
        const localOnlySessions: Session[] = []
        for (const s of local.sessions) {
          const delTs = mergedDelSessions[s.id]
          if (delTs !== undefined && delTs >= s.endedAt) continue
          if (!mergedSessionsMap.has(s.id)) {
            mergedSessionsMap.set(s.id, s)
            localOnlySessions.push(s)
          }
        }
        const mergedSessions = [...mergedSessionsMap.values()].sort((a, b) => a.startedAt - b.startedAt)

        // Merge custom plans while respecting tombstones
        const mergedPlansMap = new Map<string, CustomPlan>()
        for (const p of remotePlans) {
          const delTs = mergedDelPlans[p.id]
          if (delTs !== undefined && delTs >= p.updatedAt) continue
          mergedPlansMap.set(p.id, p)
        }
        const plansToPush: CustomPlan[] = []
        for (const own of local.customPlans) {
          const p = adoptTime(own, mergedPlansMap.get(own.id))
          const delTs = mergedDelPlans[p.id]
          if (delTs !== undefined && delTs >= p.updatedAt) continue
          const existing = mergedPlansMap.get(p.id)
          if (!existing || p.updatedAt > existing.updatedAt) {
            mergedPlansMap.set(p.id, p)
            plansToPush.push(p)
          }
        }
        const mergedPlans = [...mergedPlansMap.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10)
        const allowedPlanIds = new Set(mergedPlans.map((p) => p.id))
        const filteredPlansToPush = plansToPush.filter((p) => allowedPlanIds.has(p.id))

        const { settings: mergedSettings, localIsNewer: pushSettings } = mergeSettings(adoptTime(local.settings, remoteSettings), remoteSettings)
        const mergedDeletions: SyncDeletions = { sessions: mergedDelSessions, plans: mergedDelPlans }

        setSessions(mergedSessions)
        setCustomPlans(mergedPlans)
        setDeletions(mergedDeletions)
        setSettings(mergedSettings)
        setTracking((cur) => mergeTracking(adoptTimes(cur, remoteTracking), remoteTracking))

        let skippedPlans = 0
        let notSaved = 0
        const hasDelToPush = Object.keys(pushDelSessions).length > 0 || Object.keys(pushDelPlans).length > 0
        if (localOnlySessions.length > 0 || filteredPlansToPush.length > 0 || hasDelToPush || pushSettings || pushTracking.length > 0) {
          const pushed = await syncApi.pushAll({
            sessions: localOnlySessions,
            customPlans: filteredPlansToPush,
            settings: mergedSettings,
            ...(hasDelToPush ? { deletions: { sessions: pushDelSessions, plans: pushDelPlans } } : {}),
            ...(pushTracking.length > 0 ? { tracking: pushTracking } : {}),
          })
          settleSaved(
            accountId,
            {
              plans: filteredPlansToPush,
              settings: mergedSettings,
              sessions: localOnlySessions,
              deletedPlans: pushDelPlans,
              tracking: pushTracking,
            },
            pushed.serverTime,
          )
          skippedPlans = pushed.skippedPlans?.length ?? 0
          notSaved = countRejected(pushed.rejected)
        }

        if (accountRef.current !== accountId) return { ok: false, message: 'Sync failed.' }
        if (unsentRef.current) {
          setSyncStatus('offline')
          return { ok: false, message: 'Some changes are not synced yet.' }
        }
        setSyncStatus('synced')
        setLastSyncedAt(Date.now())
        if (skippedPlans > 0) {
          const message = planLimitMessage(skippedPlans)
          setSyncError(message)
          return { ok: true, message }
        }
        if (notSaved > 0) {
          const message = notSavedMessage(notSaved)
          setSyncError(message)
          return { ok: true, message }
        }
        return { ok: true, message: `Synced ${mergedSessions.length} sessions & ${mergedPlans.length} custom plans.` }
      } catch (err) {
        if (accountRef.current === accountId) {
          unsentRef.current = true
          handleSyncError(err)
        }
        return { ok: false, message: err instanceof Error ? err.message : 'Sync failed.' }
      }
    },
    [handleSyncError, settleSaved],
  )

  const syncNow = useCallback(async () => {
    const id = stateRef.current.user?.id
    if (!id) return { ok: false, message: 'Sign in to sync with the server.' }
    return syncWithLocal(id, stateRef.current)
  }, [syncWithLocal])

  const [isNewGoogleSignup] = useState(() => new URLSearchParams(window.location.search).get('auth') === 'google_created')

  // Check current auth session on startup and load only that user's namespace (or guest if signed out).
  useEffect(() => {
    let cancelled = false
    const applyNamespace = (ns: ReturnType<typeof loadNamespace>) => {
      setSettings(ns.settings)
      setSessions(ns.sessions)
      setCustomPlans(ns.customPlans)
      setDeletions(ns.deletions)
      setActiveState(ns.active)
      setTracking(ns.tracking)
    }
    ;(async () => {
      try {
        // With a weak signal, don't keep someone waiting whose data is on this device. The next try waits longer.
        const { user: me, googleEnabled } = await syncApi.me(readLastUser() ? 3000 : undefined)
        if (cancelled) return
        setGoogleAuthEnabled(Boolean(googleEnabled))
        if (me) {
          const existingNs = loadNamespace(me.id)
          const hasExistingData = existingNs.sessions.length > 0 || existingNs.customPlans.length > 0 || existingNs.tracking.length > 0
          const seed =
            isNewGoogleSignup && !hasExistingData
              ? (() => {
                  const guest = loadNamespace(null)
                  return {
                    settings: guest.settings,
                    sessions: guest.sessions,
                    customPlans: guest.customPlans,
                    deletions: EMPTY_DELETIONS,
                    active: guest.active,
                    tracking: guest.tracking,
                  }
                })()
              : existingNs
          openAccount(me, seed)
          setAuthLoading(false)
          await syncWithLocal(me.id, seed)
          return
        }
        writeLastUser(null)
        applyNamespace(loadNamespace(null))
      } catch {
        if (cancelled) return
        const lastUser = readLastUser()
        if (lastUser) {
          // No connection doesn't mean signed out: open the account's data saved on this device.
          openAccount(lastUser, loadNamespace(lastUser.id))
          unsentRef.current = true
          setSyncStatus('offline')
        } else {
          // Never signed in here, or the Vite dev server without the Worker API.
          applyNamespace(loadNamespace(null))
        }
      } finally {
        if (!cancelled) setAuthLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [openAccount, syncWithLocal, isNewGoogleSignup])

  /** Tries again after a lost connection. */
  const reconnect = useCallback(async () => {
    const id = accountRef.current
    if (!id || reconnectingRef.current) return
    reconnectingRef.current = true
    try {
      const { user: me, googleEnabled } = await syncApi.me()
      if (accountRef.current !== id) return
      setGoogleAuthEnabled(Boolean(googleEnabled))
      if (!me) {
        // Keep the data on the screen: a workout may be running. Signing in again sends it.
        setSyncStatus('unauthorized')
        setSyncError('Session expired. Please sign in again.')
      } else if (me.id !== id) {
        // Another account was opened in another tab.
        const ns = loadNamespace(me.id)
        openAccount(me, ns)
        await syncWithLocal(me.id, ns)
      } else {
        writeLastUser(me)
        setUser(me)
        await syncWithLocal(id, stateRef.current)
      }
    } catch {
      // Still no connection.
    } finally {
      reconnectingRef.current = false
    }
  }, [openAccount, syncWithLocal])

  useEffect(() => {
    if (syncStatus !== 'offline') return
    const retry = () => {
      if (document.visibilityState === 'visible') void reconnect()
    }
    // At the start, offline can also mean that the short first request took too long.
    const soon = firstRetryRef.current ? window.setTimeout(retry, 1000) : undefined
    firstRetryRef.current = false
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', retry)
    const timer = window.setInterval(retry, 30_000)
    return () => {
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', retry)
      window.clearTimeout(soon)
      window.clearInterval(timer)
    }
  }, [syncStatus, reconnect])

  const login = useCallback(
    async (username: string, password: string): Promise<{ ok: boolean; message: string }> => {
      try {
        const { user: loggedIn } = await syncApi.login(username, password)
        const ns = loadNamespace(loggedIn.id)
        openAccount(loggedIn, ns)
        const res = await syncWithLocal(loggedIn.id, ns)
        return res.ok ? { ok: true, message: `Signed in as @${loggedIn.username}` } : res
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Sign in failed.' }
      }
    },
    [openAccount, syncWithLocal],
  )

  const register = useCallback(
    async (username: string, password: string, displayName?: string): Promise<{ ok: boolean; message: string }> => {
      try {
        // Capture any guest workouts/plans on this device to carry into the brand-new account.
        const guest = stateRef.current.user === null ? loadNamespace(null) : null
        const { user: created } = await syncApi.register(username, password, displayName)
        const seed = guest
          ? {
              settings: guest.settings,
              sessions: guest.sessions,
              customPlans: guest.customPlans,
              deletions: EMPTY_DELETIONS,
              active: guest.active,
              tracking: guest.tracking,
            }
          : loadNamespace(created.id)
        openAccount(created, seed)
        const res = await syncWithLocal(created.id, seed)
        return res.ok ? { ok: true, message: `Welcome, ${created.displayName}!` } : res
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Sign up failed.' }
      }
    },
    [openAccount, syncWithLocal],
  )

  const logout = useCallback(async () => {
    try {
      await syncApi.logout()
    } catch {
      // Even if offline, clear local signed-in view.
    }
    const guest = loadNamespace(null)
    accountRef.current = null
    unsentRef.current = false
    writeLastUser(null)
    setGuestSessions([])
    setUser(null)
    setSettings(guest.settings)
    setSessions(guest.sessions)
    setCustomPlans(guest.customPlans)
    setDeletions(guest.deletions)
    setActiveState(guest.active)
    setTracking(guest.tracking)
    setSyncStatus('idle')
    setSyncError(null)
    setLastSyncedAt(null)
  }, [])

  const runRemote = useCallback(
    (fn: (accountId: string) => Promise<unknown>) => {
      const id = stateRef.current.user?.id
      if (!id) return
      void fn(id)
        .then((res) => {
          // Another device saved a newer version: download it instead of keeping this one.
          if (res && typeof res === 'object' && 'applied' in res && res.applied === false) {
            void syncNow()
            return
          }
          // The connection is back, but earlier changes are still only on this device.
          if (unsentRef.current) {
            void syncNow()
            return
          }
          setSyncStatus('synced')
          setLastSyncedAt(Date.now())
          setSyncError(null)
        })
        .catch((err: unknown) => {
          if (accountRef.current === id) handleSyncError(err)
        })
    },
    [handleSyncError, syncNow],
  )

  const sendSettings = useCallback(
    async (accountId: string, next: Settings) => {
      const res = await syncApi.saveSettings(next)
      settleSaved(accountId, { settings: next }, res.serverTime)
      return res
    },
    [settleSaved],
  )

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((s) => {
        const next = { ...s, ...patch, updatedAt: changeTime(s.updatedAt) }
        runRemote((accountId) => sendSettings(accountId, next))
        return next
      })
    },
    [runRemote, sendSettings],
  )

  const saveSession = useCallback(
    (s: Session) => {
      setSessions((list) => [...list.filter((x) => x.id !== s.id), s].sort((a, b) => a.startedAt - b.startedAt))
      setDeletions((d) => {
        if (!(s.id in d.sessions)) return d
        const nextSessions = { ...d.sessions }
        delete nextSessions[s.id]
        return { ...d, sessions: nextSessions }
      })
      setSettings((cur) => {
        if (cur.programStart) return cur
        const next = { ...cur, programStart: todayISO(new Date(s.startedAt)), updatedAt: changeTime(cur.updatedAt) }
        runRemote((accountId) => sendSettings(accountId, next))
        return next
      })
      runRemote(async (accountId) => {
        const res = await syncApi.saveSession(s)
        settleSaved(accountId, { sessions: [s] }, res.serverTime)
        return res
      })
    },
    [runRemote, sendSettings, settleSaved],
  )

  const deleteSession = useCallback(
    (id: string) => {
      const ts = Date.now()
      setSessions((list) => list.filter((x) => x.id !== id))
      setDeletions((d) => ({ ...d, sessions: { ...d.sessions, [id]: ts } }))
      runRemote(() => syncApi.deleteSession(id))
    },
    [runRemote],
  )

  const savePlan = useCallback(
    (plan: CustomPlan) => {
      const existing = stateRef.current.customPlans.find((x) => x.id === plan.id)
      const p = existing ? { ...plan, updatedAt: changeTime(existing.updatedAt) } : plan
      if (!existing && stateRef.current.customPlans.length >= 10) return
      setCustomPlans((list) => [...list.filter((x) => x.id !== p.id), p].sort((a, b) => b.updatedAt - a.updatedAt))
      setDeletions((d) => {
        if (!(p.id in d.plans)) return d
        const nextPlans = { ...d.plans }
        delete nextPlans[p.id]
        return { ...d, plans: nextPlans }
      })
      runRemote(async (accountId) => {
        const res = await syncApi.savePlan(p)
        settleSaved(accountId, { plans: [p] }, res.serverTime)
        return res
      })
    },
    [runRemote, settleSaved],
  )

  const deletePlan = useCallback(
    (id: string) => {
      const ts = changeTime(stateRef.current.customPlans.find((x) => x.id === id)?.updatedAt)
      setCustomPlans((list) => list.filter((x) => x.id !== id))
      setDeletions((d) => ({ ...d, plans: { ...d.plans, [id]: ts } }))
      runRemote(async (accountId) => {
        const res = await syncApi.deletePlan(id)
        if (res.deletedAt !== undefined) settleSaved(accountId, { deletedPlans: { [id]: ts } }, res.deletedAt)
        return res
      })
    },
    [runRemote, settleSaved],
  )

  const saveTracking = useCallback(
    (changes: Omit<TrackingItem, 'updatedAt'>[]) => {
      const items = stamp(stateRef.current.tracking, changes, Date.now())
      // Updated here too, so that a second change before the next render builds on this one.
      stateRef.current = { ...stateRef.current, tracking: mergeTracking(stateRef.current.tracking, items) }
      setTracking((cur) => mergeTracking(cur, items))
      runRemote(async (accountId) => {
        const res = await syncApi.saveTracking(items)
        settleSaved(accountId, { tracking: items }, res.serverTime)
        return res
      })
    },
    [runRemote, settleSaved],
  )

  const changeProgram = useCallback(
    (id: string, next: Program | null) => {
      const { tracking: items, settings: cur } = stateRef.current
      const prev = programsOf(items).find((p) => p.id === id) ?? null
      const { schedule, occupied } = applyToSchedule(cur.schedule ?? {}, prev, next, todayISO())
      let value: Omit<Program, 'id'> | null = null
      if (next) {
        const { id: _id, ...rest } = next
        value = rest
      }
      saveTracking([{ kind: 'program', id, value } as Omit<TrackingItem, 'updatedAt'>])
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      updateSettings({ schedule, ...(tz ? { timeZone: tz } : {}) })
      return { occupied }
    },
    [saveTracking, updateSettings],
  )
  const saveProgram = useCallback((p: Program) => changeProgram(p.id, p), [changeProgram])
  const deleteProgram = useCallback((id: string) => void changeProgram(id, null), [changeProgram])

  const saveBody = useCallback<Store['saveBody']>(
    (date, values) => {
      const changes = Object.entries(values).flatMap(([metric, value]) =>
        value === undefined ? [] : [{ kind: 'body', id: `${date}.${metric}`, value } as Omit<TrackingItem, 'updatedAt'>],
      )
      if (changes.length > 0) saveTracking(changes)
    },
    [saveTracking],
  )

  const saveRoutine = useCallback(
    (id: RoutineId, moves: RoutineMove[] | null) => {
      const value = moves && { moves }
      saveTracking([{ kind: 'routine', id, value } as Omit<TrackingItem, 'updatedAt'>])
    },
    [saveTracking],
  )

  const importData = useCallback(
    (data: unknown) => {
      const backup = parseBackup(data)
      setSessions(backup.sessions)
      // Restoring a backup is a change made now, whatever times the file carries.
      const importedPlans = backup.customPlans.map((p) => ({ ...withCarriedLoads(p, backup.sessions), updatedAt: Date.now() }))
      if (importedPlans.length > 0) setCustomPlans(importedPlans)
      const importedSettings = backup.settings ? { ...backup.settings, updatedAt: Date.now() } : null
      if (importedSettings) setSettings(importedSettings)
      const importedTracking = stamp(stateRef.current.tracking, backup.tracking, Date.now())
      setTracking((cur) => mergeTracking(cur, importedTracking))
      const sentPlans = importedPlans.length > 0 ? importedPlans : stateRef.current.customPlans
      const sentSettings = importedSettings ?? stateRef.current.settings
      runRemote((accountId) =>
        syncApi.pushAll({
          sessions: backup.sessions,
          customPlans: sentPlans,
          settings: sentSettings,
          ...(importedTracking.length > 0 ? { tracking: importedTracking } : {}),
        }).then((res) => {
          settleSaved(
            accountId,
            { plans: sentPlans, settings: sentSettings, sessions: backup.sessions, tracking: importedTracking },
            res.serverTime,
          )
          const skipped = res.skippedPlans?.length ?? 0
          if (skipped > 0) throw new ApiError(400, planLimitMessage(skipped))
          const notSaved = countRejected(res.rejected)
          if (notSaved > 0) throw new ApiError(400, notSavedMessage(notSaved))
        }),
      )
      return { imported: backup.sessions.length, dropped: backup.dropped }
    },
    [runRemote, settleSaved],
  )

  const resetAll = useCallback(() => {
    setSessions([])
    setCustomPlans([])
    setDeletions(EMPTY_DELETIONS)
    setSettings(DEFAULT_SETTINGS)
    setActiveState(null)
    setTracking([])
  }, [])

  const deleteAllData = useCallback(async (): Promise<boolean> => {
    if (!stateRef.current.user) return false
    try {
      // Include items this device has not downloaded yet.
      const remote = await syncApi.pull()
      const { settings: cur, sessions: localSessions, customPlans: localPlans, deletions: localDel } = stateRef.current
      const now = Date.now()
      const removed: SyncDeletions = { sessions: {}, plans: {} }
      for (const s of [...remote.sessions, ...localSessions]) removed.sessions[s.id] = Math.max(now, s.endedAt)
      for (const p of [...remote.customPlans, ...localPlans]) removed.plans[p.id] = Math.max(now, p.updatedAt)
      const fresh: Settings = { ...DEFAULT_SETTINGS, lang: cur.lang, theme: cur.theme, updatedAt: now }
      const allTracking = mergeTracking(stateRef.current.tracking, cleanTracking(remote.tracking))
      const removedTracking = stamp(allTracking, allTracking.map((x) => ({ ...x, value: null }) as TrackingItem), now)
      const { serverTime } = await syncApi.pushAll({ sessions: [], customPlans: [], settings: fresh, deletions: removed, tracking: removedTracking })
      setSessions([])
      setCustomPlans([])
      setDeletions({
        sessions: { ...localDel.sessions, ...removed.sessions },
        plans: settleDeletions({ ...localDel.plans, ...removed.plans }, removed.plans, serverTime),
      })
      setSettings(settleTime(fresh, fresh, serverTime))
      setTracking(settleTimes(removedTracking, removedTracking, serverTime))
      setActiveState(null)
      setSyncStatus('synced')
      setSyncError(null)
      setLastSyncedAt(now)
      return true
    } catch (err) {
      handleSyncError(err)
      return false
    }
  }, [handleSyncError])

  const guestWorkouts = useMemo(
    () => (user ? guestSessions.filter((g) => !(g.id in deletions.sessions) && !sessions.some((s) => s.id === g.id)) : []),
    [user, guestSessions, deletions, sessions],
  )

  const addGuestWorkouts = useCallback(async () => {
    const id = accountRef.current
    if (!id) return { ok: false, message: 'Sign in to sync with the server.' }
    const next = { ...stateRef.current, sessions: [...stateRef.current.sessions, ...guestWorkouts].sort((a, b) => a.startedAt - b.startedAt) }
    // Updated here too, because the sync reads it before the next render.
    stateRef.current = next
    setSessions(next.sessions)
    const res = await syncWithLocal(id, next)
    if (res.ok) {
      // Other accounts on this device must not be offered the same workouts.
      localStorage.setItem(storageKeys(null).sessions, '[]')
      setGuestSessions([])
    }
    return res
  }, [guestWorkouts, syncWithLocal])

  const routines = useMemo(() => routinesOf(tracking), [tracking])
  const programs = useMemo(() => programsOf(tracking), [tracking])
  const body = useMemo(() => bodyLogOf(tracking), [tracking])

  const value = useMemo<Store>(
    () => ({
      user,
      authLoading,
      googleAuthEnabled,
      settings,
      sessions,
      customPlans,
      programs,
      body,
      routines,
      tracking,
      active,
      syncStatus,
      syncError,
      lastSyncedAt,
      updateSettings,
      setActive: setActiveState,
      saveSession,
      deleteSession,
      savePlan,
      deletePlan,
      saveProgram,
      deleteProgram,
      saveBody,
      saveRoutine,
      login,
      register,
      logout,
      guestWorkouts,
      addGuestWorkouts,
      syncNow,
      importData,
      resetAll,
      deleteAllData,
    }),
    [
      user,
      authLoading,
      googleAuthEnabled,
      settings,
      sessions,
      customPlans,
      programs,
      body,
      routines,
      tracking,
      active,
      syncStatus,
      syncError,
      lastSyncedAt,
      updateSettings,
      saveSession,
      deleteSession,
      savePlan,
      deletePlan,
      saveProgram,
      deleteProgram,
      saveBody,
      saveRoutine,
      login,
      register,
      logout,
      guestWorkouts,
      addGuestWorkouts,
      syncNow,
      importData,
      resetAll,
      deleteAllData,
    ],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}
