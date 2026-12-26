// D1 schema bootstrap, run once per isolate on first request.

let schemaReady = false

export async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaReady) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        google_sub TEXT,
        email TEXT,
        created_at INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_deletions (
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        deleted_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, kind, id)
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS api_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        label TEXT NOT NULL,
        token_prefix TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        scopes TEXT NOT NULL DEFAULT 'read',
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      )`,
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id, created_at DESC)'),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS login_failures (
        username TEXT PRIMARY KEY,
        failures INTEGER NOT NULL,
        window_start INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS user_items (
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, kind, id)
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS mobile_codes (
        code_hash TEXT PRIMARY KEY,
        challenge TEXT NOT NULL,
        profile_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    ),
  ])
  // Add columns if migrating an existing D1 database in place.
  for (const sql of [
    "ALTER TABLE sessions ADD COLUMN user_id TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE custom_plans ADD COLUMN user_id TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE users ADD COLUMN google_sub TEXT',
    'ALTER TABLE users ADD COLUMN email TEXT',
  ]) {
    try {
      await db.prepare(sql).run()
    } catch {
      // Column already exists.
    }
  }
  await db.batch([
    db.prepare('CREATE INDEX IF NOT EXISTS idx_sessions_user_started ON sessions(user_id, started_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_custom_plans_user_updated ON custom_plans(user_id, updated_at DESC)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL'),
  ])
  schemaReady = true
}
