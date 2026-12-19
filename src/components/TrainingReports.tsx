import { useMemo, useState } from 'react'
import { buildReport, comparisonCsv, preceding, presetDates, presets, sessionsCsv, validPeriod } from '../reports'
import type { Period } from '../reports'
import type { GiFilter, Session } from '../types'
import { Chip } from './Chip'

function download(content: string, name: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function Dates({ name, period, today, change }: {
  name: string; period: Period; today: string; change: (period: Period) => void
}) {
  return <div className="report-dates">
    <label>From<input aria-label={name + ' from'} type="date" className="input" max={today} value={period.from}
      onChange={e => change({ ...period, from: e.target.value })} /></label>
    <label>Through<input aria-label={name + ' through'} type="date" className="input" max={today} value={period.through}
      onChange={e => change({ ...period, through: e.target.value })} /></label>
  </div>
}

const number = (n: number | null) => n === null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 1 })

export function TrainingReports({ sessions, today }: { sessions: Session[]; today: string }) {
  const [preset, select] = useState<typeof presets[number] | 'Custom'>('Last 30 days')
  const [custom, setCustom] = useState<Period>(() => presetDates('Last 30 days', today))
  const [other, compare] = useState<Period>()
  const [format, filter] = useState<GiFilter>('All')
  const [notes, include] = useState(false)
  const selected = preset === 'Custom' ? custom : presetDates(preset, today)
  const previous = validPeriod(selected, today) ? preceding(selected) : selected
  const comparison = other ?? previous
  const report = useMemo(() => buildReport(sessions, selected, comparison, format, today),
    [sessions, selected.from, selected.through, comparison.from, comparison.through, format, today])
  const suffix = format + '-' + selected.from + '-to-' + selected.through + '.csv'
  return <>
    <section className="card analytics report">
      <div className="kicker">Training report</div>
      <label>Selected period
        <select className="input" value={preset} onChange={e => {
          setCustom(selected)
          select(e.target.value as typeof preset)
        }}>
          {[...presets, 'Custom'].map(v => <option key={v}>{v}</option>)}
        </select>
      </label>
      <Dates name="Selected" today={today} period={selected} change={p => { setCustom(p); select('Custom') }} />
      <label>Compare with
        <select className="input" value={other ? 'custom' : 'prior'}
          onChange={e => compare(e.target.value === 'custom' ? previous : undefined)}>
          <option value="prior">Previous period of equal length</option>
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {other && <Dates name="Comparison" today={today} period={other} change={compare} />}
      <div className="chips" role="group" aria-label="Report format">
        {(['All', 'Gi', 'No-Gi'] as const).map(v => <Chip key={v} on={format === v} onClick={() => filter(v)}>{v}</Chip>)}
      </div>
      {!report && <p role="alert">Check the {validPeriod(selected, today) ? 'comparison' : 'selected'} dates. Use a start date on or before the end date, through today.</p>}
    </section>
    {report && <>
      <section className="card analytics report report-results">
        <div className="kicker">Period comparison · {format}</div>
        <div aria-live="polite">
          {([report.a, report.b] as const).map((p, i) => <div className="report-row" key={i}>
            <div className="analysis-line"><strong>{i ? 'B · Comparison' : 'A · Selected'}</strong>
              <span>{p.days} {p.days === 1 ? 'day' : 'days'}</span>
            </div>
            <div className="analysis-caption">{p.from} – {p.through}</div>
            {!p.rows.length ? <div className="analysis-caption">No matching sessions.</div>
              : p.summary.measured < p.rows.length && <div className="analysis-caption">
                Of {p.rows.length} sessions, {p.summary.timed} have duration, {p.summary.rated} have RPE and {p.summary.measured} have both.
              </div>}
          </div>)}
        </div>
        {report.overlap && <p className="analysis-caption">Dates overlap. Shared sessions count in both periods.</p>}
        {report.a.days !== report.b.days && <p className="analysis-caption">Periods differ in length. Use sessions per 7 days to compare frequency.</p>}
        <table className="training-split report-table">
          <caption>Change = A minus B</caption>
          <thead><tr><th scope="col">Metric</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Change</th></tr></thead>
          <tbody>{report.lines.map(m => <tr key={m.label}>
            <th scope="row">{m.label}</th><td>{number(m.first)}</td><td>{number(m.second)}</td>
            <td>{m.change !== null && m.change > 0 ? '+' : ''}{number(m.change)}</td>
          </tr>)}</tbody>
        </table>
        <p className="analysis-caption">Class time and load use recorded values only. Missing measurements leave the affected changes blank. Load is minutes × RPE per session.</p>
      </section>
      <section className="card analytics report report-export">
        <div className="kicker">CSV export</div>
        <button className="save-btn" onClick={() => download(comparisonCsv(report), 'rollbook-comparison-' + suffix)}>Export comparison CSV</button>
        <div className="report-row">Selected period only · {report.a.rows.length} {report.a.rows.length === 1 ? 'session' : 'sessions'}</div>
        <label><input type="checkbox" checked={notes} onChange={e => include(e.target.checked)} /> Include session notes</label>
        <button disabled={!report.a.rows.length} className="save-btn" onClick={() =>
          download(sessionsCsv(report, notes), 'rollbook-sessions-' + suffix)}>Export sessions CSV</button>
        <p className="analysis-caption">Downloads stay on your device. For a full restorable copy, use Backup &amp; recovery on Home.</p>
      </section>
    </>}
  </>
}
