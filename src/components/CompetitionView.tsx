import { useState } from 'react'
import { fmtToday } from '../dates'
import { countdown, newPlan, orderedPlans, validPlans } from '../eventPlans'
import { uid } from '../store'
import type { Competition, EventPlan } from '../types'
import { Chip } from './Chip'
import { CompetitionReport } from './CompetitionReport'

interface Props {
  initialPrep?: boolean
  rows: Competition[]
  today: string
  plans: EventPlan[]
  onPlans: (plans: EventPlan[]) => void
}

const tactics = [
  ['opening', 'Opening', 'First grip, takedown or guard pull'],
  ['top', 'From top', 'Pass, control and finish'],
  ['bottom', 'From bottom', 'Guard, sweep or submission'],
  ['fallback', 'Plan B', 'If behind on points or stuck'],
] as const

function PlanEditor({ initial, save, close }: {
  initial: EventPlan
  save: (plan: EventPlan) => void
  close: () => void
}) {
  const [draft, set] = useState(initial)
  const items = draft.checklist
  return <form className="card analytics report" onSubmit={event => {
    event.preventDefault()
    save({ ...draft, name: draft.name.trim() })
  }}>
    <div className="kicker">Event details</div>
    <label>Event name<input className="input" required value={draft.name}
      onChange={e => set({ ...draft, name: e.target.value })} /></label>
    <label>Event date<input className="input" type="date" required value={draft.date}
      onChange={e => set({ ...draft, date: e.target.value })} /></label>
    <label>Venue<input className="input" value={draft.location}
      onChange={e => set({ ...draft, location: e.target.value })} /></label>
    <label>Division<input className="input" value={draft.division} placeholder="Gi or No-Gi, belt, weight class"
      onChange={e => set({ ...draft, division: e.target.value })} /></label>
    <div className="kicker">Game plan</div>
    {tactics.map(([key, label, hint]) => <label key={key}>{label}
      <textarea className="input input--area" rows={2} placeholder={hint} value={draft[key]}
        onChange={e => set({ ...draft, [key]: e.target.value })} />
    </label>)}
    <div className="kicker">Checklist</div>
    {items.map((item, i) => <div className="prep-item" key={i}>
      <input className="input" required aria-label={'Task ' + (i + 1)} value={item.label}
        onChange={e => set({ ...draft, checklist: items.map((task, j) => j === i ?
          { ...task, label: e.target.value } : task) })} />
      <button type="button" className="log-link" aria-label={'Remove task ' + (i + 1)}
        onClick={() => set({ ...draft, checklist: items.filter((_, j) => i !== j) })}>Remove</button>
    </div>)}
    <button type="button" className="log-link" onClick={() =>
      set({ ...draft, checklist: [...items, { label: '', done: false }] })}>Add task</button>
    <button className="save-btn" disabled={!validPlans([draft])}>Save event plan</button>
    <button type="button" className="log-link" onClick={() => {
      if (initial === draft || window.confirm('Discard unsaved changes?')) close()
    }}>Cancel</button>
  </form>
}

export function CompetitionView({ rows, today, plans, onPlans, initialPrep = false }: Props) {
  const [prep, show] = useState(initialPrep)
  const [past, archive] = useState(false)
  const [draft, edit] = useState<EventPlan>()
  const visible = orderedPlans(plans, today, past)

  function save(p: EventPlan) {
    onPlans([p, ...plans.filter(other => other.id !== p.id)])
    archive(p.date < today)
    edit(undefined)
  }

  if (draft) return <section className="prep">
    <PlanEditor initial={draft} save={save} close={() => edit(undefined)} />
  </section>

  return <>
    <div className="chips training-views" role="group" aria-label="Competition view">
      <Chip on={!prep} onClick={() => show(false)}>Results</Chip>
      <Chip on={prep} onClick={() => show(true)}>Preparation</Chip>
    </div>
    {!prep ? <CompetitionReport rows={rows} today={today} /> :
      <section className="prep" aria-label="Competition preparation">
        <p className="analysis-caption">Plans stay in this browser. Back them up with Export JSON on Home.
          Log results separately after the event.</p>
        <div className="analysis-line">
          <div className="chips">
            <Chip on={!past} onClick={() => archive(false)}>Upcoming</Chip>
            <Chip on={past} onClick={() => archive(true)}>Past</Chip>
          </div>
          <button className="log-link" onClick={() => edit(newPlan(uid(), ''))}>Plan event</button>
        </div>
        {!visible.length && <p className="screen-sub">{past ? 'No past plans.' :
          'Plan your next competition to start a countdown and customize your checklist.'}</p>}
        {visible.map(p => {
          const done = p.checklist.filter(item => item.done).length
          const total = p.checklist.length
          return <article key={p.id} className="card analytics report">
            <div className="kicker kicker--accent">{countdown(p.date, today)}</div>
            <h2>{p.name}</h2>
            <p>{fmtToday(p.date)}, {p.date.slice(0, 4)}</p>
            <p className="analysis-caption">{[p.location, p.division].filter(Boolean).join(' · ')}</p>
            {tactics.some(([key]) => p[key]) && <div className="kicker">Game plan</div>}
            {tactics.map(([key, label]) => p[key] && <div key={key} className="prep-tactic">
              <span className="analysis-caption">{label}</span><p>{p[key]}</p>
            </div>)}
            {total > 0 && <>
              <div className="trend-heading">Checklist<span>{done} / {total} complete</span></div>
              <div className="progress-track"><div className="progress-fill" style={{ width: 100 * done / total + '%' }} /></div>
              {p.checklist.map((item, i) => <label className="prep-item" key={i}>
                <input type="checkbox" checked={item.done} onChange={() => onPlans(plans.map(plan =>
                  plan.id !== p.id ? plan : { ...plan, checklist: plan.checklist.map((task, j) =>
                    j === i ? { ...task, done: !task.done } : task) }))} />
                <span>{item.label}</span>
              </label>)}
            </>}
            <div className="analysis-line">
              <button className="log-link" onClick={() => edit(p)}>Edit plan</button>
              <button className="log-link" onClick={() => edit(newPlan(uid(), '', p))}>Reuse plan</button>
              <button className="log-link" onClick={() => {
                if (window.confirm('Delete the plan for ' + p.name + '? Logged results will stay intact.')) {
                  onPlans(plans.filter(plan => plan.id !== p.id))
                }
              }}>Delete plan</button>
            </div>
          </article>
        })}
      </section>}
  </>
}
