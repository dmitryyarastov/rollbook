import { addDays, daysBetween, mondayOf, parseIso, toIso } from './dates'
import { specBreakdownSum } from './specific'
import { historyFeed, sessionRounds } from './stats'
import type { Competition, Session } from './types'

export const timeLabel = (minutes: number | null): string => {
  if (minutes === null) return '—'
  const m = Math.round(minutes)
  if (m < 60) return m + 'm'
  return Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '')
}

export function sessionLoad(s: Session): number | null {
  return s.durationMin === null || s.intensity === null ? null : s.durationMin * s.intensity
}

// A specific round is a 2 + 2 swap. Unclassified historical rounds only
// have the original round length. Keep the established mat-hours series intact.
export function sparring(s: Session) {
  const typed = Math.min(s.specific, specBreakdownSum(s))
  const untyped = s.specific - typed
  return { free: s.rolls * s.roundMin, positional: typed * 4 + untyped * s.roundMin, untyped }
}

function totals(rows: Session[]) {
  let minutes = 0, timed = 0, rated = 0, intensity = 0, measured = 0, load = 0
  let rounds = 0, free = 0, positional = 0, untyped = 0, paired = 0, inconsistent = 0
  for (const s of rows) {
    const split = sparring(s)
    rounds += sessionRounds(s)
    free += split.free
    positional += split.positional
    untyped += split.untyped
    if (s.durationMin !== null) {
      timed++
      minutes += s.durationMin
      paired += split.free + split.positional
      if (split.free + split.positional > s.durationMin) inconsistent++
    }
    if (s.intensity !== null) {
      rated++
      intensity += s.intensity
    }
    const n = sessionLoad(s)
    if (n !== null) {
      measured++
      load += n
    }
  }
  return {
    sessions: rows.length, rounds, free, positional, untyped, timed, rated, measured, inconsistent,
    minutes: rows.length && !timed ? null : minutes,
    load: rows.length && !measured ? null : load,
    avgRpe: rated ? intensity / rated : null,
    avgMinutes: timed ? minutes / timed : null,
    share: minutes && !inconsistent ? 100 * paired / minutes : null,
  }
}

export function trainingSummary(sessions: Session[], from: string, through: string) {
  const rows = sessions.filter(s => !s.deleted && s.date >= from && s.date <= through)
  return {
    ...totals(rows), gi: totals(rows.filter(s => s.gi)), noGi: totals(rows.filter(s => !s.gi)),
  }
}

export type Summary = ReturnType<typeof trainingSummary>
export type Metric = 'load' | 'minutes' | 'rounds'

export function complete(t: Summary, metric: Metric) {
  return metric === 'rounds' || (metric === 'load' ? t.measured : t.timed) === t.sessions
}

/** Monday start. Compare an unfinished week only with the same days last week.
 * Keep four extra weeks to give even the oldest visible week a baseline. */
export function trainingWeeks(sessions: Session[], today: string) {
  const monday = mondayOf(today)
  const weeks = Array.from({ length: 16 }, (_, i) => {
    const from = addDays(monday, (i - 15) * 7)
    const through = i === 15 ? today : addDays(from, 6)
    return { from, through, summary: trainingSummary(sessions, from, through) }
  })
  return weeks.slice(4).map((week, i) => {
    const baseline = weeks.slice(i, i + 4)
    const previous = daysBetween(week.from, week.through) === 6 ? weeks[i + 3].summary
      : trainingSummary(sessions, addDays(week.from, -7), addDays(week.through, -7))
    return { ...week, previous, baseline }
  })
}

export function comparison(week: ReturnType<typeof trainingWeeks>[number], metric: Metric) {
  const { previous, summary, baseline } = week
  const start = previous[metric]
  const end = summary[metric]
  const comparable = complete(previous, metric) && complete(summary, metric)
  return {
    percent: comparable && start && end !== null ? Math.round(100 * (end - start) / start) : null,
    prior: complete(previous, metric) ? start : null,
    average: baseline.every(w => complete(w.summary, metric))
      ? baseline.reduce((sum, w) => sum + (w.summary[metric] ?? 0), 0) / 4 : null,
  }
}

/** Local first of month. Starting at day one avoids Jan 31 overflowing February. */
export function monthStart(day: string, offset = 0) {
  const d = parseIso(day)
  return toIso(new Date(d.getFullYear(), d.getMonth() + offset, 1))
}

export function calendarMonth(sessions: Session[], competitions: Competition[], selected: string, today: string) {
  const from = monthStart(selected)
  const next = monthStart(selected, 1)
  const inMonth = (r: Session | Competition) => !r.deleted && r.date >= from && r.date < next && r.date <= today
  const rows = sessions.filter(inMonth)
  const events = competitions.filter(inMonth)
  const entries = historyFeed(rows, events)
  const days = Array.from({ length: daysBetween(from, next) }, (_, i) => {
    const date = addDays(from, i)
    const day = rows.filter(s => s.date === date)
    return {
      date, entries: entries.filter(e => e.item.date === date),
      gi: day.some(r => r.gi), noGi: day.some(r => !r.gi),
      competition: events.some(c => c.date === date), ...totals(day),
    }
  })
  return {
    days, leading: daysBetween(mondayOf(from), from), events: events.length,
    activeDays: days.filter(d => d.sessions > 0).length,
    summary: trainingSummary(rows, from, today),
  }
}
