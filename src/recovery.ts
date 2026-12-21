import { addDays, mondayOf, parseIso, toIso } from './dates'
import { complete, trainingSummary } from './training'
import type { RecoveryEntry, Session } from './types'

export function validRecovery(entries: RecoveryEntry[]) {
  const days = new Set<string>()
  return Array.isArray(entries) && entries.every(e => {
    if (!e || typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
        toIso(parseIso(e.date)) !== e.date || days.has(e.date)) return false
    days.add(e.date)
    return typeof e.note === 'string' && [e.sleep, e.energy, e.soreness].every(n =>
      Number.isInteger(n) && n >= 1 && n <= 5)
  })
}

export function recoveryAverages(entries: RecoveryEntry[], from: string, through: string) {
  const checks = entries.filter(e => e.date >= from && e.date <= through)
  const mean = (key: 'sleep' | 'energy' | 'soreness') => checks.length ?
    checks.reduce((sum, e) => sum + e[key], 0) / checks.length : null
  return { checks: checks.length, sleep: mean('sleep'), energy: mean('energy'), soreness: mean('soreness') }
}

export function recoveryReport(sessions: Session[], entries: RecoveryEntry[], today: string, goal: number) {
  const active = sessions.filter(s => !s.deleted && s.date <= today)
  const monday = mondayOf(today)
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = addDays(monday, (i - 8) * 7)
    const through = addDays(from, 6)
    const count = active.filter(s => s.date >= from && s.date <= through).length
    return { from, count, met: count >= goal }
  })

  function period(through: string) {
    const from = addDays(through, -6)
    const summary = trainingSummary(active, from, through)
    return {
      from, through, sessions: summary.sessions, rounds: summary.rounds, measured: summary.measured,
      days: new Set(active.filter(s => s.date >= from && s.date <= through).map(s => s.date)).size,
      load: complete(summary, 'load') ? summary.load : null,
      ...recoveryAverages(entries, from, through),
    }
  }

  const recent = period(today)
  const previous = period(addDays(today, -7))
  const change = recent.load !== null && previous.load !== null ? recent.load - previous.load : null
  return { recent, previous, change, weeks, met: weeks.filter(w => w.met).length,
    thisWeek: active.filter(s => s.date >= monday).length }
}
