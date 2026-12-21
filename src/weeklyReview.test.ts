import { expect, test } from 'vitest'
import { blankSession, makeSession } from './logging'
import { emptyData } from './store'
import { weeklyReview } from './weeklyReview'

const monday = '2025-12-29'
const today = '2026-01-01'
const tomorrow = '2026-01-02'
const slot = { id: 'm', title: 'Class', date: monday, time: '10:00', gi: true, durationMin: 90 }
const session = makeSession({ ...blankSession, date: today, gi: true, when: '10:00', rolls: 2 },
  new Date(2026, 0, 1, 12), 'log')

test('planned and actual training stay separate across the new year and a make-up', () => {
  const data = emptyData()
  data.settings.planner = { targets: { [monday]: 4 }, slots: [
    slot, { ...slot, id: 'makeup', date: today, makeupFor: 'm' },
    { ...slot, id: 'later', date: today, time: '19:00' }, { ...slot, id: 'future', date: tomorrow },
  ] }
  data.sessions = [
    { ...session, durationMin: 60, intensity: 4, specific: 3 },
    { ...session, id: 'bonus', time: '19:00', gi: false, durationMin: null, intensity: null },
    { ...session, id: 'gone', date: monday, deleted: true },
    { ...session, id: 'future', date: tomorrow },
  ]
  const before = JSON.stringify(data)
  const review = weeklyReview(data, today, today)
  expect(review.week).toMatchObject({ monday, sunday: '2026-01-04', target: 4, pending: 2, done: 2 })
  expect(review.attendance).toEqual({ due: 2, logged: 1, missed: 1, rate: 50 })
  expect(review.extra).toBe(1)
  expect(review.days.map(d => d.planned)).toEqual([1, 0, 0, 2, 1, 0, 0])
  expect(review.days.map(d => d.logged)).toEqual([0, 0, 0, 2, null, null, null])
  expect(review.summary).toMatchObject({ sessions: 2, rounds: 7, measured: 1, minutes: 60, timed: 1 })
  expect(JSON.stringify(data)).toBe(before)
})

test('drill reps, tagged sessions and check-ins use the reviewed dates and omit private journal text', () => {
  const data = emptyData()
  data.settings.techniqueWeeks = [{ monday, focus: 'Guard', next: '', worked: '',
    drills: [{ tag: 'Single leg X', target: 10, reps: { [today]: 8, [tomorrow]: 6 } }] }]
  data.sessions = [{ ...session, tags: ['SLX', 'Single leg X', 'Kimura'] },
    { ...session, id: 'extra', date: monday, tags: ['SLX'] },
    { ...session, id: 'old', date: '2025-12-28', tags: ['Old tag'] }]
  const check = { date: today, note: 'Private note', sleep: 3, energy: 5, soreness: 1 }
  data.recovery = [check, { ...check, date: monday, sleep: 4, soreness: 4 },
    { ...check, date: tomorrow, energy: 1 }, { ...check, date: '2025-12-28', sleep: 1 }]
  data.journal = [{ kind: 'reflection', id: 'r', date: monday, body: 'Private reflection', challenge: '', next: '' }]
  const review = weeklyReview(data, today, today)
  expect(review.practice?.drills[0]).toMatchObject({ done: 8, left: 2, sessions: 2 })
  expect(review.tags).toEqual([{ name: 'Single leg X', count: 2 }, { name: 'Kimura', count: 1 }])
  expect(review.recovery).toEqual({ checks: 2, sleep: 3.5, energy: 5, soreness: 2.5 })
  expect(review.reflected).toBe(true)
  expect(JSON.stringify(review)).not.toContain('Private')
})

test('a completed week stops on Sunday and respects a zero target and Sunday check-in', () => {
  const data = emptyData()
  data.settings.planner = { targets: { [monday]: 0 }, slots: [] }
  data.sessions = [session, { ...session, id: 'next', date: '2026-01-05' }]
  data.recovery = [{ date: '2026-01-04', note: '', sleep: 3, energy: 2, soreness: 4 }]
  const review = weeklyReview(data, today, '2026-01-08')
  expect(review.through).toBe('2026-01-04')
  expect(review.week).toMatchObject({ done: 1, target: 0 })
  expect(review.recovery.checks).toBe(1)
  expect(review.days[6].logged).toBe(0)
  expect(review.attendance.rate).toBeNull()
})

test('legacy empty weeks do not invent activity or recovery scores', () => {
  const review = weeklyReview(emptyData(), today, today)
  expect(review.summary.sessions).toBe(0)
  expect(review.week.target).toBe(2)
  expect(review.attendance.rate).toBeNull()
  expect(review.practice).toBeUndefined()
  expect(review.reflected).toBe(false)
  expect(review.recovery).toEqual({ checks: 0, sleep: null, energy: null, soreness: null })
})
