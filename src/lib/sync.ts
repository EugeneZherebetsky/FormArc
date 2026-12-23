import type { TrackingItem } from './tracking'
import type { AuthUser, CustomPlan, Session, Settings } from './types'

export interface HealthResponse {
  ok: boolean
  dbConfigured: boolean
  googleEnabled?: boolean
}

export interface SyncDeletions {
  sessions: Record<string, number>
  plans: Record<string, number>
}

export interface SyncPullResponse {
  sessions: Session[]
  customPlans: CustomPlan[]
  settings: Settings | null
  deletions?: SyncDeletions
  /** Programs and body data. */
  tracking?: TrackingItem[]
  serverTime: number
}

/**
 * Picks the settings to keep when a device syncs. The server copy wins unless this device has a
 * newer change, such as one made while offline.
 */
export function mergeSettings(local: Settings, remote: Settings | null): { settings: Settings; localIsNewer: boolean } {
  if (!remote) return { settings: local, localIsNewer: true }
  const localIsNewer = (local.updatedAt ?? 0) > (remote.updatedAt ?? 0)
  return { settings: localIsNewer ? local : remote, localIsNewer }
}

/** Items in a push that the server could not save. */
export interface RejectedItems {
  sessions: string[]
  plans: string[]
  settings: boolean
  tracking?: string[]
}

export function countRejected(rejected: RejectedItems | undefined): number {
  return rejected ? rejected.sessions.length + rejected.plans.length + (rejected.settings ? 1 : 0) + (rejected.tracking?.length ?? 0) : 0
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** True when the server could not be reached or could not answer, so the same request may work later. */
export function isConnectionError(err: unknown): boolean {
  // Below 400: something other than the API answered, such as the sign-in page of a public Wi-Fi.
  return !(err instanceof ApiError) || err.status >= 500 || err.status < 400
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new ApiError(res.status, 'Server API is not available on this host.')
  }
  const body = (await res.json()) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(res.status, typeof body.error === 'string' ? body.error : `Request failed (${res.status})`)
  }
  return body as T
}

export const syncApi = {
  health: () => req<HealthResponse>('/api/health', { method: 'GET' }),

  me: (timeoutMs = 10_000) =>
    req<{ user: AuthUser | null; googleEnabled?: boolean }>('/api/auth/me', { method: 'GET', signal: AbortSignal.timeout(timeoutMs) }),

  register: (username: string, password: string, displayName?: string) =>
    req<{ user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    }),

  login: (username: string, password: string) =>
    req<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  pull: () => req<SyncPullResponse>('/api/sync', { method: 'GET', signal: AbortSignal.timeout(30_000) }),

  pushAll: (payload: {
    sessions: Session[]
    customPlans: CustomPlan[]
    settings: Settings
    deletions?: SyncDeletions
    tracking?: TrackingItem[]
  }) =>
    req<{ ok: boolean; applied: number; skippedPlans?: string[]; rejected?: RejectedItems; serverTime: number }>('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveSession: (session: Session) =>
    req<{ ok: boolean; id: string }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(session),
    }),

  deleteSession: (id: string) =>
    req<{ ok: boolean; id: string; deletedAt?: number }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  savePlan: (plan: CustomPlan) =>
    req<{ ok: boolean; id: string; applied?: boolean }>('/api/plans', {
      method: 'POST',
      body: JSON.stringify(plan),
    }),

  deletePlan: (id: string) =>
    req<{ ok: boolean; id: string; deletedAt?: number }>(`/api/plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveTracking: (items: TrackingItem[]) =>
    req<{ ok: boolean; applied?: boolean; serverTime: number }>('/api/tracking', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  saveSettings: (settings: Settings) =>
    req<{ ok: boolean; applied?: boolean }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  legacyStatus: () =>
    req<{ available: boolean; sessions: number; customPlans: number; hasSettings: boolean; requiresPassphrase: boolean }>(
      '/api/legacy',
      { method: 'GET' },
    ),

  claimLegacy: (passphrase?: string) =>
    req<{ ok: boolean; claimedSessions: number; claimedPlans: number; claimedSettings: boolean }>('/api/legacy/claim', {
      method: 'POST',
      body: JSON.stringify({ passphrase: passphrase ?? '' }),
    }),

  listTokens: () => req<{ tokens: ApiTokenItem[] }>('/api/tokens', { method: 'GET' }),

  createToken: (label: string, scopes: 'read' | 'read,write') =>
    req<{ token: string; item: ApiTokenItem }>('/api/tokens', {
      method: 'POST',
      body: JSON.stringify({ label, scopes }),
    }),

  revokeToken: (id: string) =>
    req<{ ok: boolean; id: string }>(`/api/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
}

export interface ApiTokenItem {
  id: string
  label: string
  tokenPrefix: string
  scopes: 'read' | 'read,write' | string
  createdAt: number
  lastUsedAt: number | null
}
