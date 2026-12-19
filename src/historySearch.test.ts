import { describe, expect, it } from 'vitest'
import { clearFilters, indexHistory, searchHistory, type HistoryFilters } from './historySearch'
import { blankComp, blankSession, makeCompetition, makeSession } from './logging'

const now = new Date(2026, 5, 24, 12)
const training = makeSession({ ...blankSession, rolls: 3, specMount: 2, tags: ['SLX'], notes: 'Café · pressure' }, now, 's')
const drilling = { ...training, id: 'd', date: '2026-06-22', tags: ['Kimura'], rolls: 0, specific: 0, specMount: 0,
  durationMin: null, intensity: null, gi: false }
const event = makeCompetition({ ...blankComp, name: 'Open', placement: 'silver', tags: ['SLX'],
  workedWell: 'Takedown', didntWork: 'Defending pressure', matches: [
    { outcome: 'win', submission: 'Armbar', myPoints: 2, theirPoints: 0 },
    { outcome: 'loss', submission: '', myPoints: 0, theirPoints: 3 },
  ] }, now, 'c')
const sessions = [drilling, training, { ...training, deleted: true, id: 'removed' }]
const index = indexHistory(sessions, [event])
const find = (patch: Partial<HistoryFilters>) => searchHistory(index, { ...clearFilters, ...patch })
const ids = (patch: Partial<HistoryFilters>) => find(patch).rows.map(e => e.item.id)

describe('history search', () => {
  it('preserves mixed feed order and handles canonical aliases, accents and whitespace', () => {
    expect(ids({})).toEqual(['c', 's', 'd'])
    expect(ids({ text: '  slx   PRESSURE ' })).toEqual(['c', 's'])
    expect(ids({ text: 'cafe mount single leg x' })).toEqual(['s'])
    expect(ids({ text: '  ' })).toEqual(['c', 's', 'd'])
    expect(ids({ text: '[.*' })).toEqual([])
  })

  it('combines text, exact tag, format, inclusive dates and activity', () => {
    expect(ids({ kind: 'session', text: 'pressure', gi: 'Gi', activity: 'specific', intensity: '3',
      from: training.date, through: training.date, tag: 'Single leg X' })).toEqual(['s'])
    expect(ids({ kind: 'session', activity: 'drilling', intensity: 'null' })).toEqual(['d'])
    expect(ids({ tag: 'leg' })).toEqual([])
    expect(ids({ from: '2026-06-23', through: '2026-06-24', gi: 'No-Gi' })).toEqual([])
    expect(find({ from: '2026-06-24', through: '2026-06-23' })).toMatchObject({ invalid: true, rows: [] })
  })

  it('includes all matches at selected tournaments and excludes competitions from training', () => {
    const r = find({ kind: 'comp', text: 'armbar defending takedown', outcome: 'win', placement: 'silver' })
    expect(r.events).toBe(1)
    expect(r.record).toMatchObject({ n: 2, wins: 1, losses: 1, winRate: 0.5 })
    expect(r.training.sessions).toBe(0)
    expect(ids({ kind: 'comp', outcome: 'draw' })).toEqual([])
    expect(ids({ kind: 'comp', placement: 'gold' })).toEqual([])
  })

  it('reports partial measurement coverage, combined rounds and missing data', () => {
    expect(find({}).training).toMatchObject({ sessions: 2, rounds: 5, minutes: 60, load: 180, timed: 1, measured: 1 })
    expect(find({ gi: 'No-Gi' }).training).toMatchObject({ sessions: 1, minutes: null, load: null })
  })

  it('isolates deleted entries and never mutates history', () => {
    const before = JSON.stringify(sessions)
    const r = find({ deleted: true, text: 'pressure' })
    expect(r.rows.map(e => e.item.id)).toEqual(['removed'])
    expect(r.training.sessions).toBe(0)
    expect(JSON.stringify(sessions)).toBe(before)
  })
})
