import { expect, test } from 'vitest'
import { calendarAgenda, views } from './calendarAgenda'
import { newPlan } from './eventPlans'
import { blankComp, blankSession, makeCompetition, makeSession } from './logging'
import { emptyData } from './store'
import type { AppData } from './types'

const today = '2026-01-07'
const now = new Date(2026, 0, 7, 14)
const session = makeSession({ ...blankSession, date: today, gi: true, when: '10:00', rolls: 4,
  durationMin: 60, intensity: 4 }, now, 'training')
const competition = makeCompetition({ ...blankComp, date: today, name: 'Winter Open' }, now, 'result')
const event = { ...newPlan('one', today), name: 'Winter Open' }
const check = { date: today, sleep: 5, energy: 3, soreness: 1, note: 'Rested' }
const slot = { id: 'first', title: 'Class', date: today, time: '10:00', gi: true, durationMin: 60 }

function fixture(): AppData {
  const data = emptyData()
  data.sessions = [session, { ...session, id: 'second', gi: false, time: '11:00' }]
  data.competitions = [competition]
  data.settings.planner = { targets: {}, slots: [
    { ...slot, id: 'next', time: '18:00' }, slot,
    { ...slot, id: 'miss', date: '2026-01-04' },
    { ...slot, id: 'makeup', date: '2026-01-12', makeupFor: 'miss' },
  ] }
  data.eventPlans = [event, { ...event, id: 'two', date: '2026-01-12' }]
  data.recovery = [check, { ...check, date: '2026-01-05' }]
  return data
}

test('one day can contain all activity types without inflating training or event results', () => {
  const result = calendarAgenda(fixture(), today, today, 'All activity')
  expect(result.counts).toEqual({ trainingDays: 1, results: 1, checkIns: 2, eventPlans: 2,
    scheduled: 2, missed: 1, logged: 1 })
  expect(result.summary).toMatchObject({ sessions: 2, rounds: 8, load: 480 })
  expect(result.days[6]).toMatchObject({ logged: 1, scheduled: 1, gi: true, noGi: true,
    competition: true, prep: [event], check })
  expect(result.days[6].plans.map(p => p.slot.time)).toEqual(['10:00', '18:00'])
  expect(result.agenda.map(d => d.date)).toEqual(['2026-01-04', '2026-01-05', today, '2026-01-12'])
})

test('filtering keeps exact plan matches, missed dates and linked make-ups without changing history', () => {
  const data = fixture()
  const before = JSON.stringify(data)
  const plans = calendarAgenda(data, today, today, 'Training plans')
  expect(plans.days[6].logged).toBe(1)
  expect(plans.days[6].entries).toEqual([])
  expect(plans.days[3].plans[0].makeup?.id).toBe('makeup')
  expect(plans.days[11].plans[0].original?.id).toBe('miss')
  expect(plans.days[11].prep).toEqual([])
  expect(calendarAgenda(data, today, today, 'Sessions').agenda).toHaveLength(1)
  expect(calendarAgenda(data, today, today, 'Recovery').agenda.map(d => d.date)).toEqual(['2026-01-05', today])
  const events = calendarAgenda(data, today, today, 'Competitions')
  expect(events.days[6].entries).toHaveLength(1)
  expect(events.days[6].check).toBeUndefined()
  expect(events.days[11].prep).toHaveLength(1)
  expect(events.summary.sessions).toBe(0)
  expect(JSON.stringify(data)).toBe(before)
})

test('hidden and future logs are excluded, future plans remain, and prior months stay separate', () => {
  const data = emptyData()
  const next = '2026-01-08'
  data.sessions = [{ ...session, deleted: true }, { ...session, id: 'later', date: next }]
  data.competitions = [{ ...competition, deleted: true }, { ...competition, id: 'later', date: next }]
  data.recovery = [{ ...check, date: next }, { ...check, date: '2025-12-31' }]
  data.eventPlans = [{ ...event, date: next }]
  const result = calendarAgenda(data, today, today, 'All activity')
  expect(result.agenda).toHaveLength(1)
  expect(result.agenda[0]).toMatchObject({ date: next, entries: [], check: undefined })
  expect(result.counts).toMatchObject({ checkIns: 0, trainingDays: 0, results: 0, eventPlans: 1 })
  expect(calendarAgenda(data, '2025-12-01', today, 'Recovery').agenda).toHaveLength(1)
})

test('legacy history and empty months require no local plan or recovery data', () => {
  for (const view of views) {
    const month = calendarAgenda(emptyData(), '2024-02-29', today, view)
    expect(month.days).toHaveLength(29)
    expect(month.agenda).toEqual([])
  }
})
