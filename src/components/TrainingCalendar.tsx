import { CaretLeft, CaretRight, Check, Heart, Trophy } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { calendarAgenda, views, type CalendarDay, type CalendarView } from '../calendarAgenda'
import { fmtToday, monthFull, parseIso } from '../dates'
import { monthStart } from '../training'
import type { AppData } from '../types'
import { CalendarDetails } from './CalendarDetails'
import { Chip } from './Chip'
import { rpeStep } from './SplitBar'
import { Breakdown } from './Training'

const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')

function description(d: CalendarDay) {
  return [
    d.sessions && count(d.sessions, 'session'), d.gi && 'Gi', d.noGi && 'No-Gi',
    d.competition && count(d.entries.length - d.sessions, 'competition result'),
    d.prep.length && count(d.prep.length, 'event plan'),
    d.logged && d.logged + ' logged as planned', d.missed && d.missed + ' missed',
    d.scheduled && d.scheduled + ' scheduled', d.check && 'Recovery check-in',
    d.avgRpe !== null && 'RPE ' + d.avgRpe.toFixed(1),
  ].filter(Boolean).join(' · ')
}

export function TrainingCalendar({ data, today, onPlanner }: { data: AppData; today: string; onPlanner: (date: string) => void }) {
  const [choice, pick] = useState<string>()
  const [list, setList] = useState(false)
  const [view, filter] = useState<CalendarView>('All activity')
  const selected = choice ?? today
  const month = monthStart(selected)
  const date = parseIso(month)
  const title = monthFull(date.getMonth()) + ' ' + date.getFullYear()
  const { days, leading, agenda, counts, summary } = useMemo(
    () => calendarAgenda(data, month, today, view), [data, month, today, view],
  )
  const day = days[parseIso(selected).getDate() - 1]
  const all = view === 'All activity'
  const sessions = all || view === 'Sessions'
  const plans = all || view === 'Training plans'
  const competitions = all || view === 'Competitions'
  const recovery = all || view === 'Recovery'
  const detailProps = { today, onPlanner, showPlanner: plans }
  const totals = [
    sessions && count(counts.trainingDays, 'training day'),
    plans && counts.scheduled && counts.scheduled + ' scheduled',
    plans && counts.missed && counts.missed + ' missed',
    !all && plans && counts.logged && counts.logged + ' logged as planned',
    competitions && counts.results && count(counts.results, 'result'),
    competitions && counts.eventPlans && count(counts.eventPlans, 'event plan'),
    recovery && counts.checkIns && count(counts.checkIns, 'check-in'),
  ].filter(Boolean).join(' · ')

  return <>
    <section className="card card--lg analytics calendar">
      <div className="calendar-heading">
        <button aria-label="Previous month" onClick={() => pick(monthStart(month, -1))}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{title}</h2>
        <button aria-label="Next month" onClick={() => pick(monthStart(month, 1))}><CaretRight size={18} /></button>
      </div>
      <div className="analysis-line">
        <div className="chips" role="group" aria-label="Calendar layout">
          <Chip on={!list} onClick={() => setList(false)}>Month</Chip>
          <Chip on={list} onClick={() => setList(true)}>Agenda</Chip>
        </div>
        <button className="calendar-today" onClick={() => { pick(undefined); setList(false) }}>Today</button>
      </div>
      <select className="input" aria-label="Calendar filter" value={view} onChange={e => filter(e.target.value as CalendarView)}>
        {views.map(v => <option key={v}>{v}</option>)}
      </select>
      <p className="analysis-caption calendar-totals" role="status">
        {agenda.length ? totals : 'No matching activity this month.'}
      </p>
      {list ? <div className="calendar-agenda" key={view}>
        {agenda.map(d => <details key={d.date}>
          <summary>
            <span>{fmtToday(d.date)}{d.date === today && ' · Today'}</span>
            <span className="analysis-caption">{description(d)}</span>
          </summary>
          <CalendarDetails day={d} {...detailProps} />
        </details>)}
      </div> : <>
        <div className="calendar-grid" role="group" aria-label={title}>
          {weekdays.map(d => <span className="calendar-weekday" key={d}>{d}</span>)}
          {days.map((d, i) => {
            const label = [d.date, d.date > today && 'future', description(d) || 'no matching activity'].filter(Boolean).join(', ')
            return <button key={d.date} className="calendar-date" style={i === 0 ? { gridColumnStart: leading + 1 } : undefined}
              aria-label={label} aria-pressed={d.date === selected} aria-current={d.date === today ? 'date' : undefined}
              onClick={() => pick(d.date)}>
              {d.avgRpe !== null && <span className={'calendar-rpe bar-heat--rpe' + rpeStep(d.avgRpe)} />}
              {i + 1}
              {d.entries.length > 1 && <small>{d.entries.length}</small>}
              {(sessions || plans) && <span className="calendar-marks" aria-hidden="true">
                {d.missed > 0 && <span className="calendar-missed" />}
                {d.scheduled > 0 && <span className="calendar-plan" />}
                {!all && d.logged > 0 && <Check size={11} weight="bold" />}
                {d.gi && <span className="calendar-gi" />}
                {d.noGi && <span className="calendar-nogi" />}
              </span>}
              {(competitions || recovery) && <span className="calendar-marks" aria-hidden="true">
                {d.competition && <Trophy size={10} weight="fill" />}
                {d.prep.length > 0 && <Trophy size={10} weight="bold" />}
                {d.check && <Heart size={10} weight="fill" className="calendar-heart" />}
              </span>}
            </button>
          })}
        </div>
        <div className="calendar-legend">
          {plans && <>
            <span><i className="calendar-plan" />Scheduled</span>
            <span><i className="calendar-missed" />Missed</span>
            {!all && <span><Check size={13} weight="bold" />Logged</span>}
          </>}
          {sessions && <>
            <span><i className="calendar-gi" />Gi</span>
            <span><i className="calendar-nogi" />No-Gi</span>
            <span><i className="bar-swatch bar-swatch--heat" />RPE</span>
          </>}
          {competitions && <>
            <span><Trophy size={13} weight="fill" />Result</span>
            <span><Trophy size={13} weight="bold" />Event plan</span>
          </>}
          {recovery && <span><Heart size={13} weight="fill" className="calendar-heart" />Recovery</span>}
        </div>
      </>}
    </section>
    {!list && <>
      <div className="section-label label-row">{fmtToday(selected)} · {selected.slice(0, 4)}</div>
      <CalendarDetails key={selected + view} day={day} {...detailProps} />
    </>}
    {sessions && <>
      <div className="section-label label-row">{title} · Training</div>
      <section className="card card--lg analytics"><Breakdown t={summary} /></section>
    </>}
  </>
}
