import { useState } from 'react'
import { fmtShort } from '../dates'
import { recoveryReport, validRecovery } from '../recovery'
import type { RecoveryEntry, Session } from '../types'

export interface RecoveryProps {
  sessions: Session[]
  today: string
  recovery: RecoveryEntry[]
  goal: number
  onRecovery: (entries: RecoveryEntry[]) => void
}

const ratings = [
  ['sleep', 'Sleep quality', 'Poor', 'Excellent'],
  ['energy', 'Energy', 'Low', 'High'],
  ['soreness', 'Soreness', 'None', 'High'],
] as const

const average = (value: number | null) => value === null ? '—' : value.toFixed(1)
const number = (value: number | null) => value === null ? '—' : value.toLocaleString('en-US')
const span = (p: { from: string; through: string }) => (fmtShort(p.from) + ' – ' + fmtShort(p.through)).replace(/ (\d+)/g, '\u00a0$1')

function CheckIn({ today, recovery, onRecovery }: RecoveryProps) {
  const [day, select] = useState(today)
  const [draft, edit] = useState<RecoveryEntry>()
  const entry = recovery.find(e => e.date === day)
  const history = recovery.slice().sort((a, b) => b.date.localeCompare(a.date))

  return <section className="card analytics report">
    <div className="kicker">Daily check-in</div>
    {draft ? <form onSubmit={e => {
      e.preventDefault()
      onRecovery([draft, ...recovery.filter(row => row.date !== draft.date)])
      edit(undefined)
    }}>
      <p>{draft.date}</p>
      {ratings.map(([key, label, low, high]) => <div key={key} className="rating">
        <div className="analysis-line">{label}<span className="analysis-caption">{low} → {high}</span></div>
        <div className="chips" role="group" aria-label={label}>
          {[1, 2, 3, 4, 5].map(n => <button type="button" key={n} aria-label={label + ' ' + n}
            aria-pressed={draft[key] === n} className={'chip' + (draft[key] === n ? ' chip--on' : '')}
            onClick={() => edit({ ...draft, [key]: n })}>{n}</button>)}
        </div>
      </div>)}
      <label>Recovery notes<textarea className="input input--area" rows={2} placeholder="Optional"
        value={draft.note} onChange={e => edit({ ...draft, note: e.target.value })} /></label>
      <button className="save-btn" disabled={!validRecovery([draft]) || draft.date > today}>Save check-in</button>
      <button className="log-link" type="button" onClick={() => {
        if (draft === entry || window.confirm('Discard this check-in draft?')) edit(undefined)
      }}>Cancel</button>
    </form> : <>
      <label>Check-in date<input type="date" className="input" value={day} max={today}
        onChange={e => select(e.target.value)} /></label>
      {entry && <>
        <div className="analysis-line">{ratings.map(([key, label]) =>
          <span key={key}>{label} · {entry[key]}</span>)}</div>
        {entry.note && <p className="recovery-note">{entry.note}</p>}
      </>}
      <button className="save-btn" disabled={!day || day > today}
        onClick={() => edit(entry ?? { date: day, sleep: 0, energy: 0, soreness: 0, note: '' })}>
        {entry ? 'Edit check-in' : 'Add check-in'}</button>
      <div className="analysis-line">
        {day !== today && <button className="log-link" onClick={() => select(today)}>Today</button>}
        {entry && <button className="log-link" onClick={() => {
          if (window.confirm('Delete the check-in for ' + day + '?')) onRecovery(recovery.filter(e => e.date !== day))
        }}>Delete check-in</button>}
      </div>
      {!!history.length && <label>Saved check-ins<select className="input" value={entry?.date ?? ''}
        onChange={e => select(e.target.value)}>
        <option disabled value="">Choose a date</option>
        {history.map(e => <option key={e.date} value={e.date}>{e.date}</option>)}
      </select></label>}
    </>}
    <p className="analysis-caption">Saved only in this browser. Use Export JSON on Home to back up check-ins.</p>
  </section>
}

export function Recovery(props: RecoveryProps) {
  const { today, sessions, recovery, goal } = props
  const { recent, previous, change, weeks, met, thisWeek } = recoveryReport(sessions, recovery, today, goal)
  return <div className="recovery">
    <CheckIn key={today} {...props} />
    <section className="card analytics report">
      <div className="kicker">Training consistency</div>
      <div className="trend-heading"><span>{met} / 8</span>weeks at goal</div>
      <div className="week-counts">
        {weeks.map(w => <div className={w.met ? 'met' : ''} key={w.from}
          aria-label={'Week of ' + w.from + ', ' + w.count + ' sessions' + (w.met ? ', goal met' : '')}>
          {w.count}{w.met && '✓'}
        </div>)}
      </div>
      <p className="analysis-caption">Sessions per completed week since {fmtShort(weeks[0].from)}.
        Each week uses your current goal of {goal}.</p>
      <div className="analysis-line report-row">This week<strong>{thisWeek} / {goal} sessions</strong></div>
    </section>
    <section className="card analytics report report-results">
      <div className="kicker">Workload &amp; recovery</div>
      <div className="trend-heading">7-day load change
        <span>{change !== null && change > 0 ? '+' : ''}{number(change)}</span>
      </div>
      <table className="training-split report-table" aria-label="Seven-day comparison">
        <thead><tr><th>Metric</th><th>{span(previous)}</th><th>{span(recent)}</th></tr></thead>
        <tbody>
          <tr><th>Training days</th><td>{previous.days}</td><td>{recent.days}</td></tr>
          <tr><th>Sessions</th><td>{previous.sessions}</td><td>{recent.sessions}</td></tr>
          <tr><th>Rounds</th><td>{previous.rounds}</td><td>{recent.rounds}</td></tr>
          <tr><th>Load</th><td>{number(previous.load)}</td><td>{number(recent.load)}</td></tr>
          <tr><th>Measured</th><td>{previous.measured} / {previous.sessions}</td><td>{recent.measured} / {recent.sessions}</td></tr>
          <tr><th>Check-ins</th><td>{previous.checks} / 7</td><td>{recent.checks} / 7</td></tr>
          {ratings.map(([key, label]) => <tr key={key}><th>{label}</th>
            <td>{average(previous[key])}</td><td>{average(recent[key])}</td></tr>)}
        </tbody>
      </table>
      <p className="analysis-caption">Load sums session minutes × intensity. Missing measurements hide the total and change.</p>
      <p className="analysis-caption">Ratings average recorded days only, from 1 to 5. Higher soreness means more soreness.</p>
    </section>
  </div>
}
