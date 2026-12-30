// Worker entry point: routes /mcp, /api/* and static assets.
import { handleAndroidRoutes } from './androidReleases'
import { MCP_CORS_HEADERS, handleMcpPost } from './mcp'
import { getAuthenticatedUser, handleAuthRoutes } from './auth'
import { sha256Hex } from './crypto'
import { handleDataRoutes } from './data'
import { json } from './http'
import { handleLegacyRoutes } from './legacy'
import { handleMobileAuthRoutes } from './mobileAuth'
import { ensureSchema } from './schema'
import { handleTokenRoutes } from './tokens'
import type { ApiContext, Env, UserApiContext } from './types'

async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method

  const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

  if (path === '/api/health' && method === 'GET') {
    return json({ ok: true, dbConfigured: Boolean(env.DB), googleEnabled })
  }

  if (path.startsWith('/api/android/')) return handleAndroidRoutes(request, env, path, Date.now())

  if (!env.DB) {
    return json({ error: 'Server database (D1) is not bound yet.' }, 503)
  }

  const db = env.DB
  await ensureSchema(db)
  const now = Date.now()

  const ctx: ApiContext = { request, env, db, url, path, method, now, googleEnabled }
  const authResponse = (await handleAuthRoutes(ctx)) ?? (await handleMobileAuthRoutes(ctx))
  if (authResponse) return authResponse

  const user = await getAuthenticatedUser(request, db)
  if (!user) {
    return json({ error: 'Sign in required.' }, 401)
  }
  const userId = user.id

  const userCtx: UserApiContext = { ...ctx, userId }
  for (const handle of [handleDataRoutes, handleLegacyRoutes, handleTokenRoutes]) {
    const res = await handle(userCtx)
    if (res) return res
  }
  return json({ error: 'Not found.' }, 404)
}

async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS })
  }
  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'FormArc MCP endpoint accepts JSON-RPC 2.0 POST requests with Authorization: Bearer <token>.' }),
      {
        status: 405,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          allow: 'POST, OPTIONS',
          ...MCP_CORS_HEADERS,
        },
      },
    )
  }
  if (!env.DB) {
    return new Response(JSON.stringify({ error: 'Server database (D1) is not bound.' }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8', ...MCP_CORS_HEADERS },
    })
  }

  const authHeader = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  const rawToken = match?.[1]?.trim() ?? ''
  if (!rawToken) {
    return new Response(JSON.stringify({ error: 'Missing Authorization: Bearer <token> header.' }), {
      status: 401,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'www-authenticate': 'Bearer realm="FormArc MCP"',
        ...MCP_CORS_HEADERS,
      },
    })
  }

  const db = env.DB
  await ensureSchema(db)
  const tokenHash = await sha256Hex(rawToken)
  const row = await db
    .prepare(
      `SELECT t.id, t.user_id, t.scopes, u.username, u.display_name
       FROM api_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?1`,
    )
    .bind(tokenHash)
    .first<{ id: string; user_id: string; scopes: string; username: string; display_name: string }>()

  if (!row) {
    return new Response(JSON.stringify({ error: 'Invalid or revoked API token.' }), {
      status: 401,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'www-authenticate': 'Bearer realm="FormArc MCP", error="invalid_token"',
        ...MCP_CORS_HEADERS,
      },
    })
  }

  // Update last_used_at asynchronously without delaying response significantly
  await db.prepare('UPDATE api_tokens SET last_used_at = ?1 WHERE id = ?2').bind(Date.now(), row.id).run()

  const scopeSet = new Set(row.scopes.split(',').map((s) => s.trim()))
  return handleMcpPost(request, {
    db,
    assets: env.ASSETS,
    requestUrl: request.url,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    canWrite: scopeSet.has('write'),
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/mcp') {
      try {
        return await handleMcpRequest(request, env)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error'
        return new Response(JSON.stringify({ error: message }), {
          status: 500,
          headers: { 'content-type': 'application/json; charset=utf-8', ...MCP_CORS_HEADERS },
        })
      }
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error'
        return json({ error: message }, 500)
      }
    }
    return env.ASSETS.fetch(request)
  },
}
