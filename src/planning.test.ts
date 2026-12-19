import { describe, expect, it } from 'vitest'
import { blankSession, makeSession } from './logging'
import { plan } from './outbox'
import { adherence, emptyPlan, plannedSessions, readPlan, removeSlot, reschedule, schedule, weekPlan } from './planning'
import { editPreference, mergePreferences } from './preferences'
import { decode, emptyData } from './store'
import { fromStateRow } from './sync'
import type { PlannedSession } from './types'

const today = '2026-03-08'
const now = new Date(2026, 2, 8, 15)
const draft: PlannedSession = { id: '', date: today, time: '10:00', gi: false, title: 'Open mat', durationMin: 90 }
function fixture() {
  let id = 0
  const planner = schedule(emptyPlan, draft, 3, () => String(++id))!
  const base = emptyData()
  const data = editPreference(base, 'settings', { ...base.settings, planner }, +now)
  const session = makeSession({ ...blankSession, gi: false, when: '10:00', rolls: 4 }, now, 's')
  return { planner, data, session }
}

describe('planning', () => {
  it('creates independent local dates through a daylight saving boundary', () => {
    const { planner } = fixture()
    expect(planner.slots.map(s => s.date)).toEqual([today, '2026-03-15', '2026-03-22'])
    const revised = schedule(planner, { ...planner.slots[1], date: '2026-03-16' }, 1, () => 'unused')!
    expect(revised.slots[1]).toMatchObject({ id: '2', date: '2026-03-16', time: '10:00' })
    expect(revised.slots[2]).toEqual(planner.slots[2])
    expect(planner.slots[1].date).toBe('2026-03-15')
  })

  it('rejects an entire series when any start is already taken', () => {
    const { planner } = fixture()
    let id = 0
    expect(schedule(planner, { ...draft, date: '2026-03-01' }, 2, () => 'new' + ++id)).toBeNull()
    expect(schedule(emptyPlan, draft, 13, () => 'x')).toBeNull()
    expect(planner.slots).toHaveLength(3)
  })

  it('counts all completed training but matches each plan by date, start and format', () => {
    const { data, session } = fixture()
    data.sessions = [{ ...session, gi: true }, { ...session, time: null }, { ...session, deleted: true },
      { ...session, date: '2026-03-15' }]
    expect(plannedSessions(data, today).every(p => !p.logged)).toBe(true)
    expect(weekPlan(data, today, today)).toMatchObject({ done: 2, pending: 1 })
    data.sessions = [session]
    expect(weekPlan(data, today, today)).toMatchObject({ done: 1, pending: 0, left: 1, unscheduled: 1 })
    expect(weekPlan(data, '2026-03-09', today)).toMatchObject({ done: 0, pending: 1 })
    data.sessions = []
    expect(weekPlan(data, today, '2026-03-09').pending).toBe(0)
  })

  it('keeps rest weeks and custom targets independent from streak settings and other weeks', () => {
    const { data, planner } = fixture()
    planner.targets = { '2025-12-29': 0, '2026-01-05': 5 }
    expect(weekPlan(data, '2026-01-01', today)).toMatchObject({ target: 0, left: 0 })
    expect(weekPlan(data, '2026-01-11', today).target).toBe(5)
    expect(weekPlan(data, '2026-01-12', today).target).toBe(data.settings.weeklyGoal)
    expect(data.settings.weeklyGoal).toBe(emptyData().settings.weeklyGoal)
  })

  it('round trips with existing goals and history and queues only settings', () => {
    const { planner, session } = fixture()
    const base = emptyData()
    base.sessions = [session]
    base.settings.trainingGoals = [{ id: 'g', gi: 'Gi', metric: 'rounds', period: 'week', target: 5, tag: '' }]
    expect(decode(JSON.stringify(base)).settings.planner).toBeUndefined()
    planner.targets['2026-03-02'] = 4
    const edited = editPreference(base, 'settings', { ...base.settings, planner }, +now)
    const restored = decode(JSON.stringify(edited))
    const remote = { ...base, state: null }
    const { writes } = plan(restored, remote)
    expect(writes.map(w => w.path)).toEqual(['app_state'])
    const state = fromStateRow(writes[0].body)
    expect(state?.settings).toEqual(edited.settings)
    const merged = mergePreferences(base, state)
    expect(merged.sessions).toBe(base.sessions)
    expect(merged.settings.planner).toEqual(planner)
    expect(plan(merged, { ...remote, state }).writes).toEqual([])
  })

  it('rejects damaged plans on both import and pull', () => {
    const { planner } = fixture()
    for (const invalid of [
      { ...planner, targets: { '2026-03-03': 1 } }, { ...planner, targets: { '2026-03-02': -1 } },
      { ...planner, slots: [...planner.slots, planner.slots[0]] },
      ...[{ time: '24:00' }, { date: '2026-02-30' }, { durationMin: 601 }, { title: ' ' }]
        .map(patch => ({ ...planner, slots: [{ ...planner.slots[0], ...patch }] })),
    ]) {
      expect(readPlan(invalid)).toBeNull()
      const settings = { ...emptyData().settings, planner: invalid }
      expect(() => decode(JSON.stringify({ ...emptyData(), settings }))).toThrow()
      expect(fromStateRow({ updated_at: now.toISOString(), state: { settings } })).toBeNull()
    }
  })
})

