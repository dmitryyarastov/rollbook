import { Recovery, type RecoveryProps } from './Recovery'
import { TrainingJournal, type JournalProps } from './TrainingJournal'
import { useMemo, useRef, useState } from 'react'
import { addDays, fmtShort, mondayOf } from '../dates'
import { comparison, complete, timeLabel, trainingSummary, trainingWeeks } from '../training'
import type { Metric, Summary } from '../training'
import type { AppData, Session } from '../types'
import { WeeklyReview } from './WeeklyReview'
import { PeriodReview, type ReviewSelection } from './PeriodReview'
import { TrainingReports } from './TrainingReports'
import { Chip } from './Chip'

const metrics = { load: 'Load', minutes: 'Time', rounds: 'Rounds' }
const number = (n: number | null) => n === null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 1 })
const value = (n: number | null, k: Metric) => k === 'minutes' ? timeLabel(n) : number(n)
const rating = (n: number | null) => n === null ? '—' : n.toFixed(1) + ' / 5'

function Coverage({ t }: { t: Summary }) {
  if (t.measured === t.sessions) return null
  return <p className="analysis-caption">
    Of {t.sessions} sessions, {t.timed} have duration, {t.rated} have RPE and {t.measured} have both.
    Load uses only entries with both.
  </p>
}

export function Breakdown({ t }: { t: Summary }) {
  if (!t.sessions) return <p className="analysis-caption">No training logged for this period.</p>
  const ratio = t.free + t.positional
  return <>
    <dl className="analysis-grid">
      <div><dt>Training time</dt><dd>{timeLabel(t.minutes)}</dd></div>
      <div><dt>Avg class</dt><dd>{timeLabel(t.avgMinutes)}</dd></div>
      <div><dt>Training load</dt><dd>{number(t.load)}</dd></div>
      <div><dt>Avg RPE</dt><dd>{rating(t.avgRpe)}</dd></div>
    </dl>
    <Coverage t={t} />
    <div className="analysis-line"><span>Sparring time</span><span>{timeLabel(ratio)}</span></div>
    {ratio > 0 && <div className="time-track" aria-hidden="true">
      <span style={{ width: 100 * t.free / ratio + '%' }} />
    </div>}
    <div className="analysis-line analysis-caption">
      <span>Free · {timeLabel(t.free)}</span><span>Positional · {timeLabel(t.positional)}</span>
    </div>
    {t.share !== null && <p className="analysis-caption">{Math.round(t.share)}% of timed training was sparring.</p>}
    {t.inconsistent > 0 && <p className="analysis-caption">
      Sparring exceeds class duration in {t.inconsistent} {t.inconsistent === 1 ? 'entry' : 'entries'}. Check the logged times.
    </p>}
    {t.untyped > 0 && <p className="analysis-caption">Unclassified rounds use the recorded round length.</p>}
    <table className="training-split">
      <caption>Gi and No-Gi training</caption>
      <thead><tr><th scope="col">Type</th><th scope="col">Classes</th><th scope="col">Rounds</th><th scope="col">Time</th><th scope="col">Load</th></tr></thead>
      <tbody>
        {([['Gi', t.gi], ['No-Gi', t.noGi], ['Total', t]] as const).map(([label, row]) => (
          <tr key={label}><th scope="row">{label}</th><td>{row.sessions}</td><td>{row.rounds}</td>
            <td>{timeLabel(row.minutes)}</td><td>{number(row.load)}</td></tr>
        ))}
      </tbody>
    </table>
  </>
}

interface TrainingProps { sessions: Session[]; today: string }

interface TrainingViews {
  data: AppData
  today: string
  onJournal: JournalProps['onJournal']
  onRecovery: RecoveryProps['onRecovery']
  onPlanner: (date: string) => void
}

export function Training({ data, today, onJournal, onRecovery, onPlanner }: TrainingViews) {
  const [view, show] = useState('Trends')
  const [reviewDay, select] = useState<string>()
  const [period, setPeriod] = useState<ReviewSelection>({ period: 'month' })
  const [journalWeek, setJournalWeek] = useState<string>()
  const views = useRef<HTMLDivElement>(null)
  const { sessions, journal = [], recovery = [], settings } = data
  function reviewJournal(week: string) {
    setJournalWeek(week)
    show('Journal')
    views.current?.scrollIntoView({ block: 'start' })
  }
  function openWeek(day: string) {
    select(day)
    show('Weekly review')
    views.current?.scrollIntoView({ block: 'start' })
  }
  return <>
    <div ref={views} className="chips training-views" role="group" aria-label="Training view">
      {['Trends', 'Reports', 'Journal', 'Recovery', 'Weekly review', 'Month & year'].map(v =>
        <Chip key={v} on={view === v} onClick={() => { setJournalWeek(undefined); show(v) }}>{v}</Chip>)}
    </div>
    {view === 'Month & year' ? <PeriodReview data={data} today={today} selection={period}
      change={setPeriod} openWeek={openWeek} /> :
      view === 'Weekly review' ? <WeeklyReview data={data} today={today} day={reviewDay ?? today}
      select={select} onPlanner={onPlanner} onJournal={reviewJournal} /> :
      view === 'Recovery' ? <Recovery sessions={sessions} today={today} recovery={recovery}
        goal={settings.weeklyGoal} onRecovery={onRecovery} /> :
      view === 'Journal' ? <TrainingJournal sessions={sessions} today={today} journal={journal}
        initialWeek={journalWeek} onJournal={onJournal} /> :
      view === 'Reports' ? <TrainingReports sessions={sessions} today={today} /> :
      <Trends sessions={sessions} today={today} />}
  </>
}

