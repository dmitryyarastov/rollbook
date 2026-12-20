import { validRecovery } from './recovery'
import { validPlans } from './eventPlans'
import { validJournal } from './journal'
import { readWeeks } from './techniquePlan'
import { readPlan } from './planning'
import { MAX_POINTS, MAX_ROUNDS } from './limits'
import { readGoals } from './goals'
import { isValidRank } from './belts'
import { parseIso, toIso } from './dates'
import { SPEC_FORMATS } from './specific'
import type { AppData } from './types'

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid Rollbook history')
}

const count = (v: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= 0 && v <= max
const stamp = (v: number) => count(v, 8640000000000000)
const strings = (v: unknown) => Array.isArray(v) && v.every(t => typeof t === 'string')

// Reject the whole snapshot before normalization can silently drop records.
// Fields added since v1 may be absent. The store supplies the legacy defaults.
export function validateHistory(d: AppData) {
  check(d && Array.isArray(d.sessions))
  if (d.recovery !== undefined) check(validRecovery(d.recovery))
  if (d.eventPlans !== undefined) check(validPlans(d.eventPlans))
  if (d.journal !== undefined) check(validJournal(d.journal))
  for (const rows of [d.sessions, d.competitions, d.promotions]) {
    if (rows === undefined) continue
    check(Array.isArray(rows))
    const ids = new Set<string>()
    for (const r of rows) {
      check(r && typeof r.id === 'string' && r.id.trim() && !ids.has(r.id))
      ids.add(r.id)
      check(typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && toIso(parseIso(r.date)) === r.date)
      check(stamp(r.createdAt) && (r.updatedAt === undefined || stamp(r.updatedAt)))
    }
  }
  for (const r of [...d.sessions, ...(d.competitions ?? [])]) {
    if (r.visibilityAt !== undefined) check(stamp(r.visibilityAt))
    if (r.deleted !== undefined) check(typeof r.deleted === 'boolean' && (!r.deleted || r.visibilityAt))
  }
  for (const s of d.sessions) {
    check(s.notes === undefined || typeof s.notes === 'string')
    check(typeof s.title === 'string' && typeof s.gi === 'boolean' && strings(s.tags))
    check([4, 5, 6, 8].includes(s.roundMin) && count(s.rolls, MAX_ROUNDS) && count(s.subsFor) && count(s.subsAgainst))
    check(s.specific === undefined || count(s.specific, MAX_ROUNDS))
    for (const { key } of SPEC_FORMATS) check(s[key] === undefined || count(s[key], MAX_ROUNDS))
    check(s.durationMin == null || (count(s.durationMin, 600) && s.durationMin > 0))
    check(s.intensity == null || [1, 2, 3, 4, 5].includes(s.intensity))
    check(s.time == null || (typeof s.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)))
  }
  for (const c of d.competitions ?? []) {
    check(stamp(c.updatedAt) && typeof c.title === 'string' && typeof c.gi === 'boolean')
    check(count(c.cardio, 5) && typeof c.workedWell === 'string' && typeof c.didntWork === 'string')
    check(c.placement === undefined || ['none', 'gold', 'silver', 'bronze'].includes(c.placement))
    check((c.tags === undefined || strings(c.tags)) && Array.isArray(c.matches))
    for (const m of c.matches) {
      check(m && ['win', 'loss', 'draw'].includes(m.outcome) && typeof m.submission === 'string')
      check(count(m.myPoints, MAX_POINTS) && count(m.theirPoints, MAX_POINTS))
    }
  }
  for (const p of d.promotions ?? []) check(stamp(p.updatedAt) && isValidRank(p))
  check(d.tagList === undefined || strings(d.tagList))
  check(d.stateUpdatedAt === undefined || stamp(d.stateUpdatedAt))
  if (d.focus !== undefined) check(typeof d.focus.title === 'string' && typeof d.focus.tag === 'string')
  if (d.settings !== undefined) {
    check(typeof d.settings === 'object' && d.settings !== null && !Array.isArray(d.settings))
    if (d.settings.techniqueWeeks !== undefined) check(readWeeks(d.settings.techniqueWeeks))
    if (d.settings.planner !== undefined) check(readPlan(d.settings.planner))
    if (d.settings.trainingGoals !== undefined) check(readGoals(d.settings.trainingGoals))
    check(d.settings.weeklyGoal === undefined || (count(d.settings.weeklyGoal) && d.settings.weeklyGoal > 0))
    check(d.settings.showMilestones === undefined || typeof d.settings.showMilestones === 'boolean')
  }
}
