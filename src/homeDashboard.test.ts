import { expect, test } from 'vitest'
import { newPlan } from './eventPlans'
import { homeDashboard } from './homeDashboard'
import { blankSession, makeSession } from './logging'
import { emptyData } from './store'

const today = '2026-06-24'
const date = new Date(2026, 5, 24, 20)
const slot = { id: 'a', date: today, time: '10:00', durationMin: 60, gi: true, title: 'Class' }
const log = makeSession({ ...blankSession, gi: true, date: today, when: '10:00', rolls: 4 }, date, 'log')

test('weekly target and class status distinguish attendance, remaining plans and gaps', () => {
  const data = emptyData()
  data.settings.planner = { targets: { '2026-06-22': 4 }, slots: [
    { ...slot, time: '19:00', id: 'b' }, slot, { ...slot, date: '2026-06-23', id: 'missed' },
  ] }
  data.sessions = [log, { ...log, id: 'later', date: '2026-06-25' }, { ...log, id: 'deleted', deleted: true }]
  const before = JSON.stringify(data)
  const home = homeDashboard(data, today)
  expect(home.classes.map(p => [p.slot.time, p.logged])).toEqual([['10:00', true], ['19:00', false]])
  expect(home.week).toMatchObject({ done: 1, target: 4, left: 3, pending: 1, unscheduled: 2 })
  expect(home.percent).toBe(25)
  expect(JSON.stringify(data)).toBe(before)
})

test('default and rest targets work with no plans or sessions above the target', () => {
  const data = emptyData()
  expect(homeDashboard(data, today)).toMatchObject({ classes: [], upcoming: [], percent: 0, week: { target: 2 } })
  data.sessions = [log, { ...log, id: 'other', time: '14:00' }]
  data.settings.planner = { targets: { '2026-06-22': 0 }, slots: [] }
  expect(homeDashboard(data, today)).toMatchObject({ percent: null, week: { target: 0, done: 2 } })
  data.settings.planner.targets['2026-06-22'] = 1
  expect(homeDashboard(data, today).percent).toBe(100)
})

test('next class can cross a week boundary without counting toward this week', () => {
  const data = emptyData()
  data.settings.planner = { targets: {}, slots: [
    { ...slot, date: '2026-07-01', id: 'later' }, { ...slot, date: '2026-06-29' },
  ] }
  expect(homeDashboard(data, today)).toMatchObject({ next: { date: '2026-06-29' }, week: { pending: 0 } })
})

test('upcoming event summaries include today and omit old events, tactics and task descriptions', () => {
  const data = emptyData()
  data.eventPlans = ['2026-07-05', '2026-06-23', today, '2026-06-30'].map(day => ({
    ...newPlan(day, day), name: 'Open', opening: 'Private tactic', checklist: [{ label: 'Private task', done: true }],
  }))
  const home = homeDashboard(data, today)
  expect(home.eventCount).toBe(3)
  expect(home.upcoming.map(e => e.date)).toEqual([today, '2026-06-30'])
  expect(home.upcoming[0]).toMatchObject({ tasks: 1, done: 1 })
  expect(JSON.stringify(home.upcoming)).not.toContain('Private')
  expect(home.week.done).toBe(0)
})
