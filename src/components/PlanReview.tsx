import { useState } from 'react'
import { addDays, fmtShort } from '../dates'
import { adherence, plannedSessions, reschedule, type PlanEntry } from '../planning'
import { uid } from '../store'
import type { AppData, TrainingPlan } from '../types'
import { Chip } from './Chip'

interface Props {
  data: AppData
  today: string
  week: PlanEntry[]
  move: (date: string) => void
  review: (entry: PlanEntry) => void
}

export function PlanReview({ data, today, week, move, review }: Props) {
  const [range, select] = useState(0)
  const [open, expand] = useState(false)
  const all = plannedSessions(data, today)
  if (!all.length) return null
  const from = addDays(today, 1 - range)
  const rows = range ? all.filter(p => p.slot.date >= from && p.slot.date <= today) : week
  const { logged, missed, due, rate } = adherence(rows)
  const previous = range ? adherence(all.filter(p => p.slot.date >= addDays(from, -range) && p.slot.date < from)) : null
  const missedRows = rows.filter(p => p.missed).reverse()
  return <section className="card analytics report adherence">
    <div className="kicker">Schedule adherence</div>
    <div className="chips" role="group" aria-label="Adherence period">
      {[0, 28, 84].map(n => <Chip key={n} on={range === n} onClick={() => { select(n); expand(false) }}>
        {n ? n + ' days' : 'Selected week'}
      </Chip>)}
    </div>
    <div className="trend-heading" aria-live="polite">
      {due ? logged + ' of ' + due + ' attended' : 'No completed or missed plans'}
      <span>{rate === null ? '—' : rate + '%'}</span>
    </div>
    {previous && <p className="analysis-caption">{fmtShort(from)} – {fmtShort(today)} · Previous {range} days
      {' '}{previous.rate === null ? '—' : previous.rate + '%'}</p>}
    <p className="analysis-caption">Only matching logs count toward adherence. Unmatched plans become missed the next day. Extra sessions count toward your weekly target.</p>
    {missed > 0 && <button className="log-link" aria-expanded={open} onClick={() => expand(!open)}>
      {open ? 'Hide missed sessions' : 'Review missed sessions'} ({missed})
    </button>}
    {open && missedRows.map(p => <div className="report-row" key={p.slot.id}>
      <div>{p.slot.date} · {p.slot.time} · {p.slot.title} · {p.slot.gi ? 'Gi' : 'No-Gi'}</div>
      <div className="analysis-line">
        <button className="log-link" onClick={() => { move(p.slot.date); select(0); expand(false) }}>View week</button>
        {p.makeup
          ? <button className="log-link" onClick={() => { move(p.makeup!.date); select(0); expand(false) }}>Make-up · {fmtShort(p.makeup.date)}</button>
          : <button className="log-link" onClick={() => review(p)}>Schedule make-up</button>}
      </div>
    </div>)}
  </section>
}

interface MoveProps {
  entry: PlanEntry
  data: AppData
  today: string
  cancel: () => void
  save: (plan: TrainingPlan, date: string) => void
}

export function MoveSession({ entry, data, today, cancel, save }: MoveProps) {
  const { slot } = entry
  const [date, setDate] = useState(entry.missed ? addDays(today, 1) : slot.date)
  const [time, setTime] = useState(slot.time)
  const [error, warn] = useState(false)
  const current = plannedSessions(data, today).find(p => p.slot.id === slot.id)
  const stale = !current || current.logged || current.makeup || current.missed !== entry.missed ||
    JSON.stringify(current.slot) !== JSON.stringify(slot)
  return <form className="card analytics report planner" onSubmit={e => {
    e.preventDefault()
    if (stale) return
    const plan = reschedule(data, slot, date, time, today, uid)
    if (!plan) return warn(true)
    save(plan, date)
  }}>
    <div className="kicker">{entry.missed ? 'Schedule make-up' : 'Reschedule session'}</div>
    <div className="report-row">{slot.title} · {slot.gi ? 'Gi' : 'No-Gi'} · {slot.durationMin} min</div>
    <p className="analysis-caption">Original date · {slot.date} at {slot.time}</p>
    <p className="analysis-caption">{entry.missed
      ? 'The missed date stays in your history. The make-up counts separately on its own date.'
      : 'Only this occurrence will move. The other dates and your weekly targets stay unchanged.'}</p>
    <label>New date<input className="input" type="date" min={today} required value={date}
      onChange={e => { setDate(e.target.value); warn(false) }} /></label>
    <div className="analysis-line">
      <button type="button" className="log-link" onClick={() => { setDate(addDays(today, 1)); warn(false) }}>Tomorrow</button>
      <button type="button" className="log-link" onClick={() => { setDate(addDays(date || today, 7)); warn(false) }}>+7 days</button>
    </div>
    <label>New time<input className="input" type="time" required value={time}
      onChange={e => { setTime(e.target.value); warn(false) }} /></label>
    {stale && <p role="alert">The original session changed. Cancel and reopen it.</p>}
    {error && <p role="alert">Choose a different start time without another plan or training log.</p>}
    <button className="save-btn" disabled={!!stale}>{entry.missed ? 'Save make-up' : 'Save new time'}</button>
    <button className="log-link" type="button" onClick={cancel}>Cancel</button>
  </form>
}
