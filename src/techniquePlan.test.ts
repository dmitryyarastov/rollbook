import { describe, expect, it } from 'vitest'
import { blankSession, makeSession } from './logging'
import { plan } from './outbox'
import { editPreference, mergePreferences } from './preferences'
import { decode, emptyData } from './store'
import { fromStateRow } from './sync'
import { copyWeek, drillProgress, readWeeks } from './techniquePlan'
import type { TechniqueWeek } from './types'

const monday = '2025-12-29'
const today = '2026-01-01'
const now = new Date(2026, 0, 1, 12)
const session = makeSession({ ...blankSession, rolls: 3 }, now, 's')
const week: TechniqueWeek = {
  monday, focus: 'Guard entries', worked: 'Angle', next: 'Try under pressure',
  drills: [
    { tag: 'Single leg X', target: 30, reps: { [monday]: 20, [today]: 15 } },
    { tag: 'Kimura', target: 10, reps: { [monday]: 3 } },
  ],
}

describe('weekly practice', () => {
  it('counts distinct practice dates and sessions independently from reps across a year boundary', () => {
    const tagged = { ...session, tags: ['SLX', 'Single leg X'] }
    const report = drillProgress(week, [tagged, { ...tagged, deleted: true },
      { ...tagged, date: '2026-01-02' }, { ...tagged, date: '2025-12-28' }], today)
    expect(report).toMatchObject({ total: 38, days: 2, met: 1 })
    expect(report.drills[0]).toMatchObject({ done: 35, left: 0, percent: 100, sessions: 1, last: null })
    expect(report.drills[1]).toMatchObject({ done: 3, left: 7, percent: 30, sessions: 0 })
    expect(drillProgress(week, [], monday).total).toBe(23)
  })

  it('copies only focus and targets and compares the previous week by technique', () => {
    const next = copyWeek(week, '2026-01-05')
    expect(next).toMatchObject({ worked: '', next: '', focus: week.focus })
    next.drills.reverse()
    const report = drillProgress(next, [], next.monday, week)
    expect(report.total).toBe(0)
    expect(report.drills.map(d => d.last)).toEqual([3, 35])
    expect(week.drills[0].reps[today]).toBe(15)
  })

  it('rejects duplicate weeks, aliases, invalid dates and rep counts', () => {
    expect(readWeeks([week, week])).toBeNull()
    expect(readWeeks([{ ...week, drills: [...week.drills, { ...week.drills[0], tag: 'SLX' }] }])).toBeNull()
    for (const patch of [{ target: 0 }, { tag: ' ' }, { reps: { [today]: -1 } },
      { reps: { '2026-01-05': 10 } }, { reps: { [today]: 3.5 } }, { reps: [] }]) {
      const techniqueWeeks = [{ ...week, drills: [{ ...week.drills[0], ...patch }] }]
      const settings = { ...emptyData().settings, techniqueWeeks }
      expect(() => decode(JSON.stringify({ ...emptyData(), settings }))).toThrow()
      expect(fromStateRow({ updated_at: now.toISOString(), state: { settings } })).toBeNull()
    }
  })

  it('round trips through backups and sync without altering history, plans, goals or focus', () => {
    const base = emptyData()
    base.sessions = [session]
    base.focus = { title: 'Existing', tag: 'Kimura' }
    base.settings.planner = { slots: [], targets: { [monday]: 3 } }
    base.settings.trainingGoals = [{ id: 'g', metric: 'sessions', target: 3, period: 'week', gi: 'All', tag: '' }]
    // Use the same order as the settings row returned by sync.
    const settings = { ...emptyData().settings, trainingGoals: base.settings.trainingGoals,
      planner: base.settings.planner, techniqueWeeks: [week] }
    expect(decode(JSON.stringify(base)).settings.techniqueWeeks).toBeUndefined()
    const restored = decode(JSON.stringify(editPreference(base, 'settings', settings, +now)))
    const remote = { ...base, state: null }
    const { writes } = plan(restored, remote)
    expect(writes.map(w => w.path)).toEqual(['app_state'])
    const state = fromStateRow(writes[0].body)
    const merged = mergePreferences(base, state)
    expect(merged.settings).toEqual(settings)
    expect(merged.focus).toEqual(base.focus)
    expect(merged.sessions).toBe(base.sessions)
    expect(plan(merged, { ...remote, state }).writes).toEqual([])
  })
})
