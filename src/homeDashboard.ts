import { orderedPlans } from './eventPlans'
import { weekPlan } from './planning'
import type { AppData } from './types'

/** Planner's one-week override never changes the standing streak goal. */
export function homeDashboard(data: AppData, today: string) {
  const week = weekPlan(data, today, today)
  const classes = week.slots.filter(p => p.slot.date === today)
    .sort((a, b) => a.slot.time.localeCompare(b.slot.time))
  const next = data.settings.planner?.slots.filter(s => s.date > today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))[0]
  const events = orderedPlans(data.eventPlans ?? [], today, false)
  return {
    week, classes, next,
    percent: week.target ? Math.min(100, Math.round(100 * week.done / week.target)) : null,
    upcoming: events.slice(0, 2).map(plan => ({
      id: plan.id, name: plan.name, date: plan.date, division: plan.division,
      done: plan.checklist.filter(item => item.done).length, tasks: plan.checklist.length,
    })),
    eventCount: events.length,
  }
}
