import { plannedSessions } from './planning'
import { calendarMonth } from './training'
import type { AppData } from './types'

export const views = ['All activity', 'Sessions', 'Training plans', 'Competitions', 'Recovery'] as const
export type CalendarView = typeof views[number]

/** Join by local date only. A planned event never substitutes for a result. */
export function calendarAgenda(data: AppData, month: string, today: string, view: CalendarView) {
  const all = view === 'All activity'
  const sessions = all || view === 'Sessions'
  const competitions = all || view === 'Competitions'
  const training = calendarMonth(sessions ? data.sessions : [], competitions ? data.competitions : [], month, today)
  // Match against the complete history even if the filter hides the session rows.
  const slots = all || view === 'Training plans' ? plannedSessions(data, today) : []
  const events = competitions ? data.eventPlans ?? [] : []
  const recovery = all || view === 'Recovery' ? data.recovery ?? [] : []
  const days = training.days.map(day => {
    const plans = slots.filter(p => p.slot.date === day.date).sort((a, b) => a.slot.time.localeCompare(b.slot.time))
    const prep = events.filter(p => p.date === day.date)
    const check = day.date <= today ? recovery.find(e => e.date === day.date) : undefined
    const logged = plans.filter(p => p.logged).length
    const missed = plans.filter(p => p.missed).length
    return {
      ...day, plans, prep, check, logged, missed, scheduled: plans.length - logged - missed,
      hasActivity: !!(day.entries.length || plans.length || prep.length || check),
    }
  })
  const agenda = days.filter(d => d.hasActivity)
  const counts = {
    trainingDays: training.activeDays, results: training.events,
    eventPlans: agenda.reduce((n, d) => n + d.prep.length, 0),
    scheduled: agenda.reduce((n, d) => n + d.scheduled, 0),
    missed: agenda.reduce((n, d) => n + d.missed, 0),
    logged: agenda.reduce((n, d) => n + d.logged, 0),
    checkIns: agenda.filter(d => d.check).length,
  }
  return { days, agenda, counts, summary: training.summary, leading: training.leading }
}

export type CalendarDay = ReturnType<typeof calendarAgenda>['days'][number]
