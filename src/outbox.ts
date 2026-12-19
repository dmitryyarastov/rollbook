import { SUPABASE_URL, SYNC_USER_ID } from './config'
import { preferences, samePreferences } from './preferences'
import { baseHeaders, isPushable, TIMEOUT_MS, toCompRow, toPromoRow, toRow } from './sync'
import type { RemotePull, Table } from './sync'
import type { AppData, Visibility } from './types'

const tables: Table[] = ['sessions', 'competitions', 'promotions']
const key = (table: Table, id: string) => table + ':' + id

// Track work in the same localStorage write as its payload. Reconciliation
// also discovers legacy rows, imported backups and lost acknowledgements.
export function enqueue(before: AppData, after: AppData): AppData {
  if (after === before) return before
  const pending = new Set(before.pending)
  for (const table of tables) {
    if (after[table] === before[table]) continue
    const known = new Map(before[table].map(r => [r.id, r] as const))
    for (const row of after[table]) {
      if (!isPushable(row)) continue
      const old = known.get(row.id)
      const token = key(table, row.id)
      if (old?.updatedAt !== row.updatedAt) pending.add(token)
      if (old && 'visibilityAt' in row && row.visibilityAt !== ('visibilityAt' in old ? old.visibilityAt : 0))
        pending.add('visibility:' + token)
    }
  }
  if (after.stateUpdatedAt && after.stateUpdatedAt !== before.stateUpdatedAt) pending.add('app_state')
  return { ...after, pending: [...pending] }
}

export interface Write {
  path: string
  method: 'POST' | 'PATCH'
  body: unknown
  keys: string[]
}

export function plan(data: AppData, remote: RemotePull) {
  const writes: Write[] = []
  const pending: string[] = []
  function records<T extends Visibility & { id: string; updatedAt: number }>(
    table: Table, local: T[], server: T[], encode: (r: T) => object,
  ) {
    const versions = new Map(server.map(r => [r.id, r]))
    const inserts: T[] = []
    for (const row of local) {
      if (!isPushable(row)) continue
      const version = versions.get(row.id)
      const token = key(table, row.id)
      if (version && (row.visibilityAt ?? 0) > (version.visibilityAt ?? 0)) {
        const visibilityKey = 'visibility:' + token
        pending.push(visibilityKey)
        if (!remote.unavailable?.includes(table)) writes.push({
          path: table + '?user_id=eq.' + SYNC_USER_ID + '&id=eq.' + encodeURIComponent(row.id) +
            '&visibility_at=lt.' + row.visibilityAt,
          method: 'PATCH', body: { deleted: !!row.deleted, visibility_at: row.visibilityAt }, keys: [visibilityKey],
        })
      }
      if (version && version.updatedAt >= row.updatedAt) continue
      pending.push(token)
      if (remote.unavailable?.includes(table)) continue
      if (version === undefined) inserts.push(row)
      else {
        // PostgreSQL evaluates this condition while updating the row. A
        // concurrent equal or newer edit turns this into a zero-row response.
        const id = encodeURIComponent(row.id)
        const limit = encodeURIComponent(new Date(row.updatedAt).toISOString())
        const body: Record<string, unknown> = { ...encode(row) }
        delete body.deleted
        delete body.visibility_at
        writes.push({ path: table + '?user_id=eq.' + SYNC_USER_ID + '&id=eq.' + id +
          '&updated_at=lt.' + limit, method: 'PATCH', body, keys: [token] })
      }
    }
    for (let i = 0; i < inserts.length; i += 100) {
      const batch = inserts.slice(i, i + 100)
      // Plain INSERT. A competing insert causes 409 and a fresh pull, never an overwrite.
      writes.push({ path: table, method: 'POST', body: batch.map(encode), keys: batch.map(r => key(table, r.id)) })
    }
  }
  records('sessions', data.sessions, remote.sessions, toRow)
  records('competitions', data.competitions, remote.competitions, toCompRow)
  records('promotions', data.promotions, remote.promotions, toPromoRow)

  const state = remote.state
  if (data.stateUpdatedAt > 0 && (!state || !samePreferences(data, state))) {
    const body = {
      user_id: SYNC_USER_ID, state: preferences(data), updated_at: new Date(data.stateUpdatedAt).toISOString(),
    }
    pending.push('app_state')
    if (state) {
      if (data.stateUpdatedAt <= state.updatedAt) throw new Error('Merge state before writing')
      const version = state.version ?? new Date(state.updatedAt).toISOString()
      writes.push({ path: 'app_state?user_id=eq.' + SYNC_USER_ID + '&updated_at=eq.' + encodeURIComponent(version),
        method: 'PATCH', body, keys: ['app_state'] })
    } else writes.push({ path: 'app_state', method: 'POST', body, keys: ['app_state'] })
  }
  return { writes, pending }
}

export async function send(write: Write, f: typeof fetch = fetch) {
  const res = await f(SUPABASE_URL + '/rest/v1/' + write.path, {
    method: write.method,
    headers: { ...baseHeaders(), 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(write.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error('Sync write ' + res.status)
  const rows: unknown = await res.json()
  if (!Array.isArray(rows) || rows.length !== write.keys.length) throw new Error('Sync conflict')
}
