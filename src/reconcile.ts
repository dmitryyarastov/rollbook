import { mergePreferences } from './preferences'
import { specBreakdownSum } from './specific'
import type { RemoteState } from './syncRows'
import type { AppData, Competition, Promotion, Session, Visibility } from './types'

export type Table = 'sessions' | 'competitions' | 'promotions'

export interface RemotePull {
  unavailable?: Table[]
  sessions: Session[]
  competitions: Competition[]
  promotions: Promotion[]
  state: RemoteState | null
}

/** Demo seed data stays a local plaything — never pushed, never pulled. */
export const isPushable = (s: { id: string }): boolean => !s.id.startsWith('demo-')

// ── Merge (last-write-wins) ──────────────────────────────────────────────────

interface Mergeable extends Visibility {
  id: string
  date: string
  createdAt: number
  updatedAt: number
}

/**
 * Per id: strictly-newer remote wins, ties keep local. Remote-only rows are
 * appended; local-only rows are ALWAYS kept — remote is not authoritative
 * for deletions, so remote tampering can never erase history. Returns the
 * same array reference when nothing changed (React bailout). One generic so
 * session and competition merge semantics can never drift.
 */
function mergeById<T extends Mergeable>(
  local: T[],
  remote: T[],
  preferRemoteOnTie?: (l: T, r: T) => boolean,
): T[] {
  const remoteById = new Map<string, T>()
  for (const r of remote) if (isPushable(r)) remoteById.set(r.id, r)
  let changed = false
  const out = local.map((l) => {
    const r = remoteById.get(l.id)
    remoteById.delete(l.id)
    if (!r) return l
    const tied = r.updatedAt === l.updatedAt
    const facts = r.updatedAt > l.updatedAt || (tied && preferRemoteOnTie?.(l, r)) ? r : l
    // An offline edit may change the content, but only an explicit restore
    // can make a deleted row visible again. The server breaks exact ties.
    const visibility = (r.visibilityAt ?? 0) >= (l.visibilityAt ?? 0) ? r : l
    if (facts === l && facts.visibilityAt === visibility.visibilityAt && !!facts.deleted === !!visibility.deleted) return l
    changed = true
    if (facts.visibilityAt === visibility.visibilityAt && !!facts.deleted === !!visibility.deleted) return facts
    return { ...facts, deleted: visibility.deleted, visibilityAt: visibility.visibilityAt }
  })
  if (remoteById.size > 0) {
    changed = true
    out.push(
      ...[...remoteById.values()].sort((a, b) =>
        a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1,
      ),
    )
  }
  return changed ? out : local
}

/**
 * Version-skew repair for the typed specific breakdown. A build that predates
 * a spec_* column drops it on pull; after that device updates, load()
 * backfills zero — the same row at the same updatedAt, minus part of the
 * breakdown (all of it for pre-format builds; only the newer formats for a
 * build that knew some). Left to "ties keep local", that device would push
 * its zeros over the real values forever. So on a tie, the copy carrying MORE
 * typed rounds wins, provided both agree on the total and the richer copy
 * stays within it (app-written rows keep breakdown === specific). One-way by
 * construction: real local values are never replaced by poorer remote ones.
 */
const recoversBreakdown = (l: Session, r: Session): boolean =>
  r.specific === l.specific && specBreakdownSum(r) > specBreakdownSum(l) && specBreakdownSum(r) <= r.specific

export const mergeSessions = (local: Session[], remote: Session[]): Session[] =>
  mergeById(local, remote, (l, r) => recoversBreakdown(l, r) || (!l.notes && !!r.notes && specBreakdownSum(r) >= specBreakdownSum(l)))
export const mergeCompetitions = (local: Competition[], remote: Competition[]): Competition[] =>
  mergeById(local, remote)
export const mergePromotions = (local: Promotion[], remote: Promotion[]): Promotion[] =>
  mergeById(local, remote)

export function mergeAppData(d: AppData, remote: RemotePull): AppData {
  const sessions = mergeSessions(d.sessions, remote.sessions)
  const competitions = mergeCompetitions(d.competitions, remote.competitions)
  const promotions = mergePromotions(d.promotions, remote.promotions)
  const merged = mergePreferences(d, remote.state)
  if (sessions === d.sessions && competitions === d.competitions && promotions === d.promotions) return merged
  return { ...merged, sessions, competitions, promotions }
}
