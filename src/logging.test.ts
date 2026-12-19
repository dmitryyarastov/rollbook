import { afterEach, expect, it, vi } from 'vitest'
import { activeHistory, blankComp, blankSession, competitionForm, currentEntry, makeCompetition,
  makeSession, possibleDuplicate, put, repeat, sessionForm, target, toggleDeleted, undoEntry } from './logging'
import { enqueue, plan } from './outbox'
import { decode, emptyData } from './store'
import { fromCompRow, fromRow, mergeAppData, toCompRow, toRow } from './sync'
import { readDraft } from './useLogbook'
import { restore } from './components/Backups'
import type { HistoryEntry } from './stats'

const now = new Date(2026, 0, 1, 9, 5)
const s = makeSession({ ...blankSession, rolls: 3, when: '20:30', notes: 'Test' }, now, 'one')
const c = makeCompetition({ ...blankComp, name: 'Open', date: '2025-08-15',
  matches: [{ outcome: 'win', submission: 'Armbar', myPoints: 3, theirPoints: 2 }] }, now, 'two')
const d = { ...emptyData(), sessions: [s], competitions: [c] }
const e: HistoryEntry = { kind: 'session', item: s }
const remote = { sessions: [s], competitions: [c], promotions: [], state: null }

it('keeps morning-after time resolution and honors explicitly selected dates in local time', () => {
  expect(s.date).toBe('2025-12-31')
  const past = makeSession({ ...blankSession, date: '2024-02-29', when: '20:30' }, now, 'past')
  expect([past.date, past.time]).toEqual(['2024-02-29', '20:30'])
  expect(makeSession({ ...blankSession, date: '2024-02-29' }, now, 'past').time).toBeNull()
  expect(c.date).toBe('2025-08-15')
})

it('edits legacy sessions without fabricating intensity or losing unclassified rounds and submissions', () => {
  const old = { ...s, title: 'Camp', specific: 5, specClosed: 2, subsFor: 2, subsAgainst: 1,
    time: null, durationMin: null, intensity: null }
  const updated = makeSession({ ...sessionForm(old), notes: 'review' }, now, 'unused', old)
  expect(updated).toEqual({ ...old, notes: 'review', updatedAt: old.updatedAt + 1 })
  expect(fromRow(toRow(updated))).toEqual(updated)
})

it('repeats training with a fresh identity, date, time and empty notes', () => {
  const copy = makeSession(repeat(sessionForm(s)), now, 'copy')
  expect(copy).toMatchObject({ id: 'copy', date: '2026-01-01', time: '09:05', notes: '', rolls: 3 })
  expect(possibleDuplicate(d, { kind: 'session', item: copy })).toBe(false)
  expect(possibleDuplicate(d, { kind: 'session', item: { ...s, id: 'copy' } })).toBe(true)
  expect(possibleDuplicate(d, e)).toBe(false)
})

it('corrects a competition and undoes without copying, losing matches or rolling its version back', () => {
  const before: HistoryEntry = { kind: 'comp', item: c }
  const item = makeCompetition({ ...competitionForm(c), placement: 'gold' }, now, 'unused', c)
  const after: HistoryEntry = { kind: 'comp', item }
  const changed = put(d, after, target(before))
  expect(changed.competitions).toEqual([item])
  expect(item.matches).toEqual(c.matches)
  expect(currentEntry(changed, target(before))).toBeUndefined()
  expect(put(changed, before, target(before))).toBe(changed)
  const undone = undoEntry(after, before, 0)
  expect(undone.item).toEqual({ ...c, updatedAt: item.updatedAt + 1 })
})

it('keeps deleted sessions and competitions in snapshots and excludes them from every active screen', () => {
  const comp: HistoryEntry = { kind: 'comp', item: c }
  const gone = put(put(d, toggleDeleted(e, 10), target(e)), toggleDeleted(comp, 10), target(comp))
  const reloaded = decode(JSON.stringify(gone))
  expect(activeHistory(reloaded).sessions).toEqual([])
  expect(activeHistory(reloaded).competitions).toEqual([])
  expect(restore(reloaded, d).sessions[0].deleted).toBe(true)
  expect(fromCompRow(toCompRow(reloaded.competitions[0]))).toEqual(reloaded.competitions[0])
  expect(fromRow(toRow(reloaded.sessions[0]))).toEqual(reloaded.sessions[0])
  expect(plan(reloaded, remote).writes.map(w => w.body)).toEqual([
    { deleted: true, visibility_at: 10 }, { deleted: true, visibility_at: 10 },
  ])
})

it('retains concurrent edits across delete, stale pulls, and restore', () => {
  const removed = toggleDeleted(e, 10)
  const gone = enqueue(d, put(d, removed, target(e)))
  expect(gone.pending).toEqual(['visibility:sessions:one'])
  const edited = { ...s, notes: 'later', updatedAt: s.updatedAt + 1 }
  const merged = mergeAppData(gone, { ...remote, sessions: [edited] })
  expect(merged.sessions[0]).toMatchObject({ notes: 'later', deleted: true, visibilityAt: 10 })
  const stale = { ...d, sessions: [edited] }
  const other = { ...remote, sessions: gone.sessions }
  const converged = mergeAppData(stale, other)
  expect(converged.sessions).toEqual(merged.sessions)
  const [write] = plan(converged, other).writes
  expect(write.body).not.toHaveProperty('deleted')
  expect(write.body).not.toHaveProperty('visibility_at')
  const restored = toggleDeleted({ kind: 'session', item: merged.sessions[0] }, 5)
  const result = mergeAppData(put(merged, restored, target({ kind: 'session', item: merged.sessions[0] })), other)
  expect(activeHistory(result).sessions[0]).toMatchObject({ notes: 'later', deleted: false, visibilityAt: 11 })
  expect(plan(result, other).writes[0].path).toContain('visibility_at=lt.11')
})

it('undo of a new log sends a reversible visibility change, never a physical delete', () => {
  const undone = undoEntry(e, undefined, 20)
  const data = put(d, undone, target(e))
  expect(data.sessions[0].deleted).toBe(true)
  expect(plan(data, remote).writes[0].method).toBe('PATCH')
  expect(undoEntry(undone, e, 21).item.deleted).toBe(false)
})

afterEach(() => vi.unstubAllGlobals())
it('recovers independent drafts and templates, rejecting malformed drafts', () => {
  const value = { mode: 'comp', form: sessionForm(s), compForm: competitionForm(c),
    templates: [{ name: 'Practice', form: repeat(sessionForm(s)) }] }
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(value) })
  expect(readDraft()).toEqual(value)
  vi.stubGlobal('localStorage', { getItem: () => '{"mode":"training","templates":[]}' })
  expect(readDraft).toThrow()
})
