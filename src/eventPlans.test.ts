import { expect, test } from 'vitest'
import { restore } from './components/Backups'
import { countdown, newPlan, orderedPlans } from './eventPlans'
import { plan } from './outbox'
import { mergeAppData } from './reconcile'
import { decode, emptyData } from './store'

const today = '2026-03-08'
const event = { ...newPlan('a', today), name: 'Open', opening: 'Grip first' }
const base = emptyData()
const data = { ...base, eventPlans: [event] }

test('countdown handles DST, event day and year boundaries', () => {
  expect(countdown('2026-03-09', '2026-03-07')).toBe('2 days to go')
  expect(countdown('2027-01-01', '2026-12-31')).toBe('Tomorrow')
  expect(countdown(today, today)).toBe('Event day')
  expect(countdown('2026-03-07', today)).toBe('Yesterday')
  expect(countdown('2026-03-05', today)).toBe('3 days ago')
})

test('today stays upcoming, nearest dates first on either side', () => {
  const events = ['2026-03-10', '2026-03-04', today, '2026-03-06'].map(date => ({ ...event, date }))
  expect(orderedPlans(events, today, false)).toEqual([events[2], events[0]])
  expect(orderedPlans(events, today, true)).toEqual([events[3], events[1]])
})

test('reusing strategy resets tasks without modifying the original', () => {
  const source = { ...event, checklist: [{ label: 'Pack', done: true }] }
  const copy = newPlan('b', '2026-04-03', source)
  expect(copy.opening).toBe(source.opening)
  expect(copy.checklist).toEqual([{ label: 'Pack', done: false }])
  expect(source.checklist[0].done).toBe(true)
  expect(copy.id).toBe('b')
})

test('invalid plans are rejected before restoring history', () => {
  for (const eventPlans of [null, [event, event], [{ ...event, date: '2026-02-30' }],
    [{ ...event, opening: 3 }], [{ ...event, checklist: [{ label: 'Pack', done: 'false' }] }]]) {
    expect(() => decode(JSON.stringify({ ...base, eventPlans }))).toThrow()
  }
})

test('JSON round trip and additive restore preserve current plans and legacy data', () => {
  expect(decode(JSON.stringify(base))).not.toHaveProperty('eventPlans')
  const backup = decode(JSON.stringify(data))
  expect(restore(base, backup).eventPlans).toEqual([event])
  const local = { ...data, eventPlans: [{ ...event, opening: 'Updated' }] }
  const next = { ...event, id: 'b' }
  const merged = restore(local, { ...backup, eventPlans: [event, next] })
  expect(merged.eventPlans).toEqual([...local.eventPlans, next])
  expect(restore(merged, backup)).toEqual(merged)
  expect(restore(merged, base)).toEqual(merged)
})

test('event plans survive reconciliation and never enter sync payloads', () => {
  const remote = { ...base, state: null }
  expect(plan(data, remote)).toEqual(plan(base, remote))
  expect(mergeAppData(data, remote).eventPlans).toEqual([event])
  expect(JSON.stringify(plan({ ...data, stateUpdatedAt: 123 }, remote))).not.toContain('Grip first')
})
