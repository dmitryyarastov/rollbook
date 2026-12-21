import { canonicalTags } from './curriculum'
import { addDays } from './dates'
import { adherence, weekPlan } from './planning'
import { recoveryAverages } from './recovery'
import { drillProgress } from './techniquePlan'
import { trainingSummary } from './training'
import type { AppData } from './types'

/** Keep the whole schedule visible. Only completed days and today contribute evidence. */
export function weeklyReview(data: AppData, day: string, today: string) {
  const week = weekPlan(data, day, today)
  const { monday, sunday, slots } = week
  const through = sunday < today ? sunday : today
  const rows = data.sessions.filter(s => !s.deleted && s.date >= monday && s.date <= through)
  const attendance = adherence(slots)
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i)
    return {
      date, planned: slots.filter(p => p.slot.date === date).length,
      logged: date > today ? null : rows.filter(s => s.date === date).length,
    }
  })
  const counts = new Map<string, { name: string; count: number }>()
  for (const s of rows) {
    for (const name of canonicalTags(s.tags)) {
      const key = name.toLowerCase()
      const found = counts.get(key)
      if (found) found.count++
      else counts.set(key, { name, count: 1 })
    }
  }
  const tags = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  const plan = data.settings.techniqueWeeks?.find(p => p.monday === monday)
  return {
    week, through, attendance, days, summary: trainingSummary(rows, monday, through),
    extra: rows.length - attendance.logged,
    practice: plan && { focus: plan.focus, ...drillProgress(plan, rows, today) },
    tags, recovery: recoveryAverages(data.recovery ?? [], monday, through),
    reflected: data.journal?.some(e => e.kind === 'reflection' && e.date === monday) ?? false,
  }
}
