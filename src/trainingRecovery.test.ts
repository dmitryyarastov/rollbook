import { expect, test } from 'vitest'
import { restore } from './components/Backups'
import { blankSession, makeSession } from './logging'
import { plan } from './outbox'
import { mergeAppData } from './reconcile'
import { recoveryReport } from './recovery'
import { decode, emptyData } from './store'

const today = '2026-01-07'
const entry = { date: today, sleep: 3, energy: 5, soreness: 2, note: 'Private note' }
const base = emptyData()
const data = { ...base, recovery: [entry] }
const row = (date: string) => makeSession({ ...blankSession, date, rolls: 2,
  durationMin: 60, intensity: 4 }, new Date(2026, 0, 7), date)

test('completed weeks exclude this week, future dates and deleted rows', () => {
  const sessions = ['2025-12-29', '2026-01-04', '2026-01-05', today, '2026-01-08'].map(row)
  const r = recoveryReport([...sessions, { ...row(today), deleted: true }], [], today, 2)
  expect(r.weeks).toHaveLength(8)
  expect(r.weeks[7]).toEqual({ from: '2025-12-29', count: 2, met: true })
  expect(r.met).toBe(1)
  expect(r.thisWeek).toBe(2)
})

test('adjacent seven-day windows count distinct days and compare full loads', () => {
  const r = recoveryReport([row('2025-12-24'), row('2025-12-25'), row('2025-12-31'),
    row('2026-01-01'), row(today), row(today)], [], today, 2)
  expect(r.previous).toMatchObject({ sessions: 2, load: 480 })
  expect(r.recent).toMatchObject({ sessions: 3, days: 2, rounds: 6, load: 720 })
  expect(r.change).toBe(240)
  expect(r.recent.sleep).toBeNull()
})

test('partial coverage suppresses change, missing check-ins are not zeroes', () => {
  const r = recoveryReport([row(today), { ...row(today), intensity: null }],
    [entry, { ...entry, date: '2026-01-01', energy: 2 }, { ...entry, date: '2026-01-08' }], today, 2)
  expect(r.recent).toMatchObject({ checks: 2, energy: 3.5, measured: 1, load: null })
  expect(r.previous.load).toBe(0)
  expect(r.change).toBeNull()
})

test('corrupt check-ins and duplicate dates fail backup validation', () => {
  for (const recovery of [null, [entry, entry], [{ ...entry, date: '2026-02-30' }],
    [{ ...entry, sleep: 0 }], [{ ...entry, soreness: 6 }], [{ ...entry, energy: 2.5 }], [{ ...entry, note: 1 }]]) {
    expect(() => decode(JSON.stringify({ ...base, recovery }))).toThrow()
  }
})

test('restore adds missing days once, keeping local edits and legacy history', () => {
  const other = { ...entry, date: '2026-01-03' }
  expect(decode(JSON.stringify(base))).not.toHaveProperty('recovery')
  const backup = decode(JSON.stringify({ ...base, recovery: [{ ...entry, sleep: 1 }, other] }))
  const merged = restore(data, backup)
  expect(merged.recovery).toEqual([entry, other])
  expect(restore(merged, backup)).toEqual(merged)
  expect(restore(merged, base)).toEqual(merged)
})

test('recovery data stays out of sync even when preferences change', () => {
  const remote = { ...base, state: null }
  expect(plan(data, remote)).toEqual(plan(base, remote))
  expect(mergeAppData(data, remote).recovery).toEqual([entry])
  expect(plan({ ...data, stateUpdatedAt: 123 }, remote)).toEqual(plan({ ...base, stateUpdatedAt: 123 }, remote))
})
