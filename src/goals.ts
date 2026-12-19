import { canonicalTag } from './curriculum'
import { addDays, mondayOf } from './dates'
import { sessionRounds } from './stats'
import { monthStart } from './training'
import type { GoalPeriod, Session, TrainingGoal } from './types'

export const goalMetrics = { sessions: 'Sessions', rounds: 'Rounds', minutes: 'Training minutes', technique: 'Technique sessions' }
export const goalPeriods = { week: 'Weekly', month: 'Monthly', year: 'Yearly' }

export function readGoals(input: unknown): TrainingGoal[] | null {
  if (!Array.isArray(input)) return null
  const ids = new Set<string>()
  const result: TrainingGoal[] = []
  for (const g of input) {
    if (!g || typeof g.id !== 'string' || !g.id.trim() || ids.has(g.id) ||
      !Object.keys(goalMetrics).includes(g.metric) || !Object.keys(goalPeriods).includes(g.period) ||
      !['All', 'Gi', 'No-Gi'].includes(g.gi) || !Number.isSafeInteger(g.target) || g.target < 1 ||
      g.target > 999999 || typeof g.tag !== 'string' || (g.metric === 'technique' && !g.tag.trim())) return null
    ids.add(g.id)
    result.push({ id: g.id, metric: g.metric, period: g.period, target: g.target, gi: g.gi,
      tag: g.metric === 'technique' ? canonicalTag(g.tag) : '' })
  }
  return result
}

export function goalWindow(period: GoalPeriod, today: string) {
  if (period === 'week') {
    const start = mondayOf(today)
    return { start, end: addDays(start, 6), previous: addDays(start, -7) }
  }
  if (period === 'month') {
    return { start: monthStart(today), end: addDays(monthStart(today, 1), -1), previous: monthStart(today, -1) }
  }
  const year = Number(today.slice(0, 4))
  return { start: year + '-01-01', end: year + '-12-31', previous: (year - 1) + '-01-01' }
}

export function goalProgress(rows: Session[], g: TrainingGoal, today: string) {
  const { start, end, previous } = goalWindow(g.period, today)
  let done = 0, prior = 0, missing = 0, priorMissing = 0
  const tag = canonicalTag(g.tag).toLowerCase()
  for (const s of rows) {
    if (s.deleted || s.date > today || s.date < previous || (g.gi !== 'All' && s.gi !== (g.gi === 'Gi'))) continue
    if (g.metric === 'technique' && !s.tags.some(t => canonicalTag(t).toLowerCase() === tag)) continue
    const n = g.metric === 'rounds' ? sessionRounds(s) : g.metric === 'minutes' ? s.durationMin : 1
    if (s.date < start) {
      if (n === null) priorMissing++
      else prior += n
    } else if (n === null) missing++
    else done += n
  }
  return { start, end, done, prior, missing, priorMissing, left: Math.max(0, g.target - done),
    percent: Math.min(100, Math.floor(100 * done / g.target)) }
}
