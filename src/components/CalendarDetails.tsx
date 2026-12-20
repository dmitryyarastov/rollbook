import { useState } from 'react'
import { fmtShort, fmtTime, fmtToday } from '../dates'
import { countdown } from '../eventPlans'
import { timeLabel } from '../training'
import type { CalendarDay } from '../calendarAgenda'
import type { EventPlan } from '../types'
import { SessionRow } from './SessionRow'
import { CompRow } from './CompRow'

function EventDetails({ plan, today }: { plan: EventPlan; today: string }) {
  const done = plan.checklist.filter(item => item.done).length
  return <details className="card calendar-card">
    <summary>
      <span className="kicker">Event plan · {countdown(plan.date, today)}</span>
      <span>{plan.name}</span>
      <span className="analysis-caption">{[plan.location, plan.division,
        plan.checklist.length ? done + ' / ' + plan.checklist.length + ' tasks complete' : ''].filter(Boolean).join(' · ')}</span>
    </summary>
    {plan.opening && <p>Opening · {plan.opening}</p>}
    {plan.top && <p>From top · {plan.top}</p>}
    {plan.bottom && <p>From bottom · {plan.bottom}</p>}
    {plan.fallback && <p>Plan B · {plan.fallback}</p>}
    {plan.checklist.map((task, i) => <p key={i}>{task.done ? '✓' : '○'} {task.label}</p>)}
    <p className="analysis-caption">Manage this plan in Competition → Preparation.</p>
  </details>
}

interface Props {
  day: CalendarDay
  today: string
  showPlanner: boolean
  onPlanner: (date: string) => void
}

export function CalendarDetails({ day, today, showPlanner, onPlanner }: Props) {
  const [expanded, expand] = useState<string>()
  const { check } = day
  return <div className="slist calendar-details">
    {!day.hasActivity && <p className="analysis-caption">No matching activity for this day.</p>}
    {day.plans.map(({ slot, logged, missed, original, makeup }) =>
      <div className="card calendar-card" key={slot.id}>
        <div className="kicker">{logged ? 'Logged' : missed ? 'Missed' : 'Scheduled'} · {fmtTime(slot.time)}</div>
        <div>{slot.title} · {slot.gi ? 'Gi' : 'No-Gi'} · {slot.durationMin} min</div>
        {original && <div className="analysis-caption">Make-up for {fmtShort(original.date)}</div>}
        {makeup && <div className="analysis-caption">Make-up on {fmtShort(makeup.date)} at {fmtTime(makeup.time)}</div>}
      </div>)}
    {day.sessions > 0 && <div className="analysis-caption">
      {timeLabel(day.minutes)} training · {day.rounds} rounds · Load {day.load ?? '—'}
      {day.avgRpe !== null && ' · RPE ' + day.avgRpe.toFixed(1)}
      {day.measured < day.sessions && ' · Incomplete data'}
    </div>}
    {day.entries.map(e => {
      const key = e.kind + ':' + e.item.id
      const props = { expanded: expanded === key, onClick: () => expand(expanded === key ? undefined : key) }
      return e.kind === 'session'
        ? <SessionRow key={key} session={e.item} {...props} />
        : <CompRow key={key} comp={e.item} {...props} />
    })}
    {day.prep.map(plan => <EventDetails key={plan.id} plan={plan} today={today} />)}
    {check && <div className="card calendar-card">
      <div className="kicker">Recovery check-in · out of 5</div>
      <div className="analysis-line">
        <span>Sleep {check.sleep}</span><span>Energy {check.energy}</span><span>Soreness {check.soreness}</span>
      </div>
      {check.note && <details><summary>Recovery notes</summary><p>{check.note}</p></details>}
    </div>}
    {showPlanner && <button className="log-link" onClick={() => onPlanner(day.date)}>Open planner for {fmtToday(day.date)}</button>}
  </div>
}
