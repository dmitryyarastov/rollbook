import { describe, expect, it } from 'vitest'
import { blankSession, makeSession } from './logging'
import { plan } from './outbox'
import { emptyPlan, plannedSessions, readPlan, schedule, weekPlan } from './planning'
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
