import { canonicalTag } from './curriculum'
import { mondayOf, parseIso, toIso } from './dates'
import type { JournalEntry } from './types'

export function validJournal(entries: JournalEntry[]) {
  const ids = new Set<string>()
  const weeks = new Set<string>()
  return Array.isArray(entries) && entries.every(e => {
    if (!e || typeof e.id !== 'string' || !e.id.trim() || ids.has(e.id)) return false
    ids.add(e.id)
    if (typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
        toIso(parseIso(e.date)) !== e.date || typeof e.body !== 'string' ||
        !e.body.trim() || typeof e.next !== 'string') return false
    if (e.kind === 'feedback') return typeof e.coach === 'string' &&
      typeof e.tag === 'string' && typeof e.applied === 'boolean'
    if (e.kind !== 'reflection' || typeof e.challenge !== 'string' ||
        mondayOf(e.date) !== e.date || weeks.has(e.date)) return false
    weeks.add(e.date)
    return true
  })
}

export function restoreJournal(current: JournalEntry[], backup: JournalEntry[]) {
  const ids = new Set(current.map(e => e.id))
  const weeks = new Set(current.filter(e => e.kind === 'reflection').map(e => e.date))
  return current.concat(backup.filter(e => !ids.has(e.id) &&
    (e.kind === 'feedback' || !weeks.has(e.date))))
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function searchJournal(entries: JournalEntry[], query: string) {
  const words = fold(query.trim()).split(/\s+/)
  return entries.filter(e => {
    const details = e.kind === 'reflection' ? e.challenge : [e.coach, e.tag, canonicalTag(e.tag)].join(' ')
    const haystack = fold([e.date, e.body, e.next, details].join(' '))
    return words.every(word => haystack.includes(word))
  }).sort((a, b) => b.date.localeCompare(a.date))
}
