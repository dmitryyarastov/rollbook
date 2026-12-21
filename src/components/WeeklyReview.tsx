import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { addDays, daysBetween, fmtShort, mondayOf, weekdayBadge } from '../dates'
import { timeLabel } from '../training'
import type { AppData } from '../types'
import { weeklyReview } from '../weeklyReview'

interface Props {
  data: AppData
  today: string
  day: string
  select: (day?: string) => void
  onPlanner: (day: string) => void
  onJournal: (week: string) => void
}

type Review = ReturnType<typeof weeklyReview>

function Attendance({ review, today }: { review: Review; today: string }) {
  const { days, attendance, week, extra } = review
  return <>
    <div className="trend-heading">
      {week.target ? 'Weekly target' : 'Rest week'}
      <span>{week.done}{!!week.target && ' / ' + week.target}</span>
    </div>
    <table className="review-days" aria-label="Planned and logged sessions by day">
      <thead><tr><th scope="col">Sessions</th>
        {days.map(d => <th key={d.date} scope="col" aria-label={d.date}
          aria-current={d.date === today ? 'date' : undefined}>{weekdayBadge(d.date)[0]}</th>)}
      </tr></thead>
      <tbody>
        <tr><th scope="row">Planned</th>{days.map(d => <td key={d.date}>{d.planned}</td>)}</tr>
        <tr><th scope="row">Logged</th>{days.map(d =>
          <td key={d.date} className={d.logged ? 'review-trained' : undefined}>{d.logged ?? '—'}</td>)}</tr>
      </tbody>
    </table>
    {week.slots.length ? <>
      <div className="analysis-line report-row">
        <span>Schedule adherence</span>
        <strong>{attendance.rate === null ? 'No plans due' : attendance.rate + '%'}</strong>
      </div>
      <p className="analysis-caption">{attendance.logged} matched · {attendance.missed} missed · {week.pending} open</p>
      {extra > 0 && <p className="analysis-caption">{extra} extra {extra === 1 ? 'session' : 'sessions'} logged outside the schedule.</p>}
    </> : <p className="analysis-caption">No classes planned for this week.</p>}
  </>
}

function Practice({ practice, tags }: Pick<Review, 'practice' | 'tags'>) {
  return <section className="card analytics report">
    <h3 className="kicker">Technique practice</h3>
    {practice ? <>
      <div className="practice-focus">{practice.focus}</div>
      <p className="analysis-caption">Targets met · {practice.met} / {practice.drills.length} · {practice.total} reps</p>
      {practice.drills.map(drill => <div key={drill.tag} className="report-row">
        <div className="analysis-line"><strong>{drill.tag}</strong><span>{drill.done} / {drill.target} reps</span></div>
        <div className="progress-track" aria-hidden="true">
          <div className="progress-fill" style={{ width: drill.percent + '%' }} />
        </div>
        <p className="analysis-caption">{drill.sessions} tagged {drill.sessions === 1 ? 'session' : 'sessions'}
          {' · '}{drill.left ? drill.left + ' reps left' : 'Target reached'}</p>
      </div>)}
    </> : <p className="analysis-caption">No drill targets set for this week.</p>}
    {tags.length > 0 && <details className="analytics-help">
      <summary>Techniques in the log ({tags.length})</summary>
      {tags.map(t => <div className="analysis-line review-tag" key={t.name}>
        <span>{t.name}</span><span>{t.count} {t.count === 1 ? 'session' : 'sessions'}</span>
      </div>)}
    </details>}
  </section>
}

export function WeeklyReview({ data, today, day, select, onPlanner, onJournal }: Props) {
  const review = weeklyReview(data, day, today)
  const { week: { monday, sunday }, through, summary, recovery, reflected } = review
  const current = monday === mondayOf(today)
  const next = addDays(monday, 7)
  const year = sunday.slice(0, 4)
  return <div className="weekly-review" aria-label="Weekly review" role="region">
    <section className="card analytics report">
      <div className="calendar-heading">
        <button aria-label="Previous review week" onClick={() => select(addDays(monday, -7))}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{fmtShort(monday)}{!monday.startsWith(year) && ', ' + monday.slice(0, 4)}
          {' – '}{fmtShort(sunday)}, {year}</h2>
        <button aria-label="Next review week" disabled={current}
          onClick={() => select(next === mondayOf(today) ? undefined : next)}><CaretRight size={18} /></button>
      </div>
      <div className="analysis-line">
        {current ? <span className="analysis-caption">Through {fmtShort(through)}</span> :
          <button className="log-link" onClick={() => select()}>This week</button>}
        <button className="log-link" onClick={() => onPlanner(current ? today : monday)}>Open planner →</button>
      </div>
      <Attendance review={review} today={today} />
      <dl className="analysis-grid report-row">
        <div><dt>Class time</dt><dd>{timeLabel(summary.minutes)}</dd></div>
        <div><dt>Rounds</dt><dd>{summary.rounds}</dd></div>
        <div><dt>Training days</dt><dd>{review.days.filter(d => d.logged).length}</dd></div>
        <div><dt>Training load</dt><dd>{summary.measured === summary.sessions ? summary.load?.toLocaleString('en-US') : '—'}</dd></div>
      </dl>
      {summary.measured < summary.sessions && <p className="analysis-caption">
        Class time recorded for {summary.timed} of {summary.sessions}. Load requires duration and intensity for every session.
      </p>}
    </section>
    <Practice practice={review.practice} tags={review.tags} />
    <section className="card analytics report">
      <div className="analysis-line"><h3 className="kicker">Recovery</h3>
        <span>{recovery.checks} / {daysBetween(monday, through) + 1} days</span></div>
      {recovery.checks ? <>
        <dl className="analysis-grid review-ratings">
          <div><dt>Sleep quality</dt><dd>{recovery.sleep?.toFixed(1)}</dd></div>
          <div><dt>Energy</dt><dd>{recovery.energy?.toFixed(1)}</dd></div>
          <div><dt>Soreness</dt><dd>{recovery.soreness?.toFixed(1)}</dd></div>
        </dl>
        <p className="analysis-caption">Averages out of 5 from check-ins saved on this device. Higher soreness means more soreness.</p>
      </> : <p className="analysis-caption">No check-ins on this device for this week.</p>}
      <div className="analysis-line report-row">
        <span>{reflected ? 'Reflection saved' : 'No reflection yet'}</span>
        <button className="log-link" onClick={() => onJournal(monday)}>Open journal →</button>
      </div>
    </section>
  </div>
}