function Trends({ sessions, today }: TrainingProps) {
  const weeks = useMemo(() => trainingWeeks(sessions, today), [sessions, today])
  const [chosen, choose] = useState<string>()
  const [metric, setMetric] = useState<Metric>('load')
  const [range, setRange] = useState<'Week' | 'Year' | 'All time'>('Week')
  const week = weeks.find(w => w.from === chosen) ?? weeks[weeks.length - 1]
  const { summary: t, from, through } = week
  const current = from === mondayOf(today)
  const partialWeek = through < addDays(from, 6)
  const { average, prior, percent } = comparison(week, metric)
  const max = Math.max(1, ...weeks.map(w => w.summary[metric] ?? 0))
  const detail = range === 'Week' ? t : trainingSummary(sessions, range === 'Year' ? today.slice(0, 4) + '-01-01' : '', today)
  const span = fmtShort(from) + ' – ' + fmtShort(through)
  return <>
    <div className="section-label label-row">Weekly trends · 12 weeks</div>
    <section className="card card--lg analytics">
      <div className="chips" role="group" aria-label="Chart metric">
        {(Object.keys(metrics) as Metric[]).map(m =>
          <Chip key={m} on={m === metric} onClick={() => setMetric(m)}>{metrics[m]}</Chip>)}
      </div>
      <div aria-live="polite">
        <div className="trend-heading">
          <span>{value(t[metric], metric)}</span>
          <div>{metrics[metric]} · {span}{current && partialWeek ? ' so far' : ''}</div>
        </div>
        <div className="analysis-caption">
          {percent !== null ? (percent > 0 ? '+' : '') + percent + '% · ' : ''}
          {partialWeek ? 'Same days last week' : 'Previous week'} · {value(prior, metric)}
        </div>
      </div>
      <div className="week-chart" role="group" aria-label="Select a training week">
        {weeks.map(w => {
          const n = w.summary[metric]
          const label = 'Week of ' + fmtShort(w.from) + ', ' + metrics[metric] + ' ' +
            (n === null ? 'unavailable' : value(n, metric)) + (complete(w.summary, metric) ? '' : ', incomplete')
          return <button key={w.from} title={label} aria-label={label} aria-pressed={from === w.from}
            onClick={() => { choose(w.from); setRange('Week') }}>
            {!complete(w.summary, metric) && <span aria-hidden="true">*</span>}
            <i style={{ height: n ? Math.max(4, Math.round(90 * n / max)) : 2 }} />
          </button>
        })}
      </div>
      <div className="analysis-line analysis-caption"><span>{fmtShort(weeks[0].from)}</span><span>This week</span></div>
      <div className="analysis-line baseline"><span>Prior 4 weeks · average</span><span>{value(average, metric)}</span></div>
      {weeks.some(w => !complete(w.summary, metric)) &&
        <p className="analysis-caption">* Missing data. Comparisons require complete weeks or matching days.</p>}
      <p className="analysis-caption">Select a bar to inspect that week. Empty weeks count as zero.</p>
    </section>

    <div className="section-label label-row">Training breakdown</div>
    <section className="card card--lg analytics">
      <div className="chips" role="group" aria-label="Breakdown period">
        {(['Week', 'Year', 'All time'] as const).map(r =>
          <Chip key={r} on={r === range} onClick={() => setRange(r)}>{r}</Chip>)}
      </div>
      <p className="analysis-caption">{range === 'Week' ? span : range === 'Year' ? today.slice(0, 4) + ' to date' : 'All recorded training'}</p>
      <Breakdown t={detail} />
    </section>

    <details className="analytics-help">
      <summary>How these numbers work</summary>
      <p>Load adds up class minutes × session RPE (1–5). Average RPE gives each rated class equal weight.
        The four-week average uses the four complete Monday–Sunday weeks before the selection.</p>
      <p>Training time includes the whole class. Free rounds use their logged length and typed positional
        rounds use four minutes (2 + 2). The percentage uses only classes with a duration.
        Overview keeps its original mat-hours formula of all rounds × logged round length.</p>
      <p>Competitions appear in Calendar and do not contribute to training totals.</p>
    </details>
  </>
}
