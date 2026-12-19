/** Paginated PostgREST reads. Keep the existing sync exports for callers. */
import { SUPABASE_ANON_KEY, SUPABASE_URL, SYNC_USER_ID } from './config'
import type { RemotePull, Table } from './reconcile'
import { fromRow, fromCompRow, fromPromoRow, fromStateRow } from './syncRows'

export * from './syncRows'
export * from './reconcile'

export const TIMEOUT_MS = 10_000
export const baseHeaders = () => ({
  apikey: SUPABASE_ANON_KEY,
  Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
})

const PAGE = 500

export async function pullAll(f: typeof fetch = fetch): Promise<RemotePull> {
  const unavailable: Table[] = []
  const get = (path: string) => f(SUPABASE_URL + '/rest/v1/' + path, {
    headers: { ...baseHeaders(), Prefer: 'count=exact' },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  async function pages<T>(table: Table, map: (row: unknown) => T | null) {
    const result: T[] = []
    const seen = new Set<string>()
    let offset = 0
    let total: number | undefined
    for (;;) {
      const res = await get(table + '?select=*&user_id=eq.' + SYNC_USER_ID +
        '&order=id.asc&limit=' + PAGE + '&offset=' + offset)
      if (res.status === 404 && table !== 'sessions' && !offset) {
        unavailable.push(table)
        return result
      }
      if (!res.ok) throw new Error('Pull ' + table + ' ' + res.status)
      const page: unknown = await res.json()
      if (!Array.isArray(page)) throw new Error('Invalid ' + table + ' response')
      const count = res.headers.get('Content-Range')?.split('/')[1]
      if (count && count !== '*') {
        if (!Number.isSafeInteger(Number(count)) || (total !== undefined && Number(count) !== total))
          throw new Error('History changed during pagination')
        total = Number(count)
      }
      for (const row of page) {
        const mapped = map(row)
        if (!mapped) {
          // Keep usable rows visible, but never confirm or write a table
          // whose full set of remote IDs could not be established.
          if (!unavailable.includes(table)) unavailable.push(table)
          continue
        }
        if (seen.has(row.id)) throw new Error('Duplicate page in ' + table)
        seen.add(row.id)
        result.push(mapped)
      }
      offset += page.length
      if (total === undefined ? page.length < PAGE : offset === total) return result
      if (!page.length || (total !== undefined && offset > total)) throw new Error('Incomplete ' + table)
    }
  }
  async function state() {
    const res = await get('app_state?select=*&user_id=eq.' + SYNC_USER_ID)
    if (!res.ok) throw new Error('Pull app_state ' + res.status)
    const rows: unknown = await res.json()
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid app_state')
    if (!rows.length) return null
    const value = fromStateRow(rows[0])
    if (!value) throw new Error('Invalid app_state timestamp')
    return value
  }
  const [sessions, competitions, promotions, remote] = await Promise.all([
    pages('sessions', fromRow), pages('competitions', fromCompRow),
    pages('promotions', fromPromoRow), state(),
  ])
  return { sessions, competitions, promotions, state: remote, unavailable }
}
