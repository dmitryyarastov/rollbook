import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { validateHistory } from './validateHistory'
import { readClocks } from './preferences'
import { isValidRank } from './belts'
import { canonicalTag, canonicalTags } from './curriculum'
import type { AppData } from './types'

export const STORAGE_KEY = 'rollbook:v1'
export const PREVIOUS = STORAGE_KEY + ':previous'
export const ORIGINAL = STORAGE_KEY + ':unreadable'

export const DEFAULT_TAGS = [
  'Half guard',
  'Guard retention',
  'Knee cut',
  'Kimura',
  'De La Riva',
  'DLR X',
  'Leg locks',
  'Sweeps',
  'Passing',
  'Over-under pass',
  'Darce',
  'Mount attacks',
  'Back takes',
  'Escapes',
]

export function emptyData(): AppData {
  return {
    sessions: [],
    competitions: [],
    promotions: [],
    tagList: [...DEFAULT_TAGS],
    focus: { title: '', tag: '' },
    settings: { weeklyGoal: 2, showMilestones: true },
    stateUpdatedAt: 0,
  }
}

/** A typed-round count from a stored blob: an integer 0–1000, else 0 (pre-format rows, junk). */
const roundCount = (v: unknown): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000 ? v : 0

/** A list with at least one member, else null — an empty (or all-junk) tagList falls back to the defaults. */
const nonEmpty = (list: string[]): string[] | null => (list.length > 0 ? list : null)

/** Field defaults for historical snapshots. Validate before applying them. */
export function normalize(parsed: Partial<AppData>): AppData {
  const base = emptyData()
  return {
    // Pre-sync data lacks updatedAt: default it to createdAt.
    sessions: (Array.isArray(parsed.sessions) ? parsed.sessions : base.sessions).map((s) => ({
      ...s,
      updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : s.createdAt,
      rolls: typeof s.rolls === 'number' && Number.isInteger(s.rolls) && s.rolls >= 0 && s.rolls <= 1000 ? s.rolls : 0,
      specific:
        typeof s.specific === 'number' && Number.isInteger(s.specific) && s.specific >= 0 && s.specific <= 1000
          ? s.specific
          : 0,
      specClosed: roundCount(s.specClosed),
      specMount: roundCount(s.specMount),
      specOpen: roundCount(s.specOpen),
      specSide: roundCount(s.specSide),
      specBack: roundCount(s.specBack),
      specTurtle: roundCount(s.specTurtle),
      durationMin:
        typeof s.durationMin === 'number' && Number.isInteger(s.durationMin) && s.durationMin >= 1 && s.durationMin <= 600
          ? s.durationMin
          : null,
      intensity:
        s.intensity === 1 || s.intensity === 2 || s.intensity === 3 || s.intensity === 4 || s.intensity === 5
          ? s.intensity
          : null,
      tags: canonicalTags(Array.isArray(s.tags) ? s.tags : []),
      time: typeof s.time === 'string' ? s.time : null,
    })),
    // Blobs from before the competitions feature simply gain the empty array;
    // pre-placement/tags comps gain the defaults.
    competitions: (Array.isArray(parsed.competitions) ? parsed.competitions : base.competitions).map((c) => ({
      ...c,
      placement: c.placement === 'bronze' || c.placement === 'silver' || c.placement === 'gold' ? c.placement : 'none',
      tags: canonicalTags(Array.isArray(c.tags) ? c.tags : []),
    })),
    // Blobs from before belts gain the empty array; malformed events are dropped.
    promotions: (Array.isArray(parsed.promotions) ? parsed.promotions : base.promotions).filter(
      (p) =>
        typeof p?.id === 'string' &&
        typeof p.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
        typeof p.createdAt === 'number' &&
        typeof p.updatedAt === 'number' &&
        isValidRank(p),
    ),
    // Spellings fold to their canonical names and duplicates collapse (first
    // position kept) — a read-side normalization, not a stamped edit, so
    // stateUpdatedAt is untouched; the list stays append-only in input order.
    tagList: nonEmpty(Array.isArray(parsed.tagList) ? canonicalTags(parsed.tagList) : []) ?? base.tagList,
    focus: {
      title: typeof parsed.focus?.title === 'string' ? parsed.focus.title : base.focus.title,
      tag: typeof parsed.focus?.tag === 'string' ? canonicalTag(parsed.focus.tag) : base.focus.tag,
    },
    settings: {
      ...base.settings,
      ...parsed.settings,
      // Same clamp as the pull sanitizer — a poisoned goal must not persist.
      weeklyGoal:
        typeof parsed.settings?.weeklyGoal === 'number' &&
        Number.isFinite(parsed.settings.weeklyGoal) &&
        parsed.settings.weeklyGoal >= 1
          ? Math.round(parsed.settings.weeklyGoal)
          : base.settings.weeklyGoal,
    },
    stateUpdatedAt: typeof parsed.stateUpdatedAt === 'number' ? parsed.stateUpdatedAt : 0,
    ...(parsed.clocks && { clocks: readClocks(parsed.clocks, parsed.stateUpdatedAt ?? 0) }),
    ...(Array.isArray(parsed.pending) && { pending: parsed.pending.filter(k => typeof k === 'string') }),
  }
}

export function decode(raw: string): AppData {
  const value = JSON.parse(raw)
  validateHistory(value)
  return normalize(value)
}

export interface Snapshot { raw: string | null; data: AppData }

export function readHistory() {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null && localStorage.getItem(PREVIOUS) !== null) return { raw, data: null }
    return { raw, data: raw === null ? emptyData() : decode(raw) }
  } catch {
    return { raw, data: null }
  }
}

// Write the exact previous bytes first. Failed writes leave the primary intact.
export function persist(data: AppData, expected: string | null, recovery = false) {
  const raw = JSON.stringify(data)
  decode(raw)
  if (localStorage.getItem(STORAGE_KEY) !== expected) throw new Error('History changed in another window.')
  // Acknowledgements alone must not displace the user's last recovery copy.
  if (expected !== null && expected !== raw && (recovery ||
    JSON.stringify({ ...JSON.parse(expected), pending: undefined }) !== JSON.stringify({ ...data, pending: undefined }))) {
    const key = recovery ? ORIGINAL : PREVIOUS
    if (recovery && localStorage.getItem(key) !== null && localStorage.getItem(key) !== expected) {
      throw new Error('An earlier damaged copy is still archived.')
    }
    localStorage.setItem(key, expected)
  }
  localStorage.setItem(STORAGE_KEY, raw)
  return raw
}

export function useAppData(initial: Snapshot) {
  const [data, setData] = useState(initial.data)
  const last = useRef(initial)
  const [failed, setFailed] = useState(false)
  const update = useCallback((fn: (d: AppData) => AppData) => setData(fn), [])
  const retry = useCallback(() => {
    if (data === last.current.data) return
    try {
      last.current = { raw: persist(data, last.current.raw), data }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [data])
  useLayoutEffect(retry, [retry])
  return { data, update, failed, retry }
}

export function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
