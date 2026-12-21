// Per-user workout data: row mapping, validation, upserts and the data routes.
import { json } from './http'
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

export function validateSessionBody(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const s = body as Record<string, unknown>
  if (typeof s.id !== 'string' || !s.id) return null
  if (s.workout !== 'A' && s.workout !== 'B' && s.workout !== 'Custom') return null
  if (typeof s.startedAt !== 'number' || typeof s.endedAt !== 'number' || typeof s.durationSec !== 'number') return null
  if (typeof s.week !== 'number' || !Array.isArray(s.exercises) || s.exercises.length === 0) return null
  return s
}

export function validatePlanBody(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const p = body as Record<string, unknown>
  if (typeof p.id !== 'string' || !p.id) return null
  if (typeof p.name !== 'string' || !p.name.trim()) return null
  if (!Array.isArray(p.items) || p.items.length === 0) return null
  return p
}

export function upsertSessionStmt(db: D1Database, userId: string, s: Record<string, unknown>, now: number) {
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
      s.startedAt,
      s.endedAt,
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
      WHERE custom_plans.user_id = excluded.user_id`,
    )
    .bind(
      p.id,
      userId,
      (p.name as string).trim(),
      typeof p.notes === 'string' && p.notes.trim() ? p.notes.trim() : null,
      JSON.stringify(p.items),
      typeof p.createdAt === 'number' ? p.createdAt : now,
      typeof p.updatedAt === 'number' ? p.updatedAt : now,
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

export function upsertSettingsStmt(db: D1Database, userId: string, settings: Record<string, unknown>, now: number) {
  return db
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
      VALUES (?1, ?2, ?3)
      ON CONFLICT(key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at`,
    )
    .bind(`settings:${userId}`, JSON.stringify(settings), now)
}

/** Per-user sync, sessions, plans and settings. Returns null when no route matches. */
export async function handleDataRoutes(ctx: UserApiContext): Promise<Response | null> {
  const { request, db, path, method, now, userId } = ctx

  // Full pull for this user only
  if (path === '/api/sync' && method === 'GET') {
    const [sessionsRes, plansRes, settingsRow, deletionsRes] = await Promise.all([
      db.prepare('SELECT * FROM sessions WHERE user_id = ?1 ORDER BY started_at ASC').bind(userId).all<SessionRow>(),
      db.prepare('SELECT * FROM custom_plans WHERE user_id = ?1 ORDER BY updated_at DESC').bind(userId).all<PlanRow>(),
      db.prepare('SELECT * FROM app_settings WHERE key = ?1').bind(`settings:${userId}`).first<SettingsRow>(),
      db.prepare('SELECT kind, id, deleted_at FROM user_deletions WHERE user_id = ?1').bind(userId).all<DeletionRow>(),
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
      serverTime: now,
    })
  }

  // Bulk push for this user only
  if (path === '/api/sync/push' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON body.' }, 400)

    const [existingDelRes, existingPlansRes] = await Promise.all([
      db.prepare('SELECT kind, id, deleted_at FROM user_deletions WHERE user_id = ?1').bind(userId).all<DeletionRow>(),
      db.prepare('SELECT id FROM custom_plans WHERE user_id = ?1').bind(userId).all<{ id: string }>(),
    ])
    const delSessions = new Map<string, number>()
    const delPlans = new Map<string, number>()
    for (const d of existingDelRes.results ?? []) {
      if (d.kind === 'session') delSessions.set(d.id, d.deleted_at)
      else if (d.kind === 'plan') delPlans.set(d.id, d.deleted_at)
    }
    const livePlanIds = new Set((existingPlansRes.results ?? []).map((r) => r.id))

    const stmts: D1PreparedStatement[] = []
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
        for (const [id, ts] of Object.entries(del.plans as Record<string, unknown>)) {
          if (typeof ts === 'number' && Number.isFinite(ts)) {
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
        if (!s) continue
        const deletedAt = delSessions.get(s.id as string)
        if (deletedAt !== undefined && deletedAt >= (s.endedAt as number)) continue
        stmts.push(upsertSessionStmt(db, userId, s, now))
        if (deletedAt !== undefined) {
          stmts.push(db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'session' AND id = ?2").bind(userId, s.id))
        }
      }
    }
    if (Array.isArray(body.customPlans)) {
      for (const item of body.customPlans) {
        const p = validatePlanBody(item)
        if (!p) continue
        const planId = p.id as string
        const updatedAt = typeof p.updatedAt === 'number' ? p.updatedAt : now
        const deletedAt = delPlans.get(planId)
        if (deletedAt !== undefined && deletedAt >= updatedAt) continue
        if (!livePlanIds.has(planId)) {
          if (livePlanIds.size >= 10) {
            skippedPlans.push(planId)
            continue
          }
          livePlanIds.add(planId)
        }
        stmts.push(upsertPlanStmt(db, userId, p, now))
        if (deletedAt !== undefined) {
          stmts.push(db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'plan' AND id = ?2").bind(userId, planId))
        }
      }
    }
    if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
      stmts.push(upsertSettingsStmt(db, userId, body.settings as Record<string, unknown>, now))
    }
    if (stmts.length > 0) await db.batch(stmts)
    return json({ ok: true, applied: stmts.length, skippedPlans, serverTime: now })
  }

  // Sessions CRUD (scoped to userId)
  if (path === '/api/sessions' && method === 'POST') {
    const s = validateSessionBody(await request.json().catch(() => null))
    if (!s) return json({ error: 'Invalid session payload.' }, 400)
    await db.batch([
      upsertSessionStmt(db, userId, s, now),
      db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'session' AND id = ?2").bind(userId, s.id),
    ])
    return json({ ok: true, id: s.id })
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
    await db.batch([
      upsertPlanStmt(db, userId, p, now),
      db.prepare("DELETE FROM user_deletions WHERE user_id = ?1 AND kind = 'plan' AND id = ?2").bind(userId, p.id),
    ])
    return json({ ok: true, id: p.id })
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
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid settings payload.' }, 400)
    await upsertSettingsStmt(db, userId, body as Record<string, unknown>, now).run()
    return json({ ok: true })
  }

  return null
}
