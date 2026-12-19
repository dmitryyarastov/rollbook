import { useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { addDays, fmtShort, fmtToday, mondayOf } from '../dates'
import { MoveSession, PlanReview } from './PlanReview'
import { emptyPlan, readPlan, removeSlot, repeatLimit, schedule, weekPlan, type PlanEntry } from '../planning'
import { uid } from '../store'
import type { AppData, PlannedSession, TrainingPlan } from '../types'

export interface PlanActions {
  onPlan: (plan: TrainingPlan) => void
  onLogPlan: (slot: PlannedSession) => void
}

interface Props extends PlanActions {
  data: AppData
  today: string
  day: string
  choose: (day: string) => void
}

export function Planner({ data, today, day, choose, onPlan, onLogPlan }: Props) {
  const plan = data.settings.planner ?? emptyPlan
  const week = weekPlan(data, day, today)
  const [moving, review] = useState<PlanEntry>()
  const [draft, edit] = useState<PlannedSession>()
  const [original, remember] = useState<PlannedSession>()
  const [weeks, repeat] = useState(1)
  const [target, setTarget] = useState<string>()
  const [error, warn] = useState('')
  const current = week.monday === mondayOf(today)

  function begin(slot?: PlannedSession) {
    setTarget(undefined)
    remember(slot)
    edit(slot ?? { id: '', date: day, time: '19:30', gi: true, durationMin: 60, title: 'Training' })
    repeat(1)
    warn('')
  }

  if (moving) return <MoveSession entry={moving} data={data} today={today}
    cancel={() => review(undefined)} save={(next, date) => {
      onPlan(next)
      choose(date)
      setTarget(undefined)
      review(undefined)
    }} />

  if (draft) {
    const changed = original && JSON.stringify(original) !== JSON.stringify(plan.slots.find(s => s.id === original.id))
    return <form className="card analytics report planner" onSubmit={e => {
      e.preventDefault()
      if (changed) return
      if (original && original.date < today && draft.date !== original.date && draft.date >= today) {
        return warn('Use Reschedule to make up a past session and keep its original date.')
      }
      const next = schedule(plan, draft, weeks, uid)
      if (!next) return warn('Check the class name and dates. Use a free start time for every date and keep make-ups after the original date.')
      onPlan(next)
      choose(draft.date)
      edit(undefined)
    }}>
      <div className="kicker">{draft.id ? 'Edit scheduled session' : 'Schedule a session'}</div>
      <label>Class name
        <input className="input" required maxLength={80} value={draft.title}
          onChange={e => edit({ ...draft, title: e.target.value })} />
      </label>
      <label>Session date
        <input type="date" className="input" required value={draft.date}
          onChange={e => edit({ ...draft, date: e.target.value })} />
      </label>
      <div className="plan-pair">
        <label>Start time
          <input type="time" className="input" required value={draft.time}
            onChange={e => edit({ ...draft, time: e.target.value })} />
        </label>
        <label>Minutes
          <input type="number" inputMode="numeric" min="15" max="600" required className="input"
            value={draft.durationMin || ''} onChange={e => edit({ ...draft, durationMin: Number(e.target.value) })} />
        </label>
      </div>
      <label>Format
        <select className="input" value={draft.gi ? 'Gi' : 'No-Gi'}
          onChange={e => edit({ ...draft, gi: e.target.value === 'Gi' })}>
          <option>Gi</option><option>No-Gi</option>
        </select>
      </label>
      {!draft.id && <label>Repeat
        <select className="input" value={weeks} onChange={e => repeat(Number(e.target.value))}>
          {Array.from({ length: repeatLimit }, (_, i) =>
            <option key={i} value={i + 1}>{i ? 'Weekly · ' + (i + 1) + ' sessions' : 'Once'}</option>)}
        </select>
      </label>}
      <p className="analysis-caption">Each date can be changed separately. Editing a plan leaves your training log intact.</p>
      {(changed || error) && <p role="alert">{changed ? 'This plan changed elsewhere. Cancel and reopen it.' : error}</p>}
      <button className="save-btn" disabled={!!changed}>Save plan</button>
      <div className="analysis-line">
        <button type="button" className="log-link" onClick={() => edit(undefined)}>Cancel</button>
        {draft.id && <button type="button" className="log-link" disabled={!!changed} onClick={() => {
          if (!confirm('Remove this scheduled session? Training logs and other dates will stay intact.')) return
          onPlan(removeSlot(plan, draft.id))
          edit(undefined)
        }}>Remove plan</button>}
      </div>
    </form>
  }

  function saveTarget(value?: number) {
    const targets = { ...plan.targets }
    if (value === undefined) delete targets[week.monday]
    else targets[week.monday] = value
    const next = readPlan({ ...plan, targets })
    if (next) { onPlan(next); setTarget(undefined) }
  }

  const move = (date: string) => { choose(date); setTarget(undefined) }
  return <>
    <section className="card analytics report planner">
      <div className="calendar-heading">
        <button aria-label="Previous week" onClick={() => move(addDays(week.monday, -7))}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{fmtShort(week.monday)} – {fmtShort(week.sunday)}, {week.sunday.slice(0, 4)}</h2>
        <button aria-label="Next week" onClick={() => move(addDays(week.monday, 7))}><CaretRight size={18} /></button>
      </div>
      <div className="analysis-line">
        <button className="log-link" onClick={() => move(today)}>This week</button>
        <button className="log-link" onClick={() => setTarget(String(week.target))}>Set target</button>
      </div>
      {target !== undefined && <form onSubmit={e => { e.preventDefault(); saveTarget(Number(target)) }}>
        <label>Sessions this week
          <input className="input" type="number" inputMode="numeric" min="0" max="999999" required
            value={target} onChange={e => setTarget(e.target.value)} />
        </label>
        <p className="analysis-caption">Use zero for a rest week. This changes only the selected week in Planner. Streaks and recurring goals stay the same.</p>
        <button className="save-btn">Save target</button>
        <div className="analysis-line">
          <button type="button" className="log-link" onClick={() => setTarget(undefined)}>Cancel</button>
          {week.override !== undefined && <button type="button" className="log-link" onClick={() => saveTarget()}>Use default</button>}
        </div>
      </form>}
      <div className="trend-heading">{week.target ? 'Sessions logged' : 'Rest week'}
        <span>{week.done}{week.target > 0 && ' / ' + week.target}</span>
      </div>
      {week.target > 0 && <div className="progress-track plan-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: Math.min(100, 100 * week.done / week.target) + '%' }} />
        <div className="plan-pending" style={{ width: 100 * Math.min(week.left, week.pending) / week.target + '%' }} />
      </div>}
      <div className="analysis-line report-row">
        <span>{week.slots.length} scheduled</span><span>{week.pending} still planned</span>
      </div>
      <p className="analysis-caption">{week.target > 0 && (week.sunday < today
        ? week.left ? week.left + ' short of target. ' : 'Target reached. '
        : !week.left ? 'Target reached. ' : week.unscheduled ? 'Schedule ' + week.unscheduled + ' more to cover your target. ' : 'Your schedule covers the target. ')}
        {week.override === undefined ? 'Using your weekly streak target.' : 'Custom target for this week.'}</p>
      <button className="save-btn" onClick={() => begin()}>Plan session</button>
    </section>
    <PlanReview key={week.monday} data={data} today={today} week={week.slots} move={move} review={review} />
    <div className="section-label label-row">{current ? 'This week' : 'Schedule'}</div>
    {!week.slots.length && <p className="analysis-caption">No sessions scheduled. Choose a date and repeat weekly if you like.</p>}
    {week.slots.map(entry => {
      const { slot, logged, missed, original: source, makeup } = entry
      return <section className="card analytics report planner" key={slot.id}>
      <div className="analysis-line"><strong>{fmtToday(slot.date)} · {slot.time}</strong>
        <span className="kicker">{logged ? 'Logged' : missed ? 'Missed' : 'Planned'}</span>
      </div>
      <div className="report-row">{slot.title} · {slot.gi ? 'Gi' : 'No-Gi'} · {slot.durationMin} min</div>
      <div className="analysis-line">
        {source && <button className="log-link" onClick={() => move(source.date)}>Make-up for {fmtToday(source.date)}</button>}
        {makeup && <button className="log-link" onClick={() => move(makeup.date)}>View make-up · {fmtToday(makeup.date)}</button>}
        <button className="log-link" onClick={() => begin(slot)}>Edit plan</button>
        {!logged && !makeup && <button className="log-link" onClick={() => review(entry)}>Reschedule</button>}
        {!logged && slot.date <= today && <button className="log-link" onClick={() => onLogPlan(slot)}>Log session</button>}
      </div>
      </section>
    })}
    {!!week.slots.length && <p className="analysis-caption">A log with the same date, start time and format marks a plan as logged. Every completed session counts toward your target.</p>}
  </>
}
