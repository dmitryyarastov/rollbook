import { decode, emptyData } from './historyCodec'
import { specBreakdownSum } from './specific'
import type { AppData } from './types'

// JSON property order can change when a record passes through Postgres.
export function stable(value: unknown): string {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
      : item)
}

function preferences(d: AppData) {
  return stable([d.focus, d.tagList, d.settings])
}

export function isFresh(d: AppData) {
  return !d.sessions.length && !d.competitions.length && !d.promotions.length &&
    !d.stateUpdatedAt && !d.journal?.length && !d.eventPlans?.length && !d.recovery?.length &&
    preferences(d) === preferences(emptyData())
}

type RecordItem = NonNullable<AppData['sessions' | 'competitions' | 'promotions' | 'eventPlans' | 'recovery' | 'journal']>[number]

function describe(item: RecordItem) {
  if ('title' in item) return item.title + (item.deleted ? ' (deleted)' : '')
  if ('name' in item) return item.name
  if ('belt' in item) return item.belt + ' · ' + item.stripes + ' stripes'
  if ('kind' in item) return item.kind === 'feedback' ? 'Coaching feedback' : 'Weekly reflection'
  return 'Recovery check-in'
}

interface Row {
  label: string
  added: number
  identical: number
  conflicts: number
  details: { date: string; name: string; conflict: boolean }[]
}

function compare<T extends RecordItem>(label: string, local: T[], incoming: T[], keys: (row: T) => string[]) {
  const index = new Map<string, T>()
  for (const row of local) for (const key of keys(row)) index.set(key, row)
  const additions: T[] = []
  const counts: Row = { label, added: 0, identical: 0, conflicts: 0, details: [] }
  for (const row of incoming) {
    const match = keys(row).map(key => index.get(key)).find(item => item !== undefined)
    if (match && stable(match) === stable(row)) {
      counts.identical++
      continue
    }
    if (match) counts.conflicts++
    else {
      additions.push(row)
      counts.added++
    }
    counts.details.push({ date: row.date, name: describe(row), conflict: !!match })
  }
  return { counts, additions }
}

const byId = (r: { id: string }) => [r.id]

// The preview and the write use the same matching rules. Recalculate at confirmation.
export function restorePlan(current: AppData, backup: AppData) {
  const sessions = compare('Sessions', current.sessions, backup.sessions, byId)
  const competitions = compare('Competitions', current.competitions, backup.competitions, byId)
  const promotions = compare('Promotions', current.promotions, backup.promotions, byId)
  const events = compare('Event plans', current.eventPlans ?? [], backup.eventPlans ?? [], byId)
  const recovery = compare('Check-ins', current.recovery ?? [], backup.recovery ?? [], row => [row.date])
  const journal = compare('Journal', current.journal ?? [], backup.journal ?? [], row =>
    row.kind === 'reflection' ? ['id:' + row.id, 'week:' + row.date] : ['id:' + row.id])
  const rows = [sessions, competitions, promotions, journal, events, recovery].map(group => group.counts)
  const added = rows.reduce((n, r) => n + r.added, 0)
  const conflicts = rows.reduce((n, r) => n + r.conflicts, 0)
  const hidden = [...sessions.additions, ...competitions.additions].filter(r => r.deleted).length
  const fresh = isFresh(current)
  const different = preferences(current) !== preferences(backup)
  const changes = added > 0 || (fresh && (different || !!backup.stateUpdatedAt))
  const next = !changes ? current : fresh ? { ...backup, pending: current.pending } : {
    ...current,
    ...(sessions.counts.added && { sessions: current.sessions.concat(sessions.additions) }),
    ...(competitions.counts.added && { competitions: current.competitions.concat(competitions.additions) }),
    ...(promotions.counts.added && { promotions: current.promotions.concat(promotions.additions) }),
    ...(journal.counts.added && { journal: (current.journal ?? []).concat(journal.additions) }),
    ...(events.counts.added && { eventPlans: (current.eventPlans ?? []).concat(events.additions) }),
    ...(recovery.counts.added && { recovery: (current.recovery ?? []).concat(recovery.additions) }),
  }
  return { rows, added, conflicts, hidden, fresh, different, changes, next }
}

export function restore(current: AppData, backup: AppData): AppData {
  return restorePlan(current, backup).next
}

export function historyFacts(data: AppData) {
  const active = data.sessions.filter(s => !s.deleted)
  const dates = active.map(s => s.date).sort()
  return {
    sessions: dates.length,
    competitions: data.competitions.filter(c => !c.deleted).length,
    first: dates[0], last: dates[dates.length - 1],
    privateRows: (data.journal?.length ?? 0) + (data.eventPlans?.length ?? 0) + (data.recovery?.length ?? 0),
    pending: data.pending?.length ?? 0,
    inconsistent: active.filter(s => specBreakdownSum(s) > s.specific).length,
  }
}

export function validSnapshot(raw: string) {
  try { decode(raw); return true } catch { return false }
}
