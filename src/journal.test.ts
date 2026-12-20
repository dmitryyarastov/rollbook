import { expect, test } from 'vitest'
import { restore } from './components/Backups'
import { searchJournal } from './journal'
import { plan } from './outbox'
import { mergeAppData } from './reconcile'
import { decode, emptyData } from './store'
import type { JournalEntry } from './types'

const note: JournalEntry = {
  id: 'n', kind: 'feedback', date: '2026-06-24', coach: 'José', tag: 'Half guard',
  applied: false, body: 'Find the underhook', next: 'Drill slowly',
}
const review: JournalEntry = {
  id: 'r', kind: 'reflection', date: '2026-06-22', body: 'Sweeps', challenge: 'Timing', next: 'Frames',
}
const base = emptyData()
const data = { ...base, journal: [review, note] }

test('legacy history stays journal-free and JSON preserves the journal', () => {
  expect(decode(JSON.stringify(base))).not.toHaveProperty('journal')
  expect(decode(JSON.stringify(data)).journal).toEqual(data.journal)
})

test('invalid dates, duplicate ids and conflicting reflections fail backup validation', () => {
  for (const journal of [null, {}, [note, note], [review, { ...review, id: 'other' }],
    [{ ...review, date: note.date }], [{ ...note, date: '2026-02-30' }], [{ ...note, coach: 1 }]]) {
    expect(() => decode(JSON.stringify({ ...base, journal }))).toThrow()
  }
})

test('restore keeps local edits, adds missing entries once and preserves older backups', () => {
  const local = { ...base, journal: [{ ...review, id: 'local', body: 'Keep' }] }
  const merged = restore(local, data)
  expect(merged.journal).toEqual([...local.journal, note])
  expect(restore(merged, data)).toEqual(merged)
  expect(restore(merged, base)).toEqual(merged)
  expect(restore(base, data).journal).toEqual(data.journal)
})

test('search combines words across fields, ignoring case, order and accents', () => {
  expect(searchJournal(data.journal, 'Guard JOSE drill under')).toEqual([note])
  expect(searchJournal(data.journal, 'timing frames')).toEqual([review])
  expect(searchJournal(data.journal, 'Jose timing')).toEqual([])
  expect(searchJournal(data.journal, '')).toEqual([note, review])
  expect(data.journal[0]).toBe(review)
})

test('journal changes produce no sync writes and survive pulls', () => {
  const remote = { ...base, state: null }
  expect(plan(data, remote)).toEqual(plan(base, remote))
  expect(mergeAppData(data, remote).journal).toEqual(data.journal)
})
