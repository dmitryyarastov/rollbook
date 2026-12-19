import { readWeeks } from './techniquePlan'
import { SYNC_USER_ID } from './config'
import { readPlan } from './planning'
import { readGoals } from './goals'
import { emptyData } from './historyCodec'
import { MAX_MATCHES, MAX_POINTS, MAX_ROUNDS } from './limits'
import { readClocks } from './preferences'
import { canonicalTag, canonicalTags } from './curriculum'
import { isValidRank } from './belts'
import type {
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

export interface RemoteState {
  clocks?: StateClocks
  /** Preserve Postgres sub-millisecond precision for compare-and-set. */
  version?: string
  focus: FocusGoal
  tagList: string[]
  settings: Settings
  updatedAt: number
}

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
    specific: Math.min(MAX_ROUNDS, count(o.specific)),
    specClosed: Math.min(MAX_ROUNDS, count(o.spec_closed)),
    specMount: Math.min(MAX_ROUNDS, count(o.spec_mount)),
    specOpen: Math.min(MAX_ROUNDS, count(o.spec_open)),
    specSide: Math.min(MAX_ROUNDS, count(o.spec_side)),
    specBack: Math.min(MAX_ROUNDS, count(o.spec_back)),
    specTurtle: Math.min(MAX_ROUNDS, count(o.spec_turtle)),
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
  const planner = settings.planner === undefined ? undefined : readPlan(settings.planner)
  const weeks = settings.techniqueWeeks === undefined ? undefined : readWeeks(settings.techniqueWeeks)
  if (goals === null || planner === null || weeks === null) return null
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
      ...(planner && { planner }),
      ...(weeks && { techniqueWeeks: weeks }),
    },
    updatedAt,
    version: o.updated_at as string,
    ...(s.clocks && typeof s.clocks === 'object' ? { clocks: readClocks(s.clocks, updatedAt) } : {}),
  }
}
