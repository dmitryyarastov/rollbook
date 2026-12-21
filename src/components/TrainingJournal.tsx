import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { useState } from 'react'
import { addDays, fmtShort, mondayOf } from '../dates'
import { searchJournal, validJournal } from '../journal'
import { uid } from '../store'
import { timeLabel, trainingSummary } from '../training'
import type { JournalEntry, Session } from '../types'
import { Chip } from './Chip'

export interface JournalProps {
  initialWeek?: string
  today: string
  sessions: Session[]
  journal: JournalEntry[]
  onJournal: (entries: JournalEntry[]) => void
}

const weekLabel = (day: string) => {
  const end = addDays(day, 6)
  return fmtShort(day) + ' – ' + fmtShort(end) + ', ' + end.slice(0, 4)
}

function Editor({ entry, today, save, close }: {
  entry: JournalEntry
  today: string
  save: (entry: JournalEntry) => void
  close: () => void
}) {
  const [draft, set] = useState(entry)
  return <form className="card analytics report" onSubmit={event => {
    event.preventDefault()
    save({ ...draft, body: draft.body.trim(), next: draft.next.trim() })
  }}>
    <div className="kicker">{draft.kind === 'reflection' ? weekLabel(draft.date) : 'Coaching feedback'}</div>
    {draft.kind === 'feedback' && <>
      <label>Feedback date<input className="input" type="date" required max={today} value={draft.date}
        onChange={e => set({ ...draft, date: e.target.value })} /></label>
      <label>Coach<input className="input" value={draft.coach} placeholder="Optional"
        onChange={e => set({ ...draft, coach: e.target.value })} /></label>
      <label>Technique<input className="input" value={draft.tag} placeholder="Optional"
        onChange={e => set({ ...draft, tag: e.target.value })} /></label>
    </>}
    <label>{draft.kind === 'reflection' ? 'What went well?' : 'Feedback'}
      <textarea className="input input--area" rows={3} required value={draft.body}
        onChange={e => set({ ...draft, body: e.target.value })} /></label>
    {draft.kind === 'reflection' && <label>What was difficult?
      <textarea className="input input--area" rows={2} value={draft.challenge}
        onChange={e => set({ ...draft, challenge: e.target.value })} /></label>}
    <label>{draft.kind === 'reflection' ? 'Focus for next week' : 'What to try next'}
      <textarea className="input input--area" rows={2} value={draft.next}
        onChange={e => set({ ...draft, next: e.target.value })} /></label>
    <button className="save-btn" disabled={!validJournal([draft]) || draft.date > today}>
      {draft.kind === 'reflection' ? 'Save reflection' : 'Save feedback'}</button>
    <button type="button" className="log-link" onClick={() => {
      if (draft === entry || window.confirm('Discard unsaved changes?')) close()
    }}>Cancel</button>
  </form>
}

export function TrainingJournal({ journal, today, sessions, onJournal, initialWeek }: JournalProps) {
  const current = mondayOf(today)
  const [week, select] = useState(initialWeek ?? current)
  const [editing, edit] = useState<JournalEntry>()
  const [query, search] = useState('')
  const [filter, choose] = useState('All')
  const [weekly, limit] = useState(!!initialWeek)
  const end = week === current ? today : addDays(week, 6)
  const totals = trainingSummary(sessions, week, end)
  const reflection = (date: string) => journal.find(e => e.kind === 'reflection' && e.date === date)
  const existing = reflection(week)
  const focus = reflection(addDays(week, -7))?.next
  const results = searchJournal(journal, query).filter(e =>
    (!weekly || mondayOf(e.date) === week) &&
    (filter === 'All' || (e.kind === 'reflection' ? filter === 'Reflections' :
      filter === 'Feedback' || (filter === 'To try' && !e.applied))))

  function save(entry: JournalEntry) {
    onJournal([entry, ...journal.filter(e => e.id !== entry.id)])
    select(mondayOf(entry.date))
    search('')
    choose('All')
    limit(true)
    edit(undefined)
  }

  return <section className="journal" aria-label="Training journal">
    <p className="analysis-caption">Saved in this browser only. Export JSON from Home to back up your journal.</p>
    {editing ? <Editor entry={editing} today={today} save={save} close={() => edit(undefined)} /> : <>
      <div className="card analytics report">
        <div className="calendar-heading">
          <button aria-label="Previous journal week" onClick={() => select(addDays(week, -7))}><CaretLeft size={18} /></button>
          <h2>{weekLabel(week)}</h2>
          <button aria-label="Next journal week" disabled={week >= current}
            onClick={() => select(addDays(week, 7))}><CaretRight size={18} /></button>
        </div>
        <p className="analysis-caption">{totals.sessions} sessions · {totals.rounds} rounds
          {!!totals.timed && ' · ' + timeLabel(totals.minutes) + ' recorded'}</p>
        {focus && <p>Last week’s focus · {focus}</p>}
        <button className="save-btn" onClick={() => edit(existing ?? {
          id: uid(), kind: 'reflection', date: week, body: '', challenge: '', next: '',
        })}>{existing ? 'Edit reflection' : 'Reflect on this week'}</button>
        <div className="analysis-line">
          <button className="log-link" onClick={() => edit({
            id: uid(), kind: 'feedback', date: end, body: '', coach: '', tag: '', next: '', applied: false,
          })}>Add coaching feedback</button>
          {week !== current && <button className="log-link" onClick={() => select(current)}>This week</button>}
        </div>
      </div>
      <div className="report">
        <label>Search journal<input className="input" type="search" placeholder="Coach, technique or words"
          value={query} onChange={e => search(e.target.value)} /></label>
        <div className="chips">
          {['All', 'Feedback', 'To try', 'Reflections'].map(f =>
            <Chip key={f} on={filter === f} onClick={() => choose(f)}>{f}</Chip>)}
        </div>
        <label><input type="checkbox" checked={weekly} onChange={e => limit(e.target.checked)} /> Selected week only</label>
        <p className="analysis-caption" role="status">{results.length} {results.length === 1 ? 'entry' : 'entries'}
          {weekly ? ' this week' : ' across all weeks'}</p>
      </div>
      {results.map(e => <article className="card analytics report" key={e.id}>
        <div className="kicker">{e.kind === 'reflection' ? 'Reflection · ' + weekLabel(e.date) :
          (e.applied ? 'Applied' : 'To try') + ' · ' + e.date}</div>
        {e.kind === 'feedback' && <strong>{[e.coach, e.tag].filter(Boolean).join(' · ')}</strong>}
        <p>{e.body}</p>
        {e.kind === 'reflection' && e.challenge && <p>Challenge · {e.challenge}</p>}
        {e.next && <p>{e.kind === 'reflection' ? 'Next week' : 'Next step'} · {e.next}</p>}
        <div className="analysis-line">
          {e.kind === 'feedback' && <button className="log-link" onClick={() =>
            onJournal(journal.map(row => row.id === e.id ? { ...e, applied: !e.applied } : row))}>
            {e.applied ? 'Mark to try' : 'Mark applied'}</button>}
          <button className="log-link" onClick={() => edit(e)}>Edit</button>
          <button className="log-link" onClick={() => {
            if (window.confirm('Delete this journal entry?')) onJournal(journal.filter(row => row.id !== e.id))
          }}>Delete</button>
        </div>
      </article>)}
    </>}
  </section>
}
