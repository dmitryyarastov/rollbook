import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { fmtShort, monthFull, parseIso } from '../dates'
import { periodReview, type ReviewPeriod } from '../periodReview'
import { timeLabel } from '../training'
import type { AppData } from '../types'
import { Chip } from './Chip'

type Review = ReturnType<typeof periodReview>
type Metric = 'sessions' | 'rounds' | 'minutes' | 'load'
const metrics = { sessions: 'Sessions', rounds: 'Rounds', minutes: 'Time', load: 'Load', days: 'Training days' }
const records = { rounds: 'Rounds in one class', minutes: 'Longest class', streak: 'Consecutive training days' }
const dateLabel = (date: string) => fmtShort(date) + ', ' + date.slice(0, 4)
const span = ({ from, through }: Review['current']) =>
  (from === through ? '' : fmtShort(from) + ' – ') + dateLabel(through)
const value = (metric: string, n: number | null) =>
  n === null ? '—' : metric === 'minutes' ? timeLabel(n) : n.toLocaleString('en-US')

function Comparison({ current, prior }: Pick<Review, 'current' | 'prior'>) {
  return <section className="card analytics report report-results">
    <h3 className="kicker">Period comparison</h3>
    <p className="analysis-caption">Selected · {span(current)}<br />Prior · {span(prior)}</p>
    <table className="training-split report-table" aria-label="Training comparison">
      <thead><tr><th scope="col">Metric</th><th scope="col">Selected</th><th scope="col">Prior</th><th scope="col">Change</th></tr></thead>
      <tbody>{(['sessions', 'days', 'rounds', 'minutes', 'load'] as const).map(key => {
        const a = current[key], b = prior[key]
        const diff = a === null || b === null ? null : a - b
        return <tr key={key}><th scope="row">{key === 'minutes' ? 'Class time' : metrics[key]}</th>
          <td>{value(key, a)}</td><td>{value(key, b)}</td>
          <td>{diff === null ? '—' : (diff > 0 ? '+' : diff < 0 ? '−' : '') + value(key, Math.abs(diff))}</td>
        </tr>
      })}</tbody>
    </table>
    {(!prior.sessions || !current.sessions) && <p className="analysis-caption">
      Zero sessions means no training was logged in that period.</p>}
    {(current.load === null || prior.load === null) && <p className="analysis-caption">
      A dash means a measurement is missing. Class time needs every duration. Load also needs every intensity.</p>}
  </section>
}

function Bests({ rows }: { rows: Review['records'] }) {
  return <section className="card analytics report">
    <h3 className="kicker">Personal records</h3>
    <p className="analysis-caption">Best logged results compared with all earlier training.</p>
    {rows.map(({ kind, status, mark, earlier }) => <div className="report-row" key={kind}>
      <div className="analysis-line">{records[kind]}<strong>{value(kind, mark?.value ?? null)}</strong></div>
      <div className="analysis-line analysis-caption">
        <span className={status === 'New record' || status === 'Tied record' ? 'record-hit' : undefined}>{status}</span>
        {mark && <span>{fmtShort(mark.date)}</span>}
      </div>
      {earlier && <div className="analysis-caption">Previous best · {value(kind, earlier.value)} · {dateLabel(earlier.date)}</div>}
    </div>)}
  </section>
}

export interface ReviewSelection { period: ReviewPeriod; day?: string }
interface Props {
  data: AppData
  today: string
  selection: ReviewSelection
  change: (next: ReviewSelection) => void
  openWeek: (date: string) => void
}

export function PeriodReview({ data, today, selection, change, openWeek }: Props) {
  const { period, day = today } = selection
  const { range, current, prior, trend, records, milestones } = useMemo(
    () => periodReview(data, period, day, today), [data, period, day, today])
  const [metric, select] = useState<Metric>('sessions')
  const [chosen, choose] = useState<string>()
  const active = trend.find(t => t.from === chosen) ?? trend[trend.length - 1]
  const max = Math.max(1, ...trend.map(t => t[metric] ?? 0))
  const yearly = period === 'year'
  const isCurrent = range.next > today
  function navigate(unit: ReviewPeriod, date?: string) {
    choose(undefined)
    change({ period: unit, day: date })
  }

  return <section className="period-review" aria-label="Monthly and yearly reviews">
    <div className="card analytics report">
      <div className="chips" role="group" aria-label="Review period">
        <Chip on={!yearly} onClick={() => navigate('month', selection.day)}>Monthly</Chip>
        <Chip on={yearly} onClick={() => navigate('year', selection.day)}>Yearly</Chip>
      </div>
      <div className="calendar-heading">
        <button aria-label={'Previous review ' + period} onClick={() => navigate(period, range.previous)}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{!yearly && monthFull(parseIso(range.start).getMonth()) + ' '}{range.start.slice(0, 4)}</h2>
        <button aria-label={'Next review ' + period} disabled={isCurrent}
          onClick={() => navigate(period, range.next)}><CaretRight size={18} /></button>
      </div>
      <div className="analysis-line">
        <span className="analysis-caption">{current.gi} Gi · {current.noGi} No-Gi</span>
        {isCurrent ? <span className="analysis-caption">Through {fmtShort(today)}</span> :
          <button className="log-link" onClick={() => navigate(period)}>This {period}</button>}
      </div>
      <div className="trend-heading">{metrics[metric]}<span>{value(metric, current[metric])}</span></div>
      <div className="chips" role="group" aria-label="Review trend">
        {(['sessions', 'rounds', 'minutes', 'load'] as const).map(k =>
          <Chip key={k} on={metric === k} onClick={() => select(k)}>{metrics[k]}</Chip>)}
      </div>
      {!current.sessions && <p className="analysis-caption">No training logged this {period}.</p>}
      <div className={'week-chart review-chart' + (current.sessions ? '' : ' review-chart--empty')}
        role="group" aria-label={yearly ? 'Months' : 'Weeks'}
        style={{ gridTemplateColumns: 'repeat(' + trend.length + ', minmax(0, 1fr))' }}>
        {trend.map(t => {
          const n = t[metric]
          return <button key={t.from} aria-pressed={t === active}
            aria-label={span(t) + ' · ' + metrics[metric] + ' ' + (n === null ? 'incomplete' : value(metric, n))}
            onClick={() => choose(t.from)}>
            {n === null ? '—' : <i style={{ height: n ? Math.max(4, 74 * n / max) : 0 }} />}
            {yearly ? fmtShort(t.from).slice(0, trend.length <= 8 ? 3 : 1) : Number(t.from.slice(8))}
          </button>
        })}
      </div>
      <div className="analysis-line report-row" aria-live="polite">
        <span>{span(active)}</span><strong>{value(metric, active[metric])}</strong>
      </div>
      <div className="analysis-line">
        <span className="analysis-caption">{yearly ? 'By calendar month' : 'By week within this month'}</span>
        <button className="log-link" onClick={() => yearly ? navigate('month', active.from) : openWeek(active.from)}>
          Review {yearly ? 'month' : 'week'} →</button>
      </div>
    </div>
    <Comparison current={current} prior={prior} />
    {current.sessions > 0 && <Bests rows={records} />}
    {data.settings.showMilestones && <section className="card analytics report">
      <h3 className="kicker">Milestones</h3>
      {!milestones.length && <p className="analysis-caption">No milestones recorded this {period}.</p>}
      {milestones.map((m, i) => <div key={i} className="review-milestone report-row">
        <time dateTime={m.date}>{fmtShort(m.date)}</time><span>{m.title}</span>
      </div>)}
    </section>}
  </section>
}
