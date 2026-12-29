// Training programs, body data and edited warm-ups. Each item syncs on its own and the newest change wins, so an app
// version that doesn't know about them can't overwrite them.

export interface TrackingItem {
  kind: string
  id: string
  updatedAt: number
  /** null when the item was deleted. */
  value: unknown
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Largest JSON size of one program. */
const MAX_PROGRAM_CHARS = 50_000
/** The same for an edited warm-up or cool-down. */
const MAX_ROUTINE_CHARS = 10_000
/** Items saved per SQL statement, to stay below D1's limit on the size of one parameter. */
const CHUNK = 20

const BODY_ID = /^\d{4}-\d{2}-\d{2}\.[a-z]{1,20}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function isValue(kind: unknown, id: string, value: unknown): boolean {
  if (kind === 'body') return BODY_ID.test(id) && (value === null || (isNum(value) && value >= 0 && value <= 1000))
  if (kind === 'routine') {
    if (id !== 'warmup' && id !== 'cooldown') return false
    if (value === null) return true
    return (
      isObj(value) &&
      Array.isArray(value.moves) &&
      value.moves.length > 0 &&
      value.moves.every(isObj) &&
      JSON.stringify(value).length <= MAX_ROUTINE_CHARS
    )
  }
  if (kind !== 'program') return false
  if (value === null) return true
  return (
    isObj(value) &&
    typeof value.name === 'string' &&
    value.name.trim() !== '' &&
    typeof value.startDate === 'string' &&
    typeof value.endDate === 'string' &&
    ISO_DATE.test(value.startDate) &&
    ISO_DATE.test(value.endDate) &&
    value.startDate <= value.endDate &&
    JSON.stringify(value).length <= MAX_PROGRAM_CHARS
  )
}

/** Splits items into ones that can be saved and the ids of ones that can't. */
export function validateTracking(list: unknown[]): { items: TrackingItem[]; rejected: string[] } {
  const items = new Map<string, TrackingItem>()
  const rejected: string[] = []
  for (const v of list) {
    const id = isObj(v) && typeof v.id === 'string' ? v.id.slice(0, 200) : ''
    if (!isObj(v) || !id || v.id !== id || !isNum(v.updatedAt) || !isValue(v.kind, id, v.value)) {
      rejected.push(id)
      continue
    }
    const item = { kind: v.kind as string, id, updatedAt: v.updatedAt, value: v.value }
    const key = `${item.kind}:${id}`
    if ((items.get(key)?.updatedAt ?? -Infinity) <= item.updatedAt) items.set(key, item)
  }
  return { items: [...items.values()], rejected }
}

/** Saves items unless the stored copy is newer; a skipped item doesn't count as a changed row. */
export function upsertTrackingStmts(db: D1Database, userId: string, items: TrackingItem[], now: number): D1PreparedStatement[] {
  const rows = items.map((x) => ({
    kind: x.kind,
    id: x.id,
    value: JSON.stringify(x.value),
    // A device whose clock runs fast must not win over every later change.
    at: Math.floor(Math.min(x.updatedAt, now)),
  }))
  // Body entries are tiny, so many fit in one statement. Programs can be large.
  const small = rows.filter((r) => r.kind === 'body')
  const large = rows.filter((r) => r.kind !== 'body')
  const chunks: (typeof rows)[] = []
  for (let i = 0; i < small.length; i += 1000) chunks.push(small.slice(i, i + 1000))
  for (let i = 0; i < large.length; i += CHUNK) chunks.push(large.slice(i, i + CHUNK))
  return chunks.map((chunk) =>
    db
      .prepare(
        `INSERT INTO user_items (user_id, kind, id, value_json, updated_at)
        SELECT ?1, json_extract(value, '$.kind'), json_extract(value, '$.id'), json_extract(value, '$.value'), json_extract(value, '$.at')
        FROM json_each(?2) WHERE true
        ON CONFLICT(user_id, kind, id) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
        WHERE excluded.updated_at >= user_items.updated_at`,
      )
      .bind(userId, JSON.stringify(chunk)),
  )
}

export async function loadTracking(db: D1Database, userId: string): Promise<TrackingItem[]> {
  const res = await db
    .prepare('SELECT kind, id, value_json, updated_at FROM user_items WHERE user_id = ?1')
    .bind(userId)
    .all<{ kind: string; id: string; value_json: string; updated_at: number }>()
  return (res.results ?? []).map((r) => ({
    kind: r.kind,
    id: r.id,
    updatedAt: r.updated_at,
    value: JSON.parse(r.value_json) as unknown,
  }))
}
