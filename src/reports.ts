import { addDays, daysBetween, mondayOf, parseIso, toIso } from './dates'
import { sessionRounds } from './stats'
import { monthStart, sessionLoad, sparring, trainingSummary } from './training'
import type { GiFilter, Session } from './types'

export interface Period { from: string; through: string }
export const presets = ['Last 30 days', 'This week', 'This month', 'This year'] as const

export function presetDates(preset: typeof presets[number], today: string): Period {
  const from = preset === 'This week' ? mondayOf(today) : preset === 'This month' ? monthStart(today)
    : preset === 'This year' ? today.slice(0, 4) + '-01-01' : addDays(today, -29)
  return { from, through: today }
}

export function validPeriod(p: Period, today: string) {
  return [p.from, p.through].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && toIso(parseIso(d)) === d) &&
    p.from <= p.through && p.through <= today
}

export function preceding(p: Period): Period {
  return { from: addDays(p.from, -daysBetween(p.from, p.through) - 1), through: addDays(p.from, -1) }
}

function periodTotals(sessions: Session[], period: Period) {
  const { from, through } = period
  const rows = sessions.filter(s => s.date >= from && s.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
  const summary = trainingSummary(rows, from, through)
  return { ...period, rows, summary, days: daysBetween(from, through) + 1,
    active: new Set(rows.map(s => s.date)).size }
}

type Totals = ReturnType<typeof periodTotals>
type Metric = {
  label: string
  value: (period: Totals) => number | null
  coverage?: 'timed' | 'rated' | 'measured'
}

const metrics: Metric[] = [
  { label: 'Sessions', value: p => p.summary.sessions },
  { label: 'Training days', value: p => p.active },
  { label: 'Sessions / 7 days', value: p => p.summary.sessions * 7 / p.days },
  { label: 'Gi sessions', value: p => p.summary.gi.sessions },
  { label: 'No-Gi sessions', value: p => p.summary.noGi.sessions },
  { label: 'Rounds', value: p => p.summary.rounds },
  { label: 'Class min', value: p => p.summary.minutes, coverage: 'timed' },
  { label: 'Avg class min', value: p => p.summary.avgMinutes, coverage: 'timed' },
  { label: 'Free sparring min', value: p => p.summary.free },
  { label: 'Positional min', value: p => p.summary.positional },
  { label: 'Avg RPE', value: p => p.summary.avgRpe, coverage: 'rated' },
  { label: 'Training load', value: p => p.summary.load, coverage: 'measured' },
]

export function buildReport(sessions: Session[], selected: Period, comparison: Period, format: GiFilter, today: string) {
  if (!validPeriod(selected, today) || !validPeriod(comparison, today)) return null
  const eligible = sessions.filter(s => !s.deleted && (format === 'All' || s.gi === (format === 'Gi')))
  const a = periodTotals(eligible, selected)
  const b = periodTotals(eligible, comparison)
  const lines = metrics.map(({ label, value, coverage }) => {
    const first = value(a), second = value(b)
    const partial = coverage && (a.summary[coverage] < a.rows.length || b.summary[coverage] < b.rows.length)
    return { label, first, second, change: first === null || second === null || partial ? null : first - second }
  })
  return { a, b, format, lines, overlap: a.from <= b.through && b.from <= a.through }
}

export type Report = NonNullable<ReturnType<typeof buildReport>>
type Cell = string | number | null

// Quote text and keep user-entered spreadsheet formulas inert. Numeric deltas stay numeric.
function cell(value: Cell): string {
  if (value === null) return ''
  if (typeof value === 'number') return String(Number(value.toFixed(4)))
  const safe = /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(value) ? "'" + value : value
  return '"' + safe.replace(/"/g, '""') + '"'
}

function csv(rows: Cell[][]) {
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function comparisonCsv({ a, b, format, lines }: Report) {
  return csv([
    ['Metric', 'Selected', 'Comparison', 'Change'],
    ['Format', format, format, null],
    ['From', a.from, b.from, null], ['Through', a.through, b.through, null],
    ['Calendar days', a.days, b.days, null],
    ...lines.map(m => [m.label, m.first, m.second, m.change]),
    ['Sessions with duration', a.summary.timed, b.summary.timed, null],
    ['Sessions with RPE', a.summary.rated, b.summary.rated, null],
    ['Sessions with load', a.summary.measured, b.summary.measured, null],
  ])
}

export function sessionsCsv({ a }: Report, notes = false) {
  return csv([
    ['Date', 'Start', 'Title', 'Format', 'Class min', 'RPE', 'Load', 'Rounds', 'Free rounds', 'Positional rounds',
      'Free sparring min', 'Positional min', 'Techniques', ...(notes ? ['Notes'] : [])],
    ...a.rows.map(s => {
      const { free, positional } = sparring(s)
      return [s.date, s.time, s.title, s.gi ? 'Gi' : 'No-Gi', s.durationMin, s.intensity, sessionLoad(s),
        sessionRounds(s), s.rolls, s.specific, free, positional, s.tags.join(' | '), ...(notes ? [s.notes ?? ''] : [])]
    }),
  ])
}
