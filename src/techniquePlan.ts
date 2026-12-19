import { canonicalTag } from './curriculum'
import { addDays, mondayOf, parseIso, toIso } from './dates'
import type { DrillTarget, Session, TechniqueWeek } from './types'

const validDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && toIso(parseIso(value)) === value
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 999999
const key = (tag: string) => canonicalTag(tag).toLowerCase()

/** Check the complete value before accepting a backup or remote settings row. */
export function readWeeks(value: unknown): TechniqueWeek[] | null {
  if (!Array.isArray(value)) return null
  const weeks: TechniqueWeek[] = []
  const dates = new Set<string>()
  for (const w of value) {
    if (!w || !validDay(w.monday) || mondayOf(w.monday) !== w.monday || dates.has(w.monday) ||
      typeof w.focus !== 'string' || !w.focus.trim() || w.focus.length > 160 ||
      typeof w.worked !== 'string' || typeof w.next !== 'string' ||
      !Array.isArray(w.drills) || !w.drills.length) return null
    dates.add(w.monday)
    const tags = new Set<string>()
    const drills: DrillTarget[] = []
    for (const d of w.drills) {
      if (!d || typeof d.tag !== 'string' || !d.tag.trim() || tags.has(key(d.tag)) || !count(d.target) ||
        !d.reps || typeof d.reps !== 'object' || Array.isArray(d.reps)) return null
      tags.add(key(d.tag))
      const reps: Record<string, number> = {}
      for (const day of Object.keys(d.reps).sort()) {
        if (!validDay(day) || mondayOf(day) !== w.monday || !count(d.reps[day])) return null
        reps[day] = d.reps[day]
      }
      drills.push({ tag: canonicalTag(d.tag), target: d.target, reps })
    }
    weeks.push({ monday: w.monday, focus: w.focus.trim(), drills, worked: w.worked, next: w.next })
  }
  return weeks.sort((a, b) => b.monday.localeCompare(a.monday))
}

export function copyWeek(source: TechniqueWeek, monday: string): TechniqueWeek {
  return { monday, focus: source.focus, drills: source.drills.map(d => ({ ...d, reps: {} })), worked: '', next: '' }
}

export function drillProgress(week: TechniqueWeek, sessions: Session[], today: string, prior?: TechniqueWeek) {
  const end = addDays(week.monday, 6)
  const rows = sessions.filter(s => !s.deleted && s.date >= week.monday && s.date <= end && s.date <= today)
  const sum = (d: DrillTarget) => Object.entries(d.reps).reduce((n, [date, value]) => n + (date <= today ? value : 0), 0)
  const drills = week.drills.map(d => {
    const previous = prior?.drills.find(p => key(p.tag) === key(d.tag))
    const done = sum(d)
    return { ...d, done, last: previous ? sum(previous) : null,
      sessions: rows.filter(s => s.tags.some(t => key(t) === key(d.tag))).length,
      left: Math.max(0, d.target - done), percent: Math.min(100, Math.floor(100 * done / d.target)) }
  })
  return { drills, met: drills.filter(d => !d.left).length, total: drills.reduce((n, d) => n + d.done, 0),
    days: new Set(drills.flatMap(d => Object.keys(d.reps).filter(date => date <= today))).size }
}
