import { useState } from 'react'
import { results } from '../development'
import type { Competition } from '../types'
import { CompRow } from './CompRow'

const rate = (x: number | null) => x === null ? '—' : Math.round(100 * x) + '%'
const average = (x: number | null) => x === null ? '—' : x.toFixed(1)
const words = (items: [string, number][]) => items.map(([word, n]) => word + ' (' + n + ')').join(' · ') || 'None yet'

export function CompetitionReport({ rows, today }: { rows: Competition[], today: string }) {
  const [year, select] = useState('')
  const [open, expand] = useState('')
  const all = rows.filter(c => !c.deleted && c.date <= today).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  if (!all.length) return <p className="screen-sub">Log a competition to see your results here.</p>
  const events = all.filter(c => c.date.startsWith(year))
  const r = results(events)
  const rated = events.filter(c => c.cardio).reverse()
  return <>
    <div className="card analytics report">
      <select className="input" aria-label="Competition year" value={year} onChange={e => select(e.target.value)}>
        <option value="">All years</option>
        {[...new Set(all.map(c => c.date.slice(0, 4)))].map(y => <option key={y}>{y}</option>)}
      </select>
      <div className="trend-heading">Win rate · {events.length} events · {r.n} matches<span>{rate(r.winRate)}</span></div>
      <div className="progress-track"><div className="progress-fill" style={{ width: rate(r.winRate ?? 0) }} /></div>
      <div className="analysis-line report-row">{r.wins} wins · {r.losses} losses · {r.draws} draws</div>
      {[true, false].map(gi => {
        const split = results(events.filter(c => c.gi === gi))
        return <div className="analysis-line" key={String(gi)}>{gi ? 'Gi' : 'No-Gi'}<span>{split.wins} of {split.n} won · {rate(split.winRate)}</span></div>
      })}
      <dl className="analysis-grid">
        <div><dt>Submission wins</dt><dd>{r.submissions} · {rate(r.subRate)}</dd></div>
        <div><dt>Avg. differential</dt><dd>{average(r.differential)}</dd></div>
        <div><dt>Avg. scored</dt><dd>{average(r.scored)}</dd></div>
        <div><dt>Avg. conceded</dt><dd>{average(r.conceded)}</dd></div>
      </dl>
      <p className="analysis-caption">Win rate includes draws. Submission percentage uses wins only. Points are per match.</p>
      <div className="analysis-line report-row">Gold {r.medals.gold} · Silver {r.medals.silver} · Bronze {r.medals.bronze}</div>
    </div>
    <div className="card analytics report">
      <div className="kicker">Cardio over time</div>
      <p className="analysis-caption">{rated.length ? 'Oldest first · 1 fine to 5 gassed · rated events only' : 'No cardio ratings yet.'}</p>
      {rated.map(c => <div className="report-row" key={c.id}>
        <div className="analysis-line"><span>{c.date} · {c.title}</span>{c.cardio}/5</div>
        <div className="progress-track"><div className="progress-fill" style={{ width: c.cardio * 20 + '%' }} /></div>
      </div>)}
      <div className="report-row kicker">Repeated words in event notes</div>
      <p className="analysis-caption">Each count shows how many distinct events mention the word.</p>
      <div className="report-row">What worked<p className="analysis-caption">{words(r.strengths)}</p></div>
      <div className="report-row">What didn’t work<p className="analysis-caption">{words(r.challenges)}</p></div>
    </div>
    <div className="section-label">Tournament results</div>
    <div className="slist">{events.map(c => <CompRow key={c.id} comp={c} expanded={open === c.id}
      onClick={() => expand(open === c.id ? '' : c.id)} />)}</div>
  </>
}
