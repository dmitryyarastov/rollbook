import { CaretLeft, CaretRight, Trophy } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { fmtToday, monthFull, parseIso } from '../dates'
import { plannedSessions } from '../planning'
import { calendarMonth, monthStart, timeLabel } from '../training'
import type { AppData } from '../types'
import { CompRow } from './CompRow'
import { SessionRow } from './SessionRow'
import { rpeStep } from './SplitBar'
import { Breakdown } from './Training'

const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

export function TrainingCalendar({ data, today, onPlanner }: { data: AppData; today: string; onPlanner: (date: string) => void }) {
  const [choice, setChoice] = useState<string>()
  const [expanded, setExpanded] = useState<string>()
  const selected = choice ?? today
  const month = monthStart(selected)
  const date = parseIso(month)
  const title = monthFull(date.getMonth()) + ' ' + date.getFullYear()
  const { days, leading, events, activeDays, summary } = useMemo(
    () => calendarMonth(data.sessions, data.competitions, month, today),
    [data.sessions, data.competitions, month, today],
  )
  const day = days[parseIso(selected).getDate() - 1]
  const pick = (iso?: string) => { setChoice(iso); setExpanded(undefined) }
  const plans = plannedSessions(data, today)
  const plannedDates = new Set(plans.filter(p => !p.logged && !p.missed).map(p => p.slot.date))

  const missedDates = new Set(plans.filter(p => p.missed).map(p => p.slot.date))
  return <>
    <section className="card card--lg analytics calendar">
      <div className="calendar-heading">
        <button aria-label="Previous month" onClick={() => pick(monthStart(month, -1))}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{title}</h2>
        <button aria-label="Next month" onClick={() => pick(monthStart(month, 1))}><CaretRight size={18} /></button>
      </div>
      <div className="analysis-line">
        <span className="analysis-caption">{activeDays} training {activeDays === 1 ? 'day' : 'days'} · {events} {events === 1 ? 'event' : 'events'}</span>
        <button className="calendar-today" onClick={() => pick()}>Today</button>
      </div>
      <div className="calendar-grid" role="group" aria-label={title}>
        {weekdays.map(d => <span className="calendar-weekday" key={d}>{d}</span>)}
        {days.map((d, i) => {
          const labels = [d.gi && 'Gi', d.noGi && 'No-Gi', d.competition && 'Competition',
            d.avgRpe !== null && 'Average RPE ' + d.avgRpe.toFixed(1)].filter(Boolean)
          const label = d.date + ', ' + (d.date > today ? 'future' : d.entries.length
            ? d.entries.length + (d.entries.length === 1 ? ' entry, ' : ' entries, ') + labels.join(', ') : 'nothing logged')
          return <button key={d.date} className="calendar-date" style={i === 0 ? { gridColumnStart: leading + 1 } : undefined}
            aria-label={label + (missedDates.has(d.date) ? ', missed' : '') + (plannedDates.has(d.date) ? ', scheduled' : '')} aria-pressed={d.date === selected} aria-current={d.date === today ? 'date' : undefined}
            onClick={() => pick(d.date)}>
            {d.avgRpe !== null && <span className={'calendar-rpe bar-heat--rpe' + rpeStep(d.avgRpe)} />}
            {i + 1}
            {d.entries.length > 1 && <small>{d.entries.length}</small>}
            <span className="calendar-marks" aria-hidden="true">
              {missedDates.has(d.date) && <span className="calendar-missed" />}
              {plannedDates.has(d.date) && <span className="calendar-plan" />}
              {d.gi && <span className="calendar-gi" />}
              {d.noGi && <span className="calendar-nogi" />}
              {d.competition && <Trophy size={11} weight="fill" />}
            </span>
          </button>
        })}
      </div>
      <div className="calendar-legend">
        <span><i className="calendar-plan" />Scheduled</span>
        <span><i className="calendar-missed" />Missed</span>
        <span><i className="calendar-gi" />Gi</span>
        <span><i className="calendar-nogi" />No-Gi</span>
        <span><Trophy size={13} />Competition</span>
        <span><i className="bar-swatch bar-swatch--heat" />RPE</span>
      </div>
    </section>
    <div className="section-label label-row">{fmtToday(selected)} · {selected.slice(0, 4)}</div>
    <div className="slist" aria-live="polite">
      {plans.filter(p => p.slot.date === selected).map(({ slot, logged, missed }) =>
        <div key={slot.id} className="analysis-line plan-detail">{slot.time} · {slot.title} · {slot.gi ? 'Gi' : 'No-Gi'} · {logged ? 'Logged' : missed ? 'Missed' : 'Scheduled'}{slot.makeupFor && ' · Make-up'}</div>)}
      <button className="log-link" onClick={() => onPlanner(selected)}>Open planner for {fmtToday(selected)}</button>
      {day.sessions > 0 && <div className="analysis-caption">
        {timeLabel(day.minutes)} training · {day.rounds} rounds · Load {day.load ?? '—'}
        {day.avgRpe !== null && ' · RPE ' + day.avgRpe.toFixed(1)}
        {day.measured < day.sessions && ' · Incomplete data'}
      </div>}
      {!day.entries.length && <div className="analysis-caption">No entries logged for this day.</div>}
      {day.entries.map(e => {
        const key = e.kind + ':' + e.item.id
        const props = { expanded: expanded === key, onClick: () => setExpanded(expanded === key ? undefined : key) }
        return e.kind === 'session'
          ? <SessionRow key={key} session={e.item} {...props} />
          : <CompRow key={key} comp={e.item} {...props} />
      })}
    </div>
    <div className="section-label label-row">{title} · Training</div>
    <section className="card card--lg analytics"><Breakdown t={summary} /></section>
  </>
}
