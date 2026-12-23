// Per-user workout data: row mapping, validation, upserts and the data routes.
import { endedBy } from '../src/lib/clock'
import { json } from './http'
import { validatePlanBody, validateSessionBody, validateSettingsBody } from './validate'
import { loadTracking, upsertTrackingStmts, validateTracking } from './tracking'
import type { DeletionRow, PlanRow, SessionRow, SettingsRow, UserApiContext } from './types'

export function rowToSession(r: SessionRow) {
  return {
    id: r.id,
    workout: r.workout,
    ...(r.plan_id ? { planId: r.plan_id } : {}),
    ...(r.plan_name ? { planName: r.plan_name } : {}),
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSec: r.duration_sec,
    week: r.week,
    warmupDone: r.warmup_done === 1,
    cooldownDone: r.cooldown_done === 1,
    exercises: JSON.parse(r.exercises_json),
    ...(r.effort !== null ? { effort: r.effort } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
  }
}

export function rowToPlan(r: PlanRow) {
  return {
    id: r.id,
    name: r.name,
    ...(r.notes ? { notes: r.notes } : {}),
    items: JSON.parse(r.items_json),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export function upsertSessionStmt(db: D1Database, userId: string, s: Record<string, unknown>, now: number) {
  const { startedAt, endedAt } = endedBy({ startedAt: s.startedAt as number, endedAt: s.endedAt as number }, now)
  return db
    .prepare(
      `INSERT INTO sessions (
        id, user_id, workout, plan_id, plan_name, started_at, ended_at, duration_sec,
        week, warmup_done, cooldown_done, exercises_json, effort, notes, updated_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
      ON CONFLICT(id) DO UPDATE SET
        workout = excluded.workout,
        plan_id = excluded.plan_id,
        plan_name = excluded.plan_name,
        started_at = excluded.started_at,
        ended_at = excluded.ended_at,
        duration_sec = excluded.duration_sec,
        week = excluded.week,
        warmup_done = excluded.warmup_done,
        cooldown_done = excluded.cooldown_done,
        exercises_json = excluded.exercises_json,
        effort = excluded.effort,
        notes = excluded.notes,
        updated_at = excluded.updated_at
      WHERE sessions.user_id = excluded.user_id`,
    )
    .bind(
      s.id,
      userId,
      s.workout,
      typeof s.planId === 'string' ? s.planId : null,
      typeof s.planName === 'string' ? s.planName : null,
      startedAt,
      endedAt,
      s.durationSec,
      s.week,
      s.warmupDone ? 1 : 0,
      s.cooldownDone ? 1 : 0,
      JSON.stringify(s.exercises),
      typeof s.effort === 'number' ? s.effort : null,
      typeof s.notes === 'string' && s.notes.trim() ? s.notes.trim() : null,
      now,
    )
}

/**
 * When an item was last changed, for "newest change wins". A device whose clock runs fast must not
 * win over every later change, so times in the future count as now.
 */
function changeTime(updatedAt: unknown, now: number): number {
  return typeof updatedAt === 'number' ? Math.min(updatedAt, now) : now
}

/** Saves a plan unless the stored copy is newer; then the statement changes 0 rows. */
export function upsertPlanStmt(db: D1Database, userId: string, p: Record<string, unknown>, now: number) {
  return db
    .prepare(
      `INSERT INTO custom_plans (id, user_id, name, notes, items_json, created_at, updated_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        notes = excluded.notes,
        items_json = excluded.items_json,
        updated_at = excluded.updated_at
      WHERE custom_plans.user_id = excluded.user_id
        AND excluded.updated_at >= MIN(custom_plans.updated_at, ?8)`,
    )
    .bind(
      p.id,
      userId,
      (p.name as string).trim(),
      typeof p.notes === 'string' && p.notes.trim() ? p.notes.trim() : null,
      JSON.stringify(p.items),
      typeof p.createdAt === 'number' ? p.createdAt : now,
      changeTime(p.updatedAt, now),
      now,
    )
}

export function upsertDeletionStmt(db: D1Database, userId: string, kind: 'session' | 'plan', id: string, deletedAt: number) {
  return db
    .prepare(
      `INSERT INTO user_deletions (user_id, kind, id, deleted_at)
      VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(user_id, kind, id) DO UPDATE SET
        deleted_at = CASE WHEN excluded.deleted_at > user_deletions.deleted_at THEN excluded.deleted_at ELSE user_deletions.deleted_at END`,
    )
    .bind(userId, kind, id, deletedAt)
}

/**
 * Saves settings unless the stored copy is newer; then the statement changes 0 rows.
 * Settings without a change time come from older app versions and are always saved.
 */
export function upsertSettingsStmt(db: D1Database, userId: string, settings: Record<string, unknown>, now: number) {
  const stamped = settings.updatedAt === undefined ? settings : { ...settings, updatedAt: changeTime(settings.updatedAt, now) }
  return db
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
      VALUES (?1, ?2, ?3)
      ON CONFLICT(key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
      WHERE ?4 >= MIN(COALESCE(json_extract(app_settings.value_json, '$.updatedAt'), 0), ?3)`,
    )
    .bind(`settings:${userId}`, JSON.stringify(stamped), now, changeTime(settings.updatedAt, now))
}

/** The id of an item that failed validation, so the app can tell which one it was. */
function itemId(item: unknown): string {
  const id = item && typeof item === 'object' ? (item as Record<string, unknown>).id : undefined
  return typeof id === 'string' ? id.slice(0, 200) : ''
}

/** Per-user sync, sessions, plans and settings. Returns null when no route matches. */
export async function handleDataRoutes(ctx: UserApiContext): Promise<Response | null> {
  const { request, db, path, method, now, userId } = ctx

  // Full pull for this user only
  if (path === '/api/sync' && method === 'GET') {
    const [sessionsRes, plansRes, settingsRow, deletionsRes, tracking] = await Promise.all([
      db.prepare('SELECT * FROM sessions WHERE user_id = ?1 ORDER BY started_at ASC').bind(userId).all<SessionRow>(),
      db.prepare('SELECT * FROM custom_plans WHERE user_id = ?1 ORDER BY updated_at DESC').bind(userId).all<PlanRow>(),
      db.prepare('SELECT * FROM app_settings WHERE key = ?1').bind(`settings:${userId}`).first<SettingsRow>(),
      db.prepare('SELECT kind, id, deleted_at FROM user_deletions WHERE user_id = ?1').bind(userId).all<DeletionRow>(),
      loadTracking(db, userId),
    ])
    const deletedSessions: Record<string, number> = {}
    const deletedPlans: Record<string, number> = {}
    for (const d of deletionsRes.results ?? []) {
      if (d.kind === 'session') deletedSessions[d.id] = d.deleted_at
      else if (d.kind === 'plan') deletedPlans[d.id] = d.deleted_at
    }
    return json({
      sessions: (sessionsRes.results ?? []).map(rowToSession),
      customPlans: (plansRes.results ?? []).map(rowToPlan),
      settings: settingsRow ? JSON.parse(settingsRow.value_json) : null,
      deletions: { sessions: deletedSessions, plans: deletedPlans },
      tracking,
      serverTime: now,
    })
  }

  // Bulk push for this user only
  if (path === '/api/sync/push' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body.' }, 400)

    const [existingDelRes, existingPlansRes] = await Promise.all([
      db.prepare('SELECT kind, id, deleted_at FROM user_deletions WHERE user_id = ?1').bind(userId).all<DeletionRow>(),
      db.prepare('SELECT id, updated_at FROM custom_plans WHERE user_id = ?1').bind(userId).all<{ id: string; updated_at: number }>(),
    ])
    const delSessions = new Map<string, number>()
    const delPlans = new Map<string, number>()
    for (const d of existingDelRes.results ?? []) {
      if (d.kind === 'session') delSessions.set(d.id, d.deleted_at)
      else if (d.kind === 'plan') delPlans.set(d.id, d.deleted_at)
    }
    // Plans saved before the server limited change times can still have one in the future.
    const storedPlanTimes = new Map((existingPlansRes.results ?? []).map((r) => [r.id, changeTime(r.updated_at, now)]))
    const livePlanIds = new Set(storedPlanTimes.keys())

    const stmts: D1PreparedStatement[] = []
    /** Runs after the batch with the number of rows the statement changed. */
    const checks = new Map<number, (changes: number) => void>()
    /** Items that could not be saved: broken, or using an id that belongs to another account. */
    const rejected = { sessions: [] as string[], plans: [] as string[], settings: false, tracking: [] as string[] }
    /** Items left alone because the server already has a newer change. */
    const stale = { plans: [] as string[], settings: false }
    /** Plans left out because the account already has 10. Everything else in the push is still saved. */
    const skippedPlans: string[] = []

    if (body.deletions && typeof body.deletions === 'object' && !Array.isArray(body.deletions)) {
      const del = body.deletions as Record<string, unknown>
      if (del.sessions && typeof del.sessions === 'object' && !Array.isArray(del.sessions)) {
        for (const [id, ts] of Object.entries(del.sessions as Record<string, unknown>)) {
          if (typeof ts === 'number' && Number.isFinite(ts)) {
            delSessions.set(id, Math.max(delSessions.get(id) ?? 0, ts))
            stmts.push(upsertDeletionStmt(db, userId, 'session', id, ts))
            stmts.push(db.prepare('DELETE FROM sessions WHERE id = ?1 AND user_id = ?2').bind(id, userId))
          }
        }
      }
      if (del.plans && typeof del.plans === 'object' && !Array.isArray(del.plans)) {
        for (const [id, sentAt] of Object.entries(del.plans as Record<string, unknown>)) {
          if (typeof sentAt === 'number' && Number.isFinite(sentAt)) {
            const ts = changeTime(sentAt, now)
            // The plan was edited on another device after this deletion.
            if ((storedPlanTimes.get(id) ?? 0) > ts) continue
            delPlans.set(id, Math.max(delPlans.get(id) ?? 0, ts))
            livePlanIds.delete(id)
            stmts.push(upsertDeletionStmt(db, userId, 'plan', id, ts))
            stmts.push(db.prepare('DELETE FROM custom_plans WHERE id = ?1 AND user_id = ?2').bind(id, userId))
          }
        }
      }
    }

    if (Array.isArray(body.sessions)) {
      for (const item of body.sessions) {
        const s = validateSessionBody(item)
        if (!s) {
          rejected.sessions.push(itemId(item))
          continue
        }
        const deletedAt = delSessions.get(s.id as string)
        if (deletedAt !== undefined && deletedAt >= (s.endedAt as number)) continue
        checks.set(stmts.length, (changes) => {
          if (changes === 0) rejected.sessions.push(s.id as string)
        })
        stmts.push(upsertSessionStmt(db, userId, s, now))
        if (deletedAt !== undefined) {
          stmts.push(db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'session' AND id = ?2").bind(userId, s.id))
        }
      }
    }
    if (Array.isArray(body.customPlans)) {
      for (const item of body.customPlans) {
        const p = validatePlanBody(item)
        if (!p) {
          rejected.plans.push(itemId(item))
          continue
        }
        const planId = p.id as string
        const updatedAt = changeTime(p.updatedAt, now)
        const deletedAt = delPlans.get(planId)
        if (deletedAt !== undefined && deletedAt >= updatedAt) continue
        if (!livePlanIds.has(planId)) {
          if (livePlanIds.size >= 10) {
            skippedPlans.push(planId)
            continue
          }
          livePlanIds.add(planId)
        }
        checks.set(stmts.length, (changes) => {
          if (changes === 0) (storedPlanTimes.has(planId) ? stale : rejected).plans.push(planId)
        })
        stmts.push(upsertPlanStmt(db, userId, p, now))
        if (deletedAt !== undefined) {
          stmts.push(db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'plan' AND id = ?2").bind(userId, planId))
        }
      }
    }
    if (body.settings !== undefined && body.settings !== null) {
      const settings = validateSettingsBody(body.settings)
      if (settings) {
        checks.set(stmts.length, (changes) => {
          stale.settings = changes === 0
        })
        stmts.push(upsertSettingsStmt(db, userId, settings, now))
      } else {
        rejected.settings = true
      }
    }
    if (Array.isArray(body.tracking)) {
      const { items, rejected: broken } = validateTracking(body.tracking)
      rejected.tracking = broken
      stmts.push(...upsertTrackingStmts(db, userId, items, now))
    }
    if (stmts.length > 0) {
      const results = await db.batch(stmts)
      for (const [i, check] of checks) check(results[i].meta.changes)
    }
    return json({ ok: true, applied: stmts.length, skippedPlans, rejected, stale, serverTime: now })
  }

  // Programs and body data changed on one device
  if (path === '/api/tracking' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as { items?: unknown } | null
    if (!body || !Array.isArray(body.items)) return json({ error: 'Invalid tracking payload.' }, 400)
    const { items, rejected } = validateTracking(body.items)
    if (rejected.length > 0) return json({ error: 'Invalid program or body data.' }, 400)
    if (items.length === 0) return json({ ok: true, applied: true, serverTime: now })
    const results = await db.batch(upsertTrackingStmts(db, userId, items, now))
    // applied is false when another device has saved a newer version of any of them.
    return json({ ok: true, applied: results.reduce((n, r) => n + r.meta.changes, 0) === items.length, serverTime: now })
  }

  // Sessions CRUD (scoped to userId)
  if (path === '/api/sessions' && method === 'POST') {
    const s = validateSessionBody(await request.json().catch(() => null))
    if (!s) return json({ error: 'Invalid session payload.' }, 400)
    const [saved] = await db.batch([
      upsertSessionStmt(db, userId, s, now),
      db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'session' AND id = ?2").bind(userId, s.id),
    ])
    if (saved.meta.changes === 0) return json({ error: 'This workout belongs to another account.' }, 409)
    return json({ ok: true, id: s.id, serverTime: now })
  }

  if (path.startsWith('/api/sessions/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/sessions/'.length))
    if (!id) return json({ error: 'Missing session id.' }, 400)
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE id = ?1 AND user_id = ?2').bind(id, userId),
      upsertDeletionStmt(db, userId, 'session', id, now),
    ])
    return json({ ok: true, id, deletedAt: now })
  }

  // Custom plans CRUD (scoped to userId, max 10 plans per user)
  if (path === '/api/plans' && method === 'POST') {
    const p = validatePlanBody(await request.json().catch(() => null))
    if (!p) return json({ error: 'Invalid custom plan payload.' }, 400)
    const [existing, countRow] = await Promise.all([
      db.prepare('SELECT id FROM custom_plans WHERE id = ?1 AND user_id = ?2').bind(p.id, userId).first(),
      db.prepare('SELECT COUNT(*) as n FROM custom_plans WHERE user_id = ?1').bind(userId).first<{ n: number }>(),
    ])
    if (!existing && (countRow?.n ?? 0) >= 10) {
      return json({ error: 'You can save up to 10 custom plans.' }, 400)
    }
    const [saved] = await db.batch([
      upsertPlanStmt(db, userId, p, now),
      db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'plan' AND id = ?2").bind(userId, p.id),
    ])
    const applied = saved.meta.changes > 0
    if (!applied && !existing) return json({ error: 'This plan belongs to another account.' }, 409)
    // applied is false when another device has saved a newer version.
    return json({ ok: true, id: p.id, applied, serverTime: now })
  }

  if (path.startsWith('/api/plans/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/plans/'.length))
    if (!id) return json({ error: 'Missing plan id.' }, 400)
    await db.batch([
      db.prepare('DELETE FROM custom_plans WHERE id = ?1 AND user_id = ?2').bind(id, userId),
      upsertDeletionStmt(db, userId, 'plan', id, now),
    ])
    return json({ ok: true, id, deletedAt: now })
  }

  // Settings (scoped to userId)
  if (path === '/api/settings' && method === 'PUT') {
    const settings = validateSettingsBody(await request.json().catch(() => null))
    if (!settings) return json({ error: 'Invalid settings payload.' }, 400)
    const saved = await upsertSettingsStmt(db, userId, settings, now).run()
    // applied is false when another device has saved newer settings.
    return json({ ok: true, applied: saved.meta.changes > 0, serverTime: now })
  }

  return null
}
