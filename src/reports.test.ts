import { describe, expect, it } from 'vitest'
import { blankSession, makeSession } from './logging'
import { buildReport, comparisonCsv, preceding, presetDates, sessionsCsv, validPeriod } from './reports'

const today = '2026-03-10'
const selected = { from: '2026-03-08', through: today }
const prior = preceding(selected)
const base = makeSession({ ...blankSession, rolls: 2, specMount: 3 }, new Date(2026, 2, 10, 12), 's')
const rows = [base, { ...base, date: selected.from, gi: false }, { ...base, date: prior.through },
  { ...base, deleted: true }, { ...base, date: '2026-03-11' }]

describe('training reports', () => {
  it('compares inclusive local dates over leap days, DST and year boundaries', () => {
    expect(prior).toEqual({ from: '2026-03-05', through: '2026-03-07' })
    expect(preceding({ from: '2024-03-01', through: '2024-03-01' }).through).toBe('2024-02-29')
    expect(preceding(presetDates('This year', '2026-01-01')).from).toBe('2025-12-31')
    expect(presetDates('This week', today).from).toBe('2026-03-09')
    expect(presetDates('This month', today).from).toBe('2026-03-01')
    expect(presetDates('Last 30 days', today).from).toBe('2026-02-09')
  })

  it('rejects invalid, reversed or future dates in either period', () => {
    for (const from of ['', '2026-02-30', '2026-03-11']) {
      const bad = { from, through: today }
      expect(validPeriod(bad, today)).toBe(false)
      expect(buildReport(rows, selected, bad, 'All', today)).toBeNull()
      expect(buildReport(rows, bad, prior, 'Gi', today)).toBeNull()
    }
    expect(validPeriod({ ...selected, through: '2026-03-11' }, today)).toBe(false)
  })

  it('filters both periods, combines rounds and keeps the source unchanged', () => {
    const before = JSON.stringify(rows)
    const report = buildReport(rows, selected, prior, 'All', today)!
    expect(report.a.summary).toMatchObject({ sessions: 2, rounds: 10, minutes: 120, free: 20, positional: 24, load: 360 })
    expect(report.lines.find(m => m.label === 'Training load')?.change).toBe(180)
    expect(report.b.summary.sessions).toBe(1)
    expect(buildReport(rows, selected, prior, 'No-Gi', today)?.b.rows).toHaveLength(0)
    expect(buildReport(rows, selected, prior, 'Gi', today)?.a.rows).toHaveLength(1)
    expect(JSON.stringify(rows)).toBe(before)
  })

  it('flags overlapping periods and normalizes frequency for unequal lengths', () => {
    const report = buildReport(rows, selected, { from: today, through: today }, 'All', today)!
    expect(report.overlap).toBe(true)
    expect(report.lines.find(m => m.label === 'Sessions / 7 days')?.second).toBe(7)
  })

  it('suppresses differences based on incomplete measurements', () => {
    const report = buildReport([...rows, { ...base, durationMin: null }], selected, prior, 'All', today)!
    expect(report.lines.find(m => m.label === 'Class min')).toMatchObject({ first: 120, change: null })
    expect(report.lines.find(m => m.label === 'Training load')?.change).toBeNull()
    expect(report.lines.find(m => m.label === 'Rounds')?.change).toBe(10)
    expect(comparisonCsv(report)).toContain('"Class min",120,60,\r\n')
  })

  it('exports just selected rows, escapes quotes, neutralizes formula text and keeps notes opt-in', () => {
    const row = { ...base, title: '=A1', tags: [' +guard'], notes: 'café, "practice"\npart two' }
    const report = buildReport([row, { ...base, date: prior.from, title: 'Earlier' }], selected, prior, 'All', today)!
    const csv = sessionsCsv(report)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).not.toMatch(/Earlier|Notes|café/)
    expect(csv).toContain("'=A1")
    expect(csv).toContain("' +guard")
    expect(sessionsCsv(report, true)).toContain('"café, ""practice""\npart two"')
    expect(comparisonCsv(report)).not.toContain(row.title)
  })
})
