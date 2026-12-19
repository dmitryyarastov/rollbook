import { canonicalTags, TAG_DEFS } from './curriculum'
import { results } from './development'
import { SPEC_FORMATS } from './specific'
import { historyFeed, sessionRounds, type HistoryEntry } from './stats'
import { trainingSummary } from './training'
import type { Competition, CompOutcome, GiFilter, Placement, Session } from './types'

export interface HistoryFilters {
  text: string
  gi: GiFilter
  deleted: boolean
  kind: '' | HistoryEntry['kind']
  from: string
  through: string
  tag: string
  activity: '' | 'free' | 'specific' | 'drilling'
  intensity: string
  outcome: '' | CompOutcome
  placement: '' | Placement
}

export const clearFilters: HistoryFilters = {
  text: '', gi: 'All', deleted: false, kind: '', from: '', through: '', tag: '',
  activity: '', intensity: '', outcome: '', placement: '',
}

const aliases = new Map(TAG_DEFS.map(t => [t.name, t.aliases ?? []]))
const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Build once per history change. The search index never leaves memory. */
export function indexHistory(sessions: Session[], competitions: Competition[]) {
  return historyFeed(sessions, competitions).map(entry => {
    const item = entry.item
    const tags = canonicalTags(item.tags)
    const details = entry.kind === 'session'
      ? [entry.item.notes, entry.item.time, ...SPEC_FORMATS.filter(f => entry.item[f.key]).map(f => f.label)]
      : [entry.item.workedWell, entry.item.didntWork, entry.item.placement,
        ...entry.item.matches.flatMap(m => [m.outcome, m.submission])]
    const text = normalize([item.title, item.date, ...tags.flatMap(t => [t, ...(aliases.get(t) ?? [])]), ...details].join(' '))
    return { entry, tags, text }
  })
}

export function searchHistory(index: ReturnType<typeof indexHistory>, f: HistoryFilters) {
  const words = normalize(f.text).split(/\s+/).filter(Boolean)
  const invalid = !!(f.from && f.through && f.from > f.through)
  const rows: HistoryEntry[] = []
  const training: Session[] = []
  const events: Competition[] = []
  if (!invalid) for (const { entry, tags, text } of index) {
    const item = entry.item
    if (!!item.deleted !== f.deleted || (f.kind && f.kind !== entry.kind) ||
      (f.gi !== 'All' && item.gi !== (f.gi === 'Gi')) ||
      (f.from && item.date < f.from) || (f.through && item.date > f.through) ||
      (f.tag && !tags.some(tag => tag.toLowerCase() === f.tag.toLowerCase())) ||
      !words.every(w => text.includes(w))) continue

    if (entry.kind === 'session') {
      const s = entry.item
      if ((f.activity === 'free' && !s.rolls) || (f.activity === 'specific' && !s.specific) ||
        (f.activity === 'drilling' && sessionRounds(s) !== 0) ||
        (f.intensity && String(s.intensity) !== f.intensity)) continue
      if (!f.deleted) training.push(s)
    } else {
      const c = entry.item
      if ((f.placement && c.placement !== f.placement) ||
        (f.outcome && !c.matches.some(m => m.outcome === f.outcome))) continue
      if (!f.deleted) events.push(c)
    }
    rows.push(entry)
  }
  return {
    rows, invalid, training: trainingSummary(training, '0000-01-01', '9999-12-31'),
    events: events.length, record: results(events),
  }
}
