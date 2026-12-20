import { daysBetween, parseIso, toIso } from './dates'
import type { EventPlan } from './types'

const starter = ['Confirm registration and division', 'Check rules and weigh-in time',
  'Review game plan with coach', 'Pack uniform, belt and ID', 'Confirm travel and check-in']

export function newPlan(id: string, date: string, source?: EventPlan): EventPlan {
  return {
    name: '', location: '', division: '', opening: '', top: '', bottom: '', fallback: '',
    ...source, id, date,
    checklist: (source ? source.checklist.map(item => item.label) : starter)
      .map(label => ({ label, done: false })),
  }
}

export function validPlans(plans: EventPlan[]) {
  const ids = new Set<string>()
  return Array.isArray(plans) && plans.every(p => {
    if (!p || typeof p.id !== 'string' || !p.id.trim() || ids.has(p.id)) return false
    ids.add(p.id)
    return typeof p.name === 'string' && !!p.name.trim() &&
      typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && toIso(parseIso(p.date)) === p.date &&
      [p.location, p.division, p.opening, p.top, p.bottom, p.fallback].every(v => typeof v === 'string') &&
      Array.isArray(p.checklist) && p.checklist.every(item => item && typeof item.label === 'string' &&
        !!item.label.trim() && typeof item.done === 'boolean')
  })
}

export function countdown(date: string, today: string) {
  const days = daysBetween(today, date)
  if (!days) return 'Event day'
  if (days === 1) return 'Tomorrow'
  if (days < 0) return -days === 1 ? 'Yesterday' : -days + ' days ago'
  return days + ' days to go'
}

export function orderedPlans(plans: EventPlan[], today: string, past: boolean) {
  return plans.filter(p => (p.date < today) === past)
    .sort((a, b) => (past ? -1 : 1) * a.date.localeCompare(b.date))
}
