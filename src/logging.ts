import { canonicalTags } from './curriculum'
import { autoTitle, parseIso, resolveWhen, toHhmm, toIso } from './dates'
import { specBreakdownSum } from './specific'
import type { HistoryEntry } from './stats'
import type { AppData, Competition, CompForm, LogForm, Session, Visibility } from './types'

export const blankSession: LogForm = {
  date: '', notes: '', techniqueOnly: false, untyped: 0, rolls: 0,
  specClosed: 0, specMount: 0, specOpen: 0, specSide: 0, specBack: 0, specTurtle: 0,
  roundMin: 5, durationMin: 60, intensity: 3, gi: true, tags: [], when: null,
}
export const blankComp: CompForm = {
  date: '', name: '', gi: true, cardio: 0, placement: 'none',
  workedWell: '', didntWork: '', matches: [], tags: [],
}

export function activeHistory(d: AppData): AppData {
  return { ...d, sessions: d.sessions.filter(r => !r.deleted), competitions: d.competitions.filter(r => !r.deleted) }
}

export function sessionForm(s: Session): LogForm {
  return {
    date: s.date, when: s.time, notes: s.notes ?? '', gi: s.gi, tags: s.tags,
    durationMin: s.durationMin, intensity: s.intensity, roundMin: s.roundMin, rolls: s.rolls,
    specClosed: s.specClosed, specMount: s.specMount, specOpen: s.specOpen,
    specSide: s.specSide, specBack: s.specBack, specTurtle: s.specTurtle,
    untyped: Math.max(0, s.specific - specBreakdownSum(s)),
    techniqueOnly: !s.rolls && !s.specific,
  }
}

export function competitionForm(c: Competition): CompForm {
  return {
    date: c.date, name: c.title, gi: c.gi, tags: c.tags, matches: c.matches,
    workedWell: c.workedWell, didntWork: c.didntWork, placement: c.placement, cardio: c.cardio,
  }
}

// A repeat prefills the class structure, never the previous journal entry or date.
export function repeat(f: LogForm): LogForm {
  return { ...f, date: '', when: null, notes: '', durationMin: f.durationMin ?? 60, intensity: f.intensity ?? 3 }
}

export const rounds = (f: LogForm) => f.rolls + specBreakdownSum(f) + f.untyped

export function sessionStart(now: Date, f: Pick<LogForm, 'when' | 'date'>) {
  if (!f.date) return resolveWhen(now, f.when)
  const start = parseIso(f.date)
  const [hour, minute] = (f.when ?? '12:00').split(':').map(Number)
  start.setHours(hour, minute, 0, 0)
  return start
}

export function makeSession(f: LogForm, now: Date, id: string, old?: Session): Session {
  const start = sessionStart(now, f)
  const date = toIso(start)
  const time = f.date ? f.when : toHhmm(start)
  const generated = ['Training', 'Open mat', 'Morning class', 'Afternoon class', 'Evening class']
  const keepTitle = old && ((date === old.date && time === old.time) || !generated.includes(old.title))
  return {
    ...old, id: old?.id ?? id, date, time,
    createdAt: old?.createdAt ?? now.getTime(),
    updatedAt: Math.max(now.getTime(), (old?.updatedAt ?? 0) + 1),
    title: keepTitle ? old.title : time ? autoTitle(start) : 'Training',
    gi: f.gi, rolls: f.rolls, roundMin: f.roundMin, durationMin: f.durationMin, intensity: f.intensity,
    specific: specBreakdownSum(f) + f.untyped,
    specClosed: f.specClosed, specMount: f.specMount, specOpen: f.specOpen,
    specSide: f.specSide, specBack: f.specBack, specTurtle: f.specTurtle,
    subsFor: old?.subsFor ?? 0, subsAgainst: old?.subsAgainst ?? 0,
    tags: canonicalTags(f.tags), notes: f.notes.trim(),
  }
}

export function makeCompetition(f: CompForm, now: Date, id: string, old?: Competition): Competition {
  return {
    ...old, id: old?.id ?? id, date: f.date || toIso(now),
    createdAt: old?.createdAt ?? now.getTime(),
    updatedAt: Math.max(now.getTime(), (old?.updatedAt ?? 0) + 1),
    title: f.name.trim() || 'Competition', gi: f.gi, cardio: f.cardio,
    placement: f.placement, workedWell: f.workedWell.trim(), didntWork: f.didntWork.trim(),
    matches: f.matches.map(m => ({ ...m, submission: m.submission.trim() })),
    tags: canonicalTags(f.tags),
  }
}

export function possibleDuplicate(d: AppData, entry: HistoryEntry) {
  const other = (r: Session | Competition) => !r.deleted && r.id !== entry.item.id &&
    r.date === entry.item.date && r.gi === entry.item.gi
  if (entry.kind === 'comp') return d.competitions.some(r => other(r) &&
    r.title.toLowerCase() === entry.item.title.toLowerCase())
  const s = entry.item
  return d.sessions.some(r => other(r) && (r.time === s.time ||
    (r.rolls === s.rolls && r.specific === s.specific && r.roundMin === s.roundMin && r.durationMin === s.durationMin)))
}

export type Target = Pick<Session, 'id' | 'updatedAt' | 'visibilityAt'> & { kind: HistoryEntry['kind'] }
export function target(e: HistoryEntry): Target {
  const { id, updatedAt, visibilityAt } = e.item
  return { kind: e.kind, id, updatedAt, visibilityAt }
}

export function currentEntry(d: AppData, t: Target): HistoryEntry | undefined {
  const match = (r: Session | Competition) => r.id === t.id && r.updatedAt === t.updatedAt && r.visibilityAt === t.visibilityAt
  if (t.kind === 'session') {
    const item = d.sessions.find(match)
    if (item) return { kind: 'session', item }
  } else {
    const item = d.competitions.find(match)
    if (item) return { kind: 'comp', item }
  }
}

export function put(d: AppData, entry: HistoryEntry, previous?: Target): AppData {
  if (previous && !currentEntry(d, previous)) return d
  function upsert<T extends { id: string }>(rows: T[], item: T) {
    if (!previous) return rows.some(r => r.id === item.id) ? rows : [...rows, item]
    return rows.map(r => r.id === item.id ? item : r)
  }
  return entry.kind === 'session'
    ? { ...d, sessions: upsert(d.sessions, entry.item) }
    : { ...d, competitions: upsert(d.competitions, entry.item) }
}

export function toggleDeleted(e: HistoryEntry, now: number): HistoryEntry {
  const patch: Visibility = { deleted: !e.item.deleted, visibilityAt: Math.max(now, (e.item.visibilityAt ?? 0) + 1) }
  return e.kind === 'session' ? { kind: 'session', item: { ...e.item, ...patch } }
    : { kind: 'comp', item: { ...e.item, ...patch } }
}

export function undoEntry(after: HistoryEntry, before: HistoryEntry | undefined, now: number): HistoryEntry {
  if (!before || !!after.item.deleted !== !!before.item.deleted) return toggleDeleted(after, now)
  const updatedAt = Math.max(now, after.item.updatedAt + 1)
  return before.kind === 'session' ? { kind: 'session', item: { ...before.item, updatedAt } }
    : { kind: 'comp', item: { ...before.item, updatedAt } }
}
