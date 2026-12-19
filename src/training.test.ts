import { expect, it } from 'vitest'
import { blankComp, blankSession, makeCompetition, makeSession } from './logging'
import { sessionMinutes } from './stats'
import { calendarMonth, comparison, monthStart, sessionLoad, sparring, timeLabel, trainingSummary, trainingWeeks } from './training'
import type { Session } from './types'

const today = '2026-01-07' // Wednesday
const clock = new Date(2026, 0, 7, 10)
function row(date: string, overrides: Partial<Session> = {}): Session {
  return { ...makeSession({ ...blankSession, date, rolls: 4 }, clock, date), ...overrides }
}

it('sums duration × RPE per class and separates Gi and No-Gi', () => {
  const t = trainingSummary([
    row('2025-12-01', { durationMin: 90, intensity: 4 }),
    row('2025-12-03', { durationMin: 60, intensity: 3, gi: false }),
    row('2025-12-05', { durationMin: 90, intensity: 5 }),
  ], '2025-12-01', today)
  expect(t).toMatchObject({ sessions: 3, minutes: 240, load: 990, avgMinutes: 80, avgRpe: 4, rounds: 12 })
  expect(t.gi).toMatchObject({ sessions: 2, minutes: 180, load: 810, rounds: 8 })
  expect(t.noGi).toMatchObject({ sessions: 1, minutes: 60, load: 180, rounds: 4 })
})

it('keeps the original mat hours but uses 2+2 for typed rounds and logged length for the rest', () => {
  const s = row(today, { roundMin: 6, specific: 5, specClosed: 2, specBack: 1 })
  expect(sparring(s)).toEqual({ free: 24, positional: 24, untyped: 2 })
  expect(trainingSummary([s], today, today).share).toBe(80)
  expect(sessionMinutes(s)).toBe(54)
})

it('counts technique-only training and never invents missing load', () => {
  const technique = row(today, { rolls: 0, durationMin: 90 })
  const legacy = row(today, { durationMin: null, intensity: null })
  expect(sessionLoad(legacy)).toBeNull()
  const t = trainingSummary([technique, legacy], today, today)
  expect(t).toMatchObject({ free: 20, sessions: 2, share: 0, minutes: 90, load: 270,
    timed: 1, measured: 1, rated: 1, avgRpe: 3, avgMinutes: 90 })
  expect(trainingSummary([legacy], today, today)).toMatchObject({ minutes: null, load: null, share: null, avgRpe: null })
  expect(trainingSummary([], today, today)).toMatchObject({ load: 0, minutes: 0, share: null })
})

it('uses separate denominators for duration and RPE, hiding impossible percentages', () => {
  const t = trainingSummary([row(today, { intensity: null, durationMin: 15 }),
    row(today, { durationMin: null, intensity: 4 })], today, today)
  expect(t).toMatchObject({ share: null, inconsistent: 1, minutes: 15, avgRpe: 4, load: null })
})

it('compares Monday through Wednesday with matching days and includes the previous full four weeks in the mean', () => {
  const weeks = trainingWeeks([
    row('2025-12-08'), row('2025-12-15'), row('2025-12-29'), row('2026-01-04'),
    row(today, { durationMin: 90 }), row('2026-01-08'), row(today, { deleted: true }),
  ], today)
  expect(weeks).toHaveLength(12)
  expect(weeks[11]).toMatchObject({ from: '2026-01-05', through: today, summary: { load: 270 } })
  expect(comparison(weeks[11], 'load')).toEqual({ average: 180, prior: 180, percent: 50 })
  expect(comparison(weeks[10], 'load')).toEqual({ average: 90, prior: 0, percent: null })
  expect(comparison(weeks[11], 'rounds').percent).toBe(0)
})

it('does not compare incomplete loads or divide by zero', () => {
  const weeks = trainingWeeks([row('2026-01-01', { intensity: null }), row(today)], today)
  expect(comparison(weeks[11], 'load')).toEqual({ average: null, prior: 0, percent: null })
  expect(comparison(weeks[11], 'minutes').average).toBe(15)
  const missing = trainingWeeks([row('2026-01-05', { durationMin: null }), row('2025-12-29')], today)
  expect(comparison(missing[11], 'load').percent).toBeNull()
  expect(comparison(missing[11], 'rounds').percent).toBe(0)
})

it('counts multiple entries once per training day and never includes competitions in training totals', () => {
  const event = makeCompetition({ ...blankComp, date: today, name: 'Open' }, clock, 'event')
  const view = calendarMonth([row(today), row(today, { id: 'second', gi: false, intensity: 5 }),
    row('2026-01-08'), row('2026-01-03', { deleted: true }), row('2025-12-31')],
    [event, { ...event, id: 'hidden', deleted: true }, { ...event, date: '2026-01-01', id: 'earlier' }], today, today)
  expect(view).toMatchObject({ events: 2, activeDays: 1, leading: 3, summary: { sessions: 2, load: 480 } })
  expect(view.days[6]).toMatchObject({ gi: true, noGi: true, competition: true, avgRpe: 4 })
  expect(view.days[6].entries).toHaveLength(3)
  expect(view.days[0]).toMatchObject({ competition: true, sessions: 0, minutes: 0, load: 0 })
  expect(view.days[7].entries).toHaveLength(0)
})

it('handles leap years, DST month lengths and year transitions without changing source data', () => {
  const sessions = [row('2024-02-29')]
  const before = JSON.stringify(sessions)
  expect(monthStart('2024-01-31', 1)).toBe('2024-02-01')
  expect(monthStart('2026-01-01', -1)).toBe('2025-12-01')
  expect(calendarMonth(sessions, [], '2024-02-01', today).days).toHaveLength(29)
  expect(calendarMonth(sessions, [], '2024-03-31', today).days).toHaveLength(31)
  expect(calendarMonth(sessions, [], '2024-11-01', today).days).toHaveLength(30)
  expect(JSON.stringify(sessions)).toBe(before)
})

it('formats hours and minutes without decimal time ambiguity', () => {
  expect([null, 0, 45, 59.6, 90, 120].map(timeLabel)).toEqual(['—', '0m', '45m', '1h', '1h 30m', '2h'])
})
