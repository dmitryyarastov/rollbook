import { describe, expect, it } from 'vitest'
import { development, results } from './development'
import { goalProgress, goalWindow, readGoals } from './goals'
import { blankComp, blankSession, makeCompetition, makeSession } from './logging'
import { plan } from './outbox'
import { editPreference, mergePreferences } from './preferences'
import { decode, emptyData } from './store'
import { fromStateRow } from './sync'
import type { TrainingGoal } from './types'

const now = new Date(2026, 0, 7, 10)
const today = '2026-01-07'
const s = makeSession({ ...blankSession, rolls: 3, specMount: 2 }, now, 's')
const c = makeCompetition({ ...blankComp, placement: 'gold', tags: ['SLX'] }, now, 'c')
const goal: TrainingGoal = { id: 'g', metric: 'technique', period: 'week', gi: 'All', target: 2, tag: 'Single leg X' }

describe('practice frequency', () => {
  it('counts each tag and group once per session and keeps events separate', () => {
    const sessions = [
      { ...s, tags: ['SLX', 'Single leg X', 'X guard'], date: '2025-12-09' },
      { ...s, tags: ['SLX', 'Custom'], date: '2025-12-08' },
      { ...s, tags: ['SLX'], date: '2026-01-08' }, { ...s, tags: ['SLX'], deleted: true },
    ]
    const report = development({ ...emptyData(), sessions, competitions: [c, { ...c, deleted: true }] }, today)
    expect(report.rows[0]).toMatchObject({ total: 2, recent: 1, previous: 1, events: 1, last: '2025-12-09' })
    expect(report.rows.find(r => r.tag === 'Custom')).toMatchObject({ recent: 0, previous: 1 })
    expect(report.groups.find(g => g.id === 'guard')).toMatchObject({ total: 2, recent: 1 })
  })
})

describe('competition results', () => {
  it('distinguishes unavailable rates from zero', () => {
    expect(results([])).toMatchObject({ winRate: null, subRate: null, differential: null })
    expect(results([{ ...c, matches: [{ outcome: 'loss', submission: 'Armbar', myPoints: 0, theirPoints: 2 }] }]))
      .toMatchObject({ winRate: 0, subRate: null, submissions: 0 })
  })
  it('includes draws, counts only winning submissions and finds repeated words across events', () => {
    const r = results([{ ...c, workedWell: 'Passing passing sweeps sweeps', matches: [
      { outcome: 'win', submission: 'Armbar', myPoints: 4, theirPoints: 0 },
      { outcome: 'win', submission: ' ', myPoints: 6, theirPoints: 2 },
      { outcome: 'loss', submission: 'Armbar', myPoints: 0, theirPoints: 4 },
      { outcome: 'draw', submission: '', myPoints: 2, theirPoints: 2 },
    ] }, { ...c, workedWell: 'passing' }])
    expect(r).toMatchObject({ winRate: 0.5, subRate: 0.5, draws: 1, scored: 3, conceded: 2,
      differential: 1, medals: { gold: 2 }, strengths: [['passing', 2]] })
  })
})

describe('recurring goals', () => {
  it('uses local calendar boundaries across leap days and years', () => {
    expect(goalWindow('week', today)).toEqual({ start: '2026-01-05', end: '2026-01-11', previous: '2025-12-29' })
    expect(goalWindow('month', '2024-02-12').end).toBe('2024-02-29')
    expect(goalWindow('month', today).previous).toBe('2025-12-01')
    expect(goalWindow('year', today).previous).toBe('2025-01-01')
  })
  it('counts tagged sessions once, including aliases, respecting format and dates', () => {
    const tagged = { ...s, tags: ['SLX', 'Single leg X'] }
    expect(goalProgress([tagged, { ...tagged, gi: false }, { ...tagged, deleted: true },
      { ...tagged, date: '2026-01-08' }, { ...tagged, date: '2026-01-04' }, s],
    { ...goal, gi: 'Gi' }, today)).toMatchObject({ done: 1, prior: 1, left: 1, percent: 50 })
  })
  it('combines positional and free rounds, caps bars and flags unknown minutes', () => {
    expect(goalProgress([s], { ...goal, metric: 'rounds' }, today)).toMatchObject({ done: 5, percent: 100, left: 0 })
    expect(goalProgress([s, { ...s, durationMin: null }], { ...goal, metric: 'minutes' }, today))
      .toMatchObject({ done: 60, missing: 1 })
  })
  it('round trips through backups and settings sync without writing training history', () => {
    const original = { ...emptyData(), sessions: [s], competitions: [c] }
    expect(decode(JSON.stringify(original)).settings.trainingGoals).toBeUndefined()
    const edited = editPreference(original, 'settings', { ...original.settings, trainingGoals: [goal] }, +now)
    const restored = decode(JSON.stringify(edited))
    const remote = { ...original, state: null }
    const { writes } = plan(restored, remote)
    expect(writes.map(w => w.path)).toEqual(['app_state'])
    const state = fromStateRow(writes[0].body)
    expect(state?.settings.trainingGoals).toEqual(readGoals([goal]))
    const merged = mergePreferences(original, state)
    expect(merged.sessions).toBe(original.sessions)
    expect(merged.competitions).toBe(original.competitions)
    expect(plan(merged, { ...remote, state }).writes).toEqual([])
  })
  it('rejects invalid goals and duplicate identifiers', () => {
    expect(readGoals([goal, goal])).toBeNull()
    for (const bad of [{ target: 0 }, { target: 2.5 }, { metric: 'unknown' }, { tag: ' ' }]) {
      const settings = { trainingGoals: [{ ...goal, ...bad }] }
      expect(() => decode(JSON.stringify({ ...emptyData(), settings }))).toThrow()
      expect(fromStateRow({ updated_at: now.toISOString(), state: { settings } })).toBeNull()
    }
  })
})
