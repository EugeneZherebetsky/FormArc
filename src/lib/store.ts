import { createContext, useContext } from 'react'
import type { ActiveSession } from './session'
import type { AuthUser, CustomPlan, Session, Settings, SyncStatus } from './types'

export interface Store {
  user: AuthUser | null
  authLoading: boolean
  googleAuthEnabled: boolean
  settings: Settings
  sessions: Session[]
  customPlans: CustomPlan[]
  active: ActiveSession | null
  syncStatus: SyncStatus
  syncError: string | null
  lastSyncedAt: number | null
  updateSettings: (patch: Partial<Settings>) => void
  setActive: (next: ActiveSession | null | ((prev: ActiveSession | null) => ActiveSession | null)) => void
  saveSession: (s: Session) => void
  deleteSession: (id: string) => void
  savePlan: (p: CustomPlan) => void
  deletePlan: (id: string) => void
  login: (username: string, password: string) => Promise<{ ok: boolean; message: string }>
  register: (username: string, password: string, displayName?: string) => Promise<{ ok: boolean; message: string }>
  logout: () => Promise<void>
  syncNow: () => Promise<{ ok: boolean; message: string }>
  importData: (data: unknown) => { imported: number; dropped: number }
  /** Clears this device only. Synced data returns at the next sync. */
  resetAll: () => void
  /** Deletes the account's workouts, plans and schedule and resets settings, except language and theme. */
  deleteAllData: () => Promise<boolean>
}

export const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore must be used inside <StoreProvider>')
  return s
}

export function storageKeys(userId: string | null) {
  const prefix = userId ? `bandfit.u.${userId}` : 'bandfit'
  return {
    settings: `${prefix}.settings.v1`,
    sessions: `${prefix}.sessions.v1`,
    plans: `${prefix}.plans.v1`,
    deletions: `${prefix}.deletions.v1`,
    active: `${prefix}.active.v1`,
  } as const
}

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
