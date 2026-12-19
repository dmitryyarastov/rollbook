import { addDays, mondayOf, parseIso, toIso } from './dates'
import type { AppData, PlannedSession, TrainingPlan } from './types'

export const emptyPlan: TrainingPlan = { slots: [], targets: {} }
export const repeatLimit = 12
const validDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toIso(parseIso(s)) === s
const start = (s: PlannedSession) => s.date + 'T' + s.time

/** Rebuild in a stable order for settings comparisons after a JSONB round trip. */
export function readPlan(value: unknown): TrainingPlan | null {
  const p = value as Partial<TrainingPlan> | null
  if (!p || !Array.isArray(p.slots) || !p.targets || typeof p.targets !== 'object' || Array.isArray(p.targets)) return null
  const targets: Record<string, number> = {}
  for (const day of Object.keys(p.targets).sort()) {
    const n = p.targets[day]
    if (!validDate(day) || mondayOf(day) !== day || !Number.isSafeInteger(n) || n < 0 || n > 999999) return null
    targets[day] = n
  }
  const ids = new Set<string>(), starts = new Set<string>()
  const slots: PlannedSession[] = []
  const linked = new Set<string>()
  for (const s of p.slots) {
    if (!s || typeof s.id !== 'string' || !s.id.trim() || ids.has(s.id) ||
      !validDate(s.date) || typeof s.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ||
      starts.has(start(s)) || typeof s.gi !== 'boolean' || typeof s.title !== 'string' ||
      !s.title.trim() || s.title.length > 80 || !Number.isInteger(s.durationMin) ||
      s.durationMin < 15 || s.durationMin > 600) return null
    if (s.makeupFor !== undefined) {
      if (typeof s.makeupFor !== 'string' || linked.has(s.makeupFor)) return null
      linked.add(s.makeupFor)
    }
    ids.add(s.id)
    starts.add(start(s))
    slots.push({ id: s.id, date: s.date, time: s.time, gi: s.gi, durationMin: s.durationMin, title: s.title.trim(),
      ...(s.makeupFor !== undefined && { makeupFor: s.makeupFor }) })
  }
  const dates = new Map(slots.map(s => [s.id, s.date]))
  for (const s of slots) {
    if (s.makeupFor !== undefined && (!dates.has(s.makeupFor) || dates.get(s.makeupFor)! >= s.date)) return null
  }
  return { slots: slots.sort((a, b) => start(a).localeCompare(start(b))), targets }
}

export function schedule(plan: TrainingPlan, draft: PlannedSession, weeks: number, uid: () => string) {
  if (!validDate(draft.date) || !Number.isInteger(weeks) || weeks < 1 || weeks > repeatLimit) return null
  if (draft.id && (weeks !== 1 || !plan.slots.some(s => s.id === draft.id))) return null
  const slots = plan.slots.filter(s => s.id !== draft.id)
  for (let i = 0; i < weeks; i++) {
    slots.push({ ...draft, id: draft.id || uid(), date: addDays(draft.date, i * 7) })
  }
  return readPlan({ slots, targets: plan.targets })
}

/** A plan is never an attendance record. Match to a visible log by its local start and format. */
export function plannedSessions(data: AppData, today: string) {
  const slots = data.settings.planner?.slots ?? []
  if (!slots.length) return []
  const logged = new Set(data.sessions.filter(s => !s.deleted && s.date <= today && s.time)
    .map(s => s.date + 'T' + s.time + '/' + s.gi))
  const byId = new Map(slots.map(s => [s.id, s]))
  const replacements = new Map(slots.filter(s => s.makeupFor).map(s => [s.makeupFor, s]))
  return slots.map(slot => {
    const matched = logged.has(start(slot) + '/' + slot.gi)
    return { slot, logged: matched, missed: !matched && slot.date < today,
      original: slot.makeupFor ? byId.get(slot.makeupFor) : undefined, makeup: replacements.get(slot.id) }
  })
}

export function weekPlan(data: AppData, day: string, today: string) {
  const monday = mondayOf(day), sunday = addDays(monday, 6)
  const within = (date: string) => date >= monday && date <= sunday
  const slots = plannedSessions(data, today).filter(p => within(p.slot.date))
  const done = data.sessions.filter(s => !s.deleted && s.date <= today && within(s.date)).length
  const pending = slots.filter(p => !p.logged && p.slot.date >= today).length
  const override = data.settings.planner?.targets[monday]
  const target = override ?? data.settings.weeklyGoal
  return { monday, sunday, slots, done, pending, target, override,
    left: Math.max(0, target - done), unscheduled: Math.max(0, target - done - pending) }
}

export type PlanEntry = ReturnType<typeof plannedSessions>[number]

/** Count only resolved dates. Today's unmatched slots remain open until the next local day. */
export function adherence(rows: PlanEntry[]) {
  const logged = rows.filter(p => p.logged).length
  const missed = rows.filter(p => p.missed).length
  const due = logged + missed
  return { logged, missed, due, rate: due ? Math.round(100 * logged / due) : null }
}

export function reschedule(data: AppData, original: PlannedSession, date: string, time: string, today: string, uid: () => string) {
  const plan = data.settings.planner
  const row = plannedSessions(data, today).find(p => p.slot.id === original.id)
  if (!plan || !row || row.logged || row.makeup || date < today ||
    JSON.stringify(row.slot) !== JSON.stringify(original) || (date === original.date && time === original.time)) return null
  if (data.sessions.some(s => !s.deleted && s.date === date && s.time === time)) return null
  const next = { ...original, date, time }
  if (row.missed) return schedule(plan, { ...next, id: '', makeupFor: original.id }, 1, uid)
  return schedule(plan, next, 1, uid)
}

export function removeSlot(plan: TrainingPlan, id: string): TrainingPlan {
  const slots = plan.slots.filter(s => s.id !== id).map(s => {
    if (s.makeupFor !== id) return s
    const independent = { ...s }
    delete independent.makeupFor
    return independent
  })
  return { ...plan, slots }
}
