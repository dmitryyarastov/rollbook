/** PostgREST row mapping, reconciliation and paginated reads. */
import { readGoals } from './goals'
import { mergePreferences, readClocks } from './preferences'
import { SUPABASE_ANON_KEY, SUPABASE_URL, SYNC_USER_ID } from './config'
import { canonicalTag, canonicalTags } from './curriculum'
import { emptyData } from './store'
import { isValidRank } from './belts'
import { specBreakdownSum } from './specific'
import type {
  AppData,
  Belt,
  CardioRating,
  CompMatch,
  CompOutcome,
  Competition,
  FocusGoal,
  Placement,
  Promotion,
  RoundMin,
  Session,
  SessionIntensity,
  Settings,
  StateClocks,
  Visibility,
} from './types'

export type Table = 'sessions' | 'competitions' | 'promotions'

export interface RemoteState {
  clocks?: StateClocks
  /** Preserve Postgres sub-millisecond precision for compare-and-set. */
  version?: string
  focus: FocusGoal
  tagList: string[]
  settings: Settings
  updatedAt: number
}

export interface RemotePull {
  unavailable?: Table[]
  sessions: Session[]
  competitions: Competition[]
  promotions: Promotion[]
  state: RemoteState | null
}

/** Demo seed data stays a local plaything — never pushed, never pulled. */
export const isPushable = (s: { id: string }): boolean => !s.id.startsWith('demo-')

// ── Row mapping ──────────────────────────────────────────────────────────────

interface VisibilityRow {
  deleted: boolean
  visibility_at: number
}

function readVisibility(o: Record<string, unknown>): Visibility {
  const v = o.visibility_at
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 8640000000000000
    ? { visibilityAt: v, deleted: o.deleted === true } : {}
}

interface SessionRow extends VisibilityRow {
  notes: string
  id: string
  user_id: string
  date: string
  title: string
  gi: boolean
  rolls: number
  specific: number
  spec_closed: number
  spec_mount: number
  spec_open: number
  spec_side: number
  spec_back: number
  spec_turtle: number
  subs_for: number
  subs_against: number
  round_min: number
  duration_min: number | null
  intensity: number | null
  tags: string[]
  time: string | null
  created_at: string
  updated_at: string
}

export function toRow(s: Session): SessionRow {
  return {
    notes: s.notes ?? '',
    deleted: !!s.deleted,
    visibility_at: s.visibilityAt ?? 0,
    id: s.id,
    user_id: SYNC_USER_ID,
    date: s.date, // verbatim yyyy-mm-dd — never routed through a JS Date
    title: s.title,
    gi: s.gi,
    rolls: s.rolls,
    specific: s.specific,
    spec_closed: s.specClosed,
    spec_mount: s.specMount,
    spec_open: s.specOpen,
    spec_side: s.specSide,
    spec_back: s.specBack,
    spec_turtle: s.specTurtle,
    subs_for: s.subsFor,
    subs_against: s.subsAgainst,
    round_min: s.roundMin,
    duration_min: s.durationMin,
    intensity: s.intensity,
    tags: s.tags,
    time: s.time,
    created_at: new Date(s.createdAt).toISOString(),
    updated_at: new Date(s.updatedAt).toISOString(),
  }
}

const ROUND_MINS: readonly number[] = [4, 5, 6, 8]
const SESSION_INTENSITIES: readonly number[] = [1, 2, 3, 4, 5]
const count = (v: unknown): number => Math.max(0, Math.round(Number(v) || 0))

