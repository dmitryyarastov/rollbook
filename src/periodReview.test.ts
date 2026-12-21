import { expect, test } from 'vitest'
import { blankComp, blankSession, makeCompetition, makeSession } from './logging'
import { periodReview, reviewWindow } from './periodReview'
import { emptyData } from './store'
import type { Session } from './types'

const now = new Date(2026, 5, 24, 12)
const today = '2026-06-24'
const session = makeSession({ ...blankSession, rolls: 3 }, now, 's')
const log = (date: string, changes: Partial<Session> = {}): Session => ({
  ...session, id: date, date, gi: true, durationMin: 60, intensity: 3, ...changes,
})

test('partial and completed months use local calendar boundaries and clamp shorter comparisons', () => {
  expect(reviewWindow('month', '2026-03-30', '2026-03-30')).toMatchObject({
    start: '2026-03-01', through: '2026-03-30', previous: '2026-02-01', priorThrough: '2026-02-28',
  })
  expect(reviewWindow('month', '2024-02-29', today)).toEqual({
    start: '2024-02-01', through: '2024-02-29', previous: '2024-01-01', priorThrough: '2024-01-31', next: '2024-03-01',
  })
  expect(reviewWindow('month', '2026-01-17', '2026-01-17').priorThrough).toBe('2025-12-17')
})

test('year to date compares matching calendar dates across leap years', () => {
  expect(reviewWindow('year', '2024-02-29', '2024-02-29').priorThrough).toBe('2023-02-28')
  expect(reviewWindow('year', today, today).priorThrough).toBe('2025-06-24')
  expect(reviewWindow('year', '2024-06-10', today)).toEqual({
    start: '2024-01-01', through: '2024-12-31', previous: '2023-01-01', priorThrough: '2023-12-31', next: '2025-01-01',
  })
})

test('weekly bars clip at month boundaries, keep empty weeks and exclude future or deleted rows', () => {
  const data = emptyData()
  data.sessions = [log('2026-02-28'), log('2026-03-01', { specific: 2 }), log('2026-03-02'),
    log('2026-03-31', { durationMin: null, gi: false }), log('2026-04-01'), log('2026-03-08', { deleted: true })]
  const original = JSON.stringify(data)
  const review = periodReview(data, 'month', '2026-03-10', today)
  expect(review.trend.map(t => t.sessions)).toEqual([1, 1, 0, 0, 0, 1])
  expect(review.trend[0]).toMatchObject({ from: '2026-03-01', through: '2026-03-01', rounds: 5 })
  expect(review.trend[5].through).toBe('2026-03-31')
  expect(review.current).toMatchObject({ sessions: 3, days: 3, rounds: 11, gi: 2, noGi: 1, minutes: null, load: null })
  expect(review.prior.sessions).toBe(1)
  expect(JSON.stringify(data)).toBe(original)
})

test('monthly bars sum to the selected year and exclude later dates on both sides', () => {
  const data = emptyData()
  data.sessions = [log('2025-06-24'), log('2025-06-25'), log('2026-02-01'), log(today), log('2026-06-25')]
  const review = periodReview(data, 'year', today, today)
  expect(review.trend.map(t => t.sessions)).toEqual([0, 1, 0, 0, 0, 1])
  expect(review.trend[5].through).toBe(today)
  expect(review.current).toMatchObject({ sessions: 2, minutes: 120, load: 360 })
  expect(review.prior.sessions).toBe(1)
  expect(review.trend.reduce((n, t) => n + t.rounds, 0)).toBe(review.current.rounds)
})

test('records use earlier history, retain the first tie and carry consecutive days across months', () => {
  const data = emptyData()
  data.sessions = [log('2026-06-02', { rolls: 8 }), log('2026-06-01', { rolls: 5, specific: 3 }),
    log('2026-06-01', { id: 'second', durationMin: 45 }), log('2026-05-31'), log('2026-05-30'),
    log('2026-05-15', { rolls: 100, deleted: true }), log('2026-07-01', { rolls: 100 })]
  const { records } = periodReview(data, 'month', today, '2026-07-10')
  expect(records[0]).toMatchObject({ status: 'New record', mark: { value: 8, date: '2026-06-01' }, earlier: { value: 3 } })
  expect(records[1]).toMatchObject({ status: 'Tied record', mark: { value: 60 } })
  expect(records[2]).toMatchObject({ status: 'New record', mark: { date: '2026-06-02', value: 4 } })
})

test('missing durations and zero rounds do not become personal records', () => {
  const data = emptyData()
  data.sessions = [log(today, { rolls: 0, durationMin: null })]
  expect(periodReview(data, 'month', today, today).records.map(r => r.status))
    .toEqual(['No result', 'No result', 'No earlier best'])
  data.sessions.push(log('2026-06-23', { rolls: 5 }), log('2026-05-05', { rolls: 9 }))
  expect(periodReview(data, 'month', today, today).records[0].status).toBe('Period best')
})

test('only milestone crossings in the selected period appear, including the annual target', () => {
  const data = emptyData()
  data.sessions = Array.from({ length: 24 }, (_, i) => log('2026-05-31', { id: String(i), rolls: 10 }))
  data.sessions.push(log('2026-06-01', { rolls: 8, specific: 2 }), log('2026-06-02'))
  const review = periodReview(data, 'month', today, today)
  expect(review.milestones.map(m => m.title)).toEqual(['25 lifetime sessions', '250 rounds this year'])
  expect(periodReview(data, 'year', today, today).milestones.some(m => m.title === 'First logged session')).toBe(true)
  data.settings.showMilestones = false
  expect(periodReview(data, 'month', today, today).milestones).toEqual([])
})

test('rank corrections and competition achievements never add training volume', () => {
  const data = emptyData()
  const event = makeCompetition({ ...blankComp, name: 'Summer Open', placement: 'gold', tags: ['SLX'] }, now, 'event')
  data.competitions = [event, { ...event, id: 'gone', deleted: true }, { ...event, id: 'future', date: '2026-06-29' }]
  data.promotions = [{ date: today, belt: 'blue', stripes: 3, id: 'a', createdAt: 1, updatedAt: 1 },
    { date: today, belt: 'blue', stripes: 1, id: 'b', createdAt: 2, updatedAt: 2 }]
  const review = periodReview(data, 'month', today, today)
  expect(review.current.sessions).toBe(0)
  expect(review.milestones.map(m => m.title)).toEqual(['Blue belt · 1 stripe', 'First competition · Summer Open',
    'First open guard in competition · Summer Open', 'Gold · Summer Open'])
})
