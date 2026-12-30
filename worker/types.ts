// Shared types for the worker.

export interface Env {
  ASSETS: Fetcher
  DB?: D1Database
  SYNC_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Comma-separated client IDs that Google ID tokens from the mobile app may be issued to. */
  GOOGLE_MOBILE_CLIENT_IDS?: string
  /** Cloudflare rate limiting binding for sign-in endpoints, keyed by client IP. Optional in local dev. */
  AUTH_RATE_LIMITER?: RateLimit
  /** Published Android versions, see androidReleases.ts. Missing in pull-request previews. */
  APP_RELEASES?: KVNamespace
}

export interface ApiTokenRow {
  id: string
  user_id: string
  label: string
  token_prefix: string
  token_hash: string
  scopes: string
  created_at: number
  last_used_at: number | null
}

export interface UserRow {
  id: string
  username: string
  display_name: string
  password_hash: string
  password_salt: string
  google_sub: string | null
  email: string | null
  created_at: number
}

export interface PublicUser {
  id: string
  username: string
  displayName: string
  email?: string
  hasGoogle?: boolean
}

export interface SessionRow {
  id: string
  user_id: string
  workout: string
  plan_id: string | null
  plan_name: string | null
  started_at: number
  ended_at: number
  duration_sec: number
  week: number
  warmup_done: number
  cooldown_done: number
  exercises_json: string
  effort: number | null
  notes: string | null
  updated_at: number
}

export interface PlanRow {
  id: string
  user_id: string
  name: string
  notes: string | null
  items_json: string
  created_at: number
  updated_at: number
}

export interface SettingsRow {
  key: string
  value_json: string
  updated_at: number
}

export interface DeletionRow {
  kind: 'session' | 'plan'
  id: string
  deleted_at: number
}

/** Values every /api route handler needs. */
export interface ApiContext {
  request: Request
  env: Env
  db: D1Database
  url: URL
  path: string
  method: string
  now: number
  googleEnabled: boolean
}

/** Context for routes that need a signed-in user. */
export interface UserApiContext extends ApiContext {
  userId: string
}
