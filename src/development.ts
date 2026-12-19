import { canonicalTags, CURRICULUM_GROUPS, groupOfTag } from './curriculum'
import { addDays } from './dates'
import type { AppData, Competition } from './types'

export function development(data: AppData, today: string) {
  const sessions = data.sessions.filter(s => !s.deleted && s.date <= today)
  const events = data.competitions.filter(c => !c.deleted && c.date <= today)
  const tags = canonicalTags([...data.tagList, ...sessions.flatMap(s => s.tags), ...events.flatMap(c => c.tags)])
  const rows = tags.map(tag => ({
    tag, group: groupOfTag(tag), total: 0, recent: 0, previous: 0, last: '', events: 0,
  }))
  const index = new Map(rows.map(r => [r.tag.toLowerCase(), r]))
  const groups = CURRICULUM_GROUPS.map(g => ({ ...g, total: 0, recent: 0 }))
  const start = addDays(today, -29)
  const prior = addDays(start, -30)
  for (const s of sessions) {
    const seen = new Set<string>()
    for (const tag of canonicalTags(s.tags)) {
      const row = index.get(tag.toLowerCase())!
      seen.add(row.group)
      row.total++
      if (s.date > row.last) row.last = s.date
      if (s.date >= start) row.recent++
      else if (s.date >= prior) row.previous++
    }
    for (const g of groups) {
      if (!seen.has(g.id)) continue
      g.total++
      if (s.date >= start) g.recent++
    }
  }
  for (const c of events) {
    for (const tag of canonicalTags(c.tags)) index.get(tag.toLowerCase())!.events++
  }
  rows.sort((a, b) => b.total - a.total || a.tag.localeCompare(b.tag))
  return { rows, groups }
}

// Count a word once per event so a single long note cannot create a pattern.
const common = new Set('the and for from that this with when while into after before was were had have did didn not could would should too very more less than but my his her their them they just got get well worked need work much'.split(' '))
function repeated(notes: string[]) {
  const counts = new Map<string, number>()
  for (const note of notes) {
    for (const word of new Set(note.toLowerCase().match(/\p{L}{3,}/gu))) {
      if (!common.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1)
    }
  }
  return [...counts].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 6)
}

export function results(events: Competition[]) {
  const matches = events.flatMap(c => c.matches)
  const wins = matches.filter(m => m.outcome === 'win')
  const losses = matches.filter(m => m.outcome === 'loss').length
  const submissions = wins.filter(m => m.submission.trim()).length
  const n = matches.length
  const scored = matches.reduce((sum, m) => sum + m.myPoints, 0)
  const conceded = matches.reduce((sum, m) => sum + m.theirPoints, 0)
  const medals = { gold: 0, silver: 0, bronze: 0 }
  for (const c of events) if (c.placement !== 'none') medals[c.placement]++
  return {
    n, wins: wins.length, losses, draws: n - wins.length - losses, submissions, medals,
    winRate: n ? wins.length / n : null,
    subRate: wins.length ? submissions / wins.length : null,
    scored: n ? scored / n : null, conceded: n ? conceded / n : null,
    differential: n ? (scored - conceded) / n : null,
    strengths: repeated(events.map(c => c.workedWell)),
    challenges: repeated(events.map(c => c.didntWork)),
  }
}