describe('schedule adherence', () => {
  it('excludes today until logged and never counts spontaneous sessions or future dates', () => {
    const { data, session } = fixture()
    data.sessions = [{ ...session, time: '10:15' }]
    expect(adherence(plannedSessions(data, today))).toEqual({ logged: 0, missed: 0, due: 0, rate: null })
    expect(adherence(plannedSessions(data, '2026-03-09')).rate).toBe(0)
    data.sessions.push(session)
    expect(adherence(plannedSessions(data, today)).rate).toBe(100)
    expect(adherence(plannedSessions(data, '2026-03-16'))).toEqual({ logged: 1, missed: 1, due: 2, rate: 50 })
    data.sessions[1] = { ...session, deleted: true }
    expect(adherence(plannedSessions(data, '2026-03-16')).missed).toBe(2)
  })

  it('moves only an upcoming occurrence, preserving IDs, series and targets', () => {
    const { planner, data } = fixture()
    planner.targets['2026-03-02'] = 4
    const moved = reschedule(data, planner.slots[1], '2026-03-17', '11:00', today, () => 'unused')!
    expect(moved.slots[1]).toEqual({ ...planner.slots[1], date: '2026-03-17', time: '11:00' })
    expect(moved.slots[2]).toEqual(planner.slots[2])
    expect(moved.targets).toEqual(planner.targets)
    expect(planner.slots[1].date).toBe('2026-03-15')
  })

  it('keeps missed dates, links make-ups and prevents duplicate replacements', () => {
    const { planner, data, session } = fixture()
    const original = planner.slots[0]
    const next = reschedule(data, original, '2026-03-10', '10:00', '2026-03-09', () => 'new')!
    data.settings.planner = next
    expect(next.slots[0]).toEqual(original)
    expect(next.slots[1].makeupFor).toBe(original.id)
    expect(reschedule(data, original, '2026-03-12', '10:00', '2026-03-09', () => 'bad')).toBeNull()
    data.sessions = [{ ...session, date: '2026-03-10' }]
    const rows = plannedSessions(data, '2026-03-12')
    expect(rows[0].makeup).toEqual(next.slots[1])
    expect(rows[1].original).toEqual(original)
    expect(adherence(rows)).toEqual({ logged: 1, missed: 1, due: 2, rate: 50 })
    expect(readPlan(removeSlot(next, original.id))?.slots[0].makeupFor).toBeUndefined()
    expect(removeSlot(next, 'new')).toEqual(planner)
  })

  it('rejects stale, logged, occupied and invalid destinations without mutation', () => {
    const { planner, data, session } = fixture()
    const [first, second] = planner.slots
    data.sessions = [session]
    const before = JSON.stringify(data)
    const move = (s: PlannedSession, date: string) => reschedule(data, s, date, '10:00', today, () => 'n')
    expect(move(first, '2026-03-10')).toBeNull()
    expect(move(second, today)).toBeNull()
    expect(move(second, '2026-03-22')).toBeNull()
    expect(move(second, '2026-02-30')).toBeNull()
    expect(move({ ...second, title: 'stale' }, '2026-03-16')).toBeNull()
    expect(JSON.stringify(data)).toBe(before)
  })

  it('preserves linked plans in backups and sync without writing training records', () => {
    const { planner, data } = fixture()
    data.settings.planner = reschedule(data, planner.slots[0], '2026-03-10', '10:00', '2026-03-09', () => 'n')!
    const restored = decode(JSON.stringify(data))
    const { writes } = plan(restored, { ...emptyData(), state: null })
    expect(writes.map(w => w.path)).toEqual(['app_state'])
    expect(fromStateRow(writes[0].body)?.settings.planner?.slots[1].makeupFor).toBe('1')
    for (const makeupFor of ['missing', '2', '3']) {
      const slots = planner.slots.map((s, i) => i === 1 ? { ...s, makeupFor } : s)
      expect(readPlan({ slots, targets: {} })).toBeNull()
    }
  })
})
