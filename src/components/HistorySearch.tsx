import { useState } from 'react'
import { addDays, mondayOf } from '../dates'
import { clearFilters, type HistoryFilters, type searchHistory } from '../historySearch'
import { timeLabel } from '../training'
import { Chip } from './Chip'

interface Props {
  filters: HistoryFilters
  onChange: (next: HistoryFilters) => void
  tags: string[]
  today: string
  result: ReturnType<typeof searchHistory>
}

export function HistorySearch({ filters: f, onChange, tags, today, result }: Props) {
  const [open, show] = useState(false)
  const patch = (fields: Partial<HistoryFilters>) => onChange({ ...f, ...fields })
  const { rows, invalid, training: t, events, record: r } = result
  const active = [f.kind === 'comp' ? 'Competitions' : f.kind && 'Training', f.tag, f.from && 'From ' + f.from,
    f.through && 'Through ' + f.through, f.activity && { free: 'Free sparring', specific: 'Positional', drilling: 'Technique only' }[f.activity],
    f.intensity && (f.intensity === 'null' ? 'Unrated' : 'RPE ' + f.intensity), f.outcome, f.placement && (f.placement === 'none' ? 'No medal' : f.placement)].filter(Boolean)
  const filtered = !!(active.length || f.text || f.gi !== 'All' || f.deleted)
  const range = (from: string) => patch({ from, through: today })
  return <div className="history-search">
    <div className="search-line">
      <input className="input" type="search" aria-label="Search history" placeholder="Search titles, notes, tags…" autoComplete="off"
        value={f.text} onChange={e => patch({ text: e.target.value })} />
      <button className="log-link" aria-expanded={open} aria-controls="history-options" onClick={() => show(!open)}>
        Filters{active.length ? ' (' + active.length + ')' : ''}
      </button>
    </div>
    <div className="chips chips--filters">
      {(['All', 'Gi', 'No-Gi'] as const).map(gi =>
        <Chip key={gi} on={f.gi === gi} onClick={() => patch({ gi })}>{gi}</Chip>)}
      <Chip on={f.deleted} onClick={() => patch({ deleted: !f.deleted })}>Deleted</Chip>
    </div>
    <div id="history-options" hidden={!open} className="card analytics report">
      <label>Entry type
        <select className="input" value={f.kind} onChange={e => patch({ kind: e.target.value as HistoryFilters['kind'],
          outcome: '', placement: '', activity: '', intensity: '' })}>
          <option value="">Training and competitions</option>
          <option value="session">Training only</option>
          <option value="comp">Competitions only</option>
        </select>
      </label>
      <label>Technique
        <select className="input" value={f.tag} onChange={e => patch({ tag: e.target.value })}>
          <option value="">Any technique</option>
          {tags.map(tag => <option key={tag}>{tag}</option>)}
        </select>
      </label>
      {f.kind === 'session' && <>
        <label>Activity
          <select className="input" value={f.activity} onChange={e => patch({ activity: e.target.value as HistoryFilters['activity'] })}>
            <option value="">Any activity</option>
            <option value="free">Free sparring</option><option value="specific">Positional sparring</option>
            <option value="drilling">Technique only</option>
          </select>
        </label>
        <label>Intensity
          <select className="input" value={f.intensity} onChange={e => patch({ intensity: e.target.value })}>
            <option value="">Any intensity</option>
            {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>RPE {n}</option>)}
            <option value="null">Unrated</option>
          </select>
        </label>
      </>}
      {f.kind === 'comp' && <>
        <label>Match result
          <select className="input" value={f.outcome} onChange={e => patch({ outcome: e.target.value as HistoryFilters['outcome'] })}>
            <option value="">Any result</option>
            <option value="win">At least one win</option><option value="loss">At least one loss</option>
            <option value="draw">At least one draw</option>
          </select>
        </label>
        <label>Medal
          <select className="input" value={f.placement} onChange={e => patch({ placement: e.target.value as HistoryFilters['placement'] })}>
            <option value="">Any placement</option>
            <option value="gold">Gold</option><option value="silver">Silver</option>
            <option value="bronze">Bronze</option><option value="none">No medal</option>
          </select>
        </label>
      </>}
      <div className="analysis-line">
        <button className="log-link" onClick={() => range(mondayOf(today))}>This week</button>
        <button className="log-link" onClick={() => range(addDays(today, -29))}>Last 30 days</button>
        <button className="log-link" onClick={() => patch({ from: '', through: '' })}>All dates</button>
      </div>
      <div className="search-dates">
        <label>From<input className="input" type="date" value={f.from} onChange={e => patch({ from: e.target.value })} /></label>
        <label>Through<input className="input" type="date" value={f.through} onChange={e => patch({ through: e.target.value })} /></label>
      </div>
      <button className="save-btn" onClick={() => show(false)}>Show {rows.length} {rows.length === 1 ? 'entry' : 'entries'}</button>
    </div>
    {!open && !!active.length && <p className="analysis-caption">{active.join(' · ')}</p>}
    {invalid && <p role="alert">The start date must be on or before the end date.</p>}
    <div className="analysis-line">
      <span role="status">{rows.length} {f.deleted && 'deleted '}{rows.length === 1 ? 'entry' : 'entries'}</span>
      {filtered && <button className="log-link" onClick={() => { onChange(clearFilters); show(false) }}>Clear all</button>}
    </div>
    {!f.deleted && !!rows.length && <details className="history-totals card analytics" open={filtered || undefined}>
      <summary>Results summary</summary>
      {!!t.sessions && <>
        <div className="analysis-line report-row">{t.sessions} {t.sessions === 1 ? 'session' : 'sessions'} · {t.rounds} rounds · {timeLabel(t.minutes)}</div>
        <p className="analysis-caption">{t.gi.sessions} Gi · {t.noGi.sessions} No-Gi · Load {t.load ?? '—'} · Avg RPE {t.avgRpe?.toFixed(1) ?? '—'}</p>
        {(t.timed < t.sessions || t.measured < t.sessions) && <p className="analysis-caption">
          Duration recorded for {t.timed} of {t.sessions} · Load available for {t.measured} of {t.sessions}
        </p>}
      </>}
      {!!events && <>
        <div className="analysis-line report-row">{events} {events === 1 ? 'competition' : 'competitions'} · {r.n} {r.n === 1 ? 'match' : 'matches'} · {r.winRate === null ? '—' : Math.round(100 * r.winRate) + '% won'}</div>
        <p className="analysis-caption">All matches · {r.wins} {r.wins === 1 ? 'win' : 'wins'} · {r.losses} {r.losses === 1 ? 'loss' : 'losses'} · {r.draws} {r.draws === 1 ? 'draw' : 'draws'}</p>
      </>}
    </details>}
  </div>
}
