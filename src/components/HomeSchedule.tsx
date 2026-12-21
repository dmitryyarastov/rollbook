import { fmtTime, fmtToday } from '../dates'
import { countdown } from '../eventPlans'
import type { homeDashboard } from '../homeDashboard'

type Summary = ReturnType<typeof homeDashboard>

export function WeekTarget({ dashboard, onOpen }: { dashboard: Summary; onOpen: () => void }) {
  const { week, percent } = dashboard
  return <button className="week-target" onClick={onOpen}>
    <span className="analysis-line">
      <span className="kicker">{week.override === undefined ? 'Weekly target' : 'This week’s target'}</span>
      <span>{percent === null ? 'Rest week' : week.done + ' / ' + week.target + ' sessions'}</span>
    </span>
    {percent !== null && <span className="progress-track">
      <span className="progress-fill" style={{ width: percent + '%' }} />
    </span>}
    <span className="analysis-line">
      <span className="analysis-caption">
        {percent === null ? 'No session target' : !week.left ? 'Target reached' :
          week.left + ' to go · ' + (week.unscheduled ? week.unscheduled + ' to schedule' : 'All scheduled')}
      </span>
      <span className="link">Planner →</span>
    </span>
  </button>
}

interface Props {
  dashboard: Summary
  today: string
  onPlanner: (date: string) => void
  onPreparation: () => void
}

export function HomeSchedule({ dashboard, today, onPlanner, onPreparation }: Props) {
  const { classes, next, upcoming, eventCount } = dashboard
  const firstOpen = classes.find(p => !p.logged)
  return <section className="card home-schedule" aria-label="Training schedule">
    <div className="kicker">Today</div>
    {classes.map(({ slot, logged, original }) =>
      <button key={slot.id} onClick={() => onPlanner(today)}
        className={'schedule-row' + (slot.id === firstOpen?.slot.id ? ' plan-next' : '')}>
        <span>
          <span>{slot.title}</span>
          <span className="analysis-caption">
            {fmtTime(slot.time)} · {slot.gi ? 'Gi' : 'No-Gi'} · {slot.durationMin} min{original && ' · Make-up'}
          </span>
        </span>
        <span className={logged ? 'analysis-caption' : 'schedule-action'}>{logged ? 'Logged ✓' : 'Scheduled'}</span>
      </button>)}
    {!classes.length && <p className="analysis-caption">No classes scheduled today.</p>}
    {!firstOpen && <button className="schedule-row plan-next" onClick={() => onPlanner(next?.date ?? today)}>
      <span>{next ? <>
        <span>{next.title}</span>
        <span className="analysis-caption">{fmtToday(next.date)} · {fmtTime(next.time)} · {next.gi ? 'Gi' : 'No-Gi'}</span>
      </> : 'Plan your week'}</span>
      <span className="schedule-action">{next ? 'Next class →' : 'Planner →'}</span>
    </button>}
    <div className="analysis-line report-row">
      <span className="kicker">Upcoming events</span>
      <button className="log-link" onClick={onPreparation}>{eventCount ? 'View all (' + eventCount + ') →' : 'Plan an event →'}</button>
    </div>
    {upcoming.map(event =>
      <div key={event.id} className="schedule-row">
        <span>
          <span>{event.name}</span>
          <span className="analysis-caption">{fmtToday(event.date)}{event.division && ' · ' + event.division}</span>
        </span>
        <span className="schedule-event">
          <span className="schedule-action">{countdown(event.date, today)}</span>
          {event.tasks > 0 && <span className="analysis-caption">{event.done} / {event.tasks} tasks</span>}
        </span>
      </div>)}
  </section>
}
