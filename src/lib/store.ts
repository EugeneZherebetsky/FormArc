import { createContext, useContext } from 'react'
import type { ActiveSession } from './session'
import type { BodyDay, BodyLog, BodyMetric, Program, RoutineId, RoutineMove, TrackingItem } from './tracking'
import type { AuthUser, CustomPlan, Session, Settings, SyncStatus } from './types'

export interface Store {
  user: AuthUser | null
  authLoading: boolean
  googleAuthEnabled: boolean
  settings: Settings
  sessions: Session[]
  customPlans: CustomPlan[]
  /** Newest start date first. */
  programs: Program[]
  body: BodyLog
  /** Edited warm-up and cool-down. A missing one is the standard list. */
  routines: Partial<Record<RoutineId, RoutineMove[]>>
  /** Programs, body data and routines as stored, for backups. */
  tracking: TrackingItem[]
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
  /** Saves the program and puts its workouts in the schedule. Returns how many dates already had another workout. */
  saveProgram: (p: Program) => { occupied: number }
  deleteProgram: (id: string) => void
  /** Saves values of one day. null removes a value. */
  saveBody: (date: string, values: { [M in BodyMetric]?: BodyDay[M] | null }) => void
  /** null goes back to the standard list. */
  saveRoutine: (id: RoutineId, moves: RoutineMove[] | null) => void
  login: (username: string, password: string) => Promise<{ ok: boolean; message: string }>
  register: (username: string, password: string, displayName?: string) => Promise<{ ok: boolean; message: string }>
  logout: () => Promise<void>
  /** Workouts saved on this device while signed out that the account doesn't have. */
  guestWorkouts: Session[]
  addGuestWorkouts: () => Promise<{ ok: boolean; message: string }>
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
    tracking: `${prefix}.tracking.v1`,
  } as const
}

const LAST_USER_KEY = 'bandfit.lastUser.v1'

/** The account last confirmed by the server, so that its data can be opened without a connection. */
export function readLastUser(): AuthUser | null {
  const v = readJSON<Partial<AuthUser> | null>(LAST_USER_KEY, null)
  return v && typeof v.id === 'string' && v.id && typeof v.username === 'string' && typeof v.displayName === 'string' ? (v as AuthUser) : null
}

export function writeLastUser(user: AuthUser | null): void {
  if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user))
  else localStorage.removeItem(LAST_USER_KEY)
}

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
