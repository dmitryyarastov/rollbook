import { rankLabel, rankTimeline } from './belts'
import { isOpenGuardTag } from './curriculum'
import { addDays, mondayOf } from './dates'
import { goalWindow } from './goals'
import { sessionRounds, YEAR_TARGET } from './stats'
import { complete, monthStart, trainingSummary } from './training'
import type { AppData, Session } from './types'

export type ReviewPeriod = 'month' | 'year'

/** Compare completed calendar periods in full. For an unfinished period match
 * the calendar cutoff, clipping March 30 and leap days to the last valid date. */
export function reviewWindow(period: ReviewPeriod, day: string, today: string) {
  const { start, end, previous } = goalWindow(period, day > today ? today : day)
  const through = end < today ? end : today
  const previousEnd = addDays(start, -1)
  const comparableMonth = period === 'month' ? previous.slice(0, 7) : previous.slice(0, 4) + through.slice(4, 7)
  const cutoff = comparableMonth + through.slice(7)
  const lastDay = addDays(monthStart(comparableMonth + '-01', 1), -1)
  return {
    start, through, previous, next: addDays(end, 1),
    priorThrough: through === end ? previousEnd : cutoff > lastDay ? lastDay : cutoff,
  }
}

function totals(rows: Session[], from: string, through: string) {
  const summary = trainingSummary(rows, from, through)
  return {
    from, through, sessions: summary.sessions, rounds: summary.rounds,
    days: new Set(rows.filter(s => s.date >= from && s.date <= through).map(s => s.date)).size,
    minutes: complete(summary, 'minutes') ? summary.minutes : null,
    load: complete(summary, 'load') ? summary.load : null,
    gi: summary.gi.sessions, noGi: summary.noGi.sessions,
  }
}

type Mark = { date: string; value: number }
export type RecordKind = 'rounds' | 'minutes' | 'streak'

/** Walk visible sessions oldest first. Streaks may start before the period.
 * Equal scores keep their first date. A first observation is a baseline. */
function personalRecords(rows: Session[], start: string) {
  const best: Partial<Record<RecordKind, Mark>> = {}
  const prior: Partial<Record<RecordKind, Mark>> = {}
  function consider(kind: RecordKind, date: string, value: number) {
    const scores = date < start ? prior : best
    if (value > (scores[kind]?.value ?? 0)) scores[kind] = { date, value }
  }
  let last = '', streak = 0
  for (const s of rows) {
    consider('rounds', s.date, sessionRounds(s))
    if (s.durationMin !== null) consider('minutes', s.date, s.durationMin)
    if (last === s.date) continue
    streak = last && addDays(last, 1) === s.date ? streak + 1 : 1
    last = s.date
    consider('streak', s.date, streak)
  }
  return (['rounds', 'minutes', 'streak'] as const).map(kind => {
    const mark = best[kind], earlier = prior[kind]
    const status = !mark ? 'No result' : !earlier ? 'No earlier best' :
      mark.value > earlier.value ? 'New record' : mark.value === earlier.value ? 'Tied record' : 'Period best'
    return { kind, mark, earlier, status }
  })
}

function highlights(data: AppData, rows: Session[], start: string, through: string) {
  const events: { date: string; title: string }[] = []
  function add(date: string, title: string) {
    if (date >= start && date <= through) events.push({ date, title })
  }
  let rounds = 0
  rows.forEach((s, i) => {
    if (!i) add(s.date, 'First logged session')
    if ((i + 1) % 25 === 0) add(s.date, (i + 1) + ' lifetime sessions')
    if (s.date.slice(0, 4) !== start.slice(0, 4)) return
    const next = rounds + sessionRounds(s)
    if (rounds < YEAR_TARGET && next >= YEAR_TARGET) add(s.date, YEAR_TARGET + ' rounds this year')
    rounds = next
  })
  for (const rank of rankTimeline(data.promotions, through)) add(rank.sinceIso, rankLabel(rank))
  const competitions = data.competitions.filter(c => !c.deleted && c.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date))
  if (competitions.length) add(competitions[0].date, 'First competition · ' + competitions[0].title)
  const openGuard = competitions.find(c => c.tags.some(isOpenGuardTag))
  if (openGuard) add(openGuard.date, 'First open guard in competition · ' + openGuard.title)
  for (const c of competitions) {
    if (c.placement !== 'none') add(c.date, c.placement[0].toUpperCase() + c.placement.slice(1) + ' · ' + c.title)
  }
  return events.sort((a, b) => b.date.localeCompare(a.date))
}

export function periodReview(data: AppData, period: ReviewPeriod, day: string, today: string) {
  const range = reviewWindow(period, day, today)
  const { start, through, previous, priorThrough } = range
  const rows = data.sessions.filter(s => !s.deleted && s.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date))
  const selected = rows.filter(s => s.date >= start)
  const trend = []
  for (let from = start; from <= through;) {
    const next = period === 'year' ? monthStart(from, 1) : addDays(mondayOf(from), 7)
    trend.push(totals(selected, from, next > through ? through : addDays(next, -1)))
    from = next
  }
  return {
    range, current: totals(selected, start, through), prior: totals(rows, previous, priorThrough), trend,
    records: personalRecords(rows, start),
    milestones: data.settings.showMilestones ? highlights(data, rows, start, through) : [],
  }
}