const wholeBetween = (v: unknown, min: number, max: number): number | null => {
  const n = Number(v)
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

/**
 * Sanitizing pull-side mapper: with no auth, remote rows are untrusted.
 * Unusable rows (bad id/date/timestamps) are dropped; fixable fields are
 * clamped to sane values so tampering can't poison the derived stats.
 */
export function fromRow(r: unknown): Session | null {
  if (typeof r !== 'object' || r === null) return null
  const o = r as Record<string, unknown>
  if (typeof o.id !== 'string' || o.id === '') return null
  if (typeof o.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return null
  const createdAt = typeof o.created_at === 'string' ? Date.parse(o.created_at) : NaN
  const updatedAt = typeof o.updated_at === 'string' ? Date.parse(o.updated_at) : NaN
  if (Number.isNaN(createdAt) || Number.isNaN(updatedAt)) return null
  const roundMin = ROUND_MINS.includes(Number(o.round_min)) ? (Number(o.round_min) as RoundMin) : 5
  return {
    id: o.id,
    date: o.date,
    createdAt,
    updatedAt,
    ...readVisibility(o),
    ...(typeof o.notes === 'string' && o.notes && { notes: o.notes }),
    title: typeof o.title === 'string' ? o.title : '',
    gi: o.gi === true,
    rolls: count(o.rolls),
    specific: Math.min(1000, count(o.specific)),
    specClosed: Math.min(1000, count(o.spec_closed)),
    specMount: Math.min(1000, count(o.spec_mount)),
    specOpen: Math.min(1000, count(o.spec_open)),
    specSide: Math.min(1000, count(o.spec_side)),
    specBack: Math.min(1000, count(o.spec_back)),
    specTurtle: Math.min(1000, count(o.spec_turtle)),
    subsFor: count(o.subs_for),
    subsAgainst: count(o.subs_against),
    roundMin,
    durationMin: wholeBetween(o.duration_min, 1, 600),
    intensity: (SESSION_INTENSITIES.includes(Number(o.intensity)) ? Number(o.intensity) : null) as SessionIntensity | null,
    // String members only, folded to canonical spellings (src/curriculum.ts) and deduplicated.
    tags: canonicalTags(Array.isArray(o.tags) ? o.tags : []),
    time: typeof o.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) ? o.time : null,
  }
}

interface CompetitionRow extends VisibilityRow {
  id: string
  user_id: string
  date: string
  title: string
  gi: boolean
  cardio: number
  placement: string
  worked_well: string
  didnt_work: string
  matches: CompMatch[] // serialized into the jsonb column
  tags: string[]
  created_at: string
  updated_at: string
}

export function toCompRow(c: Competition): CompetitionRow {
  return {
    deleted: !!c.deleted,
    visibility_at: c.visibilityAt ?? 0,
    id: c.id,
    user_id: SYNC_USER_ID,
    date: c.date, // verbatim yyyy-mm-dd — never routed through a JS Date
    title: c.title,
    gi: c.gi,
    cardio: c.cardio,
    placement: c.placement,
    worked_well: c.workedWell,
    didnt_work: c.didntWork,
    matches: c.matches,
    tags: c.tags,
    created_at: new Date(c.createdAt).toISOString(),
    updated_at: new Date(c.updatedAt).toISOString(),
  }
}

const CARDIO_RATINGS: readonly number[] = [0, 1, 2, 3, 4, 5]
const PLACEMENTS: readonly string[] = ['none', 'bronze', 'silver', 'gold']
const OUTCOMES: readonly string[] = ['win', 'loss', 'draw']
/** The jsonb column has no per-field CHECKs — these client caps are the only bounds. */
const MAX_MATCHES = 50
const MAX_POINTS = 1000

function sanitizeMatches(v: unknown): CompMatch[] {
  if (!Array.isArray(v)) return []
  const out: CompMatch[] = []
  for (const m of v.slice(0, MAX_MATCHES)) {
    if (typeof m !== 'object' || m === null) continue
    const o = m as Record<string, unknown>
    // Outcome is semantically essential — no sane default, drop the entry.
    if (typeof o.outcome !== 'string' || !OUTCOMES.includes(o.outcome)) continue
    out.push({
      outcome: o.outcome as CompOutcome,
      myPoints: Math.min(MAX_POINTS, count(o.myPoints)),
      theirPoints: Math.min(MAX_POINTS, count(o.theirPoints)),
      submission: typeof o.submission === 'string' ? o.submission.trim() : '',
    })
  }
  return out
}

/** Sanitizing pull-side mapper for competitions — same trust model as fromRow. */
export function fromCompRow(r: unknown): Competition | null {
  if (typeof r !== 'object' || r === null) return null
  const o = r as Record<string, unknown>
  if (typeof o.id !== 'string' || o.id === '') return null
  if (typeof o.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return null
  const createdAt = typeof o.created_at === 'string' ? Date.parse(o.created_at) : NaN
  const updatedAt = typeof o.updated_at === 'string' ? Date.parse(o.updated_at) : NaN
  if (Number.isNaN(createdAt) || Number.isNaN(updatedAt)) return null
  return {
    id: o.id,
    date: o.date,
    createdAt,
    updatedAt,
    ...readVisibility(o),
    title: typeof o.title === 'string' ? o.title : 'Competition',
    gi: o.gi === true,
    cardio: (CARDIO_RATINGS.includes(Number(o.cardio)) ? Number(o.cardio) : 0) as CardioRating,
    placement: (typeof o.placement === 'string' && PLACEMENTS.includes(o.placement) ? o.placement : 'none') as Placement,
    workedWell: typeof o.worked_well === 'string' ? o.worked_well : '',
    didntWork: typeof o.didnt_work === 'string' ? o.didnt_work : '',
    matches: sanitizeMatches(o.matches),
    tags: canonicalTags(Array.isArray(o.tags) ? o.tags : []),
  }
}

interface PromotionRow {
  id: string
  user_id: string
  date: string
  belt: string
  stripes: number
  created_at: string
  updated_at: string
}

export function toPromoRow(p: Promotion): PromotionRow {
  return {
    id: p.id,
    user_id: SYNC_USER_ID,
    date: p.date, // verbatim yyyy-mm-dd — never routed through a JS Date
    belt: p.belt,
    stripes: p.stripes,
    created_at: new Date(p.createdAt).toISOString(),
    updated_at: new Date(p.updatedAt).toISOString(),
  }
}

/**
 * Sanitizing pull-side mapper for rank events. The belt is the event's whole
 * meaning, so an unknown belt drops the row (no sane default — a guessed
 * belt would silently re-rank the character); stripes outside the belt's
 * cap also drop it rather than clamp, for the same reason.
 */
export function fromPromoRow(r: unknown): Promotion | null {
  if (typeof r !== 'object' || r === null) return null
  const o = r as Record<string, unknown>
  if (typeof o.id !== 'string' || o.id === '') return null
  if (typeof o.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return null
  const createdAt = typeof o.created_at === 'string' ? Date.parse(o.created_at) : NaN
  const updatedAt = typeof o.updated_at === 'string' ? Date.parse(o.updated_at) : NaN
  if (Number.isNaN(createdAt) || Number.isNaN(updatedAt)) return null
  const rank = { belt: o.belt as Belt, stripes: Number(o.stripes) }
  if (typeof o.belt !== 'string' || !isValidRank(rank)) return null
  return { id: o.id, date: o.date, createdAt, updatedAt, belt: rank.belt, stripes: rank.stripes }
}

const folded = (list: string[]): string[] | null => (list.length > 0 ? list : null)

export function fromStateRow(r: unknown): RemoteState | null {
  if (typeof r !== 'object' || r === null) return null
  const o = r as Record<string, unknown>
  const updatedAt = typeof o.updated_at === 'string' ? Date.parse(o.updated_at) : NaN
  if (Number.isNaN(updatedAt)) return null
  const base = emptyData()
  const s = (typeof o.state === 'object' && o.state !== null ? o.state : {}) as Record<string, unknown>
  const focus = (typeof s.focus === 'object' && s.focus !== null ? s.focus : {}) as Record<string, unknown>
  const settings = (typeof s.settings === 'object' && s.settings !== null ? s.settings : {}) as Record<string, unknown>
  const goals = settings.trainingGoals === undefined ? undefined : readGoals(settings.trainingGoals)
  if (goals === null) return null
  return {
    focus: {
      title: typeof focus.title === 'string' ? focus.title : base.focus.title,
      tag: typeof focus.tag === 'string' ? canonicalTag(focus.tag) : base.focus.tag,
    },
    // Canonical spellings, duplicates collapsed — the same fold as store.load,
    // so a stale device's old spelling can never resurrect a renamed tag. A
    // list with nothing left after the fold counts as empty: defaults.
    tagList: folded(Array.isArray(s.tagList) ? canonicalTags(s.tagList) : []) ?? base.tagList,
    settings: {
      // Clamped to a positive integer: a tampered 0/negative goal would make
      // every empty week "qualify" and stall the streak walks.
      weeklyGoal:
        typeof settings.weeklyGoal === 'number' && Number.isFinite(settings.weeklyGoal) && settings.weeklyGoal >= 1
          ? Math.round(settings.weeklyGoal)
          : base.settings.weeklyGoal,
      showMilestones:
        typeof settings.showMilestones === 'boolean' ? settings.showMilestones : base.settings.showMilestones,
      ...(goals && { trainingGoals: goals }),
    },
    updatedAt,
    version: o.updated_at as string,
    ...(s.clocks && typeof s.clocks === 'object' ? { clocks: readClocks(s.clocks, updatedAt) } : {}),
  }
}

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
