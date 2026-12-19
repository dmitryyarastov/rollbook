import { useMemo, useState } from 'react'
import { development } from '../development'
import type { AppData } from '../types'
import { Chip } from './Chip'

export function Development({ data, today }: { data: AppData, today: string }) {
  const { rows, groups } = useMemo(() => development(data, today), [data, today])
  const [query, search] = useState('')
  const [group, select] = useState('')
  const [view, show] = useState('Recent')
  const active = rows.filter(r => r.recent)
  const neglected = rows.filter(r => r.total && !r.recent)
  const list = rows.filter(r =>
    (!group || group === r.group) && r.tag.toLowerCase().includes(query.trim().toLowerCase()) &&
    (view === 'Recent' ? r.recent : view === 'Revisit' ? r.total && !r.recent : view === 'Events' ? r.events : true))
  if (view === 'Recent') list.sort((a, b) => b.recent - a.recent)
  if (view === 'Revisit') list.sort((a, b) => a.last.localeCompare(b.last))
  if (view === 'Events') list.sort((a, b) => b.events - a.events)
  return <>
    <div className="card analytics report">
      <div className="kicker">Technique activity · last 30 days</div>
      <dl className="analysis-grid">
        <div><dt>Practiced</dt><dd>{active.length}</dd></div>
        <div><dt>To revisit</dt><dd>{neglected.length}</dd></div>
      </dl>
      <p className="analysis-caption">Revisit shows previously trained techniques with no sessions in the last 30 days. Counts measure practice frequency, not proficiency.</p>
      <details className="analytics-help">
        <summary>Sessions by curriculum group</summary>
        <div className="analysis-line analysis-caption">Group <span>30 days / all time</span></div>
        {groups.map(g => <div className="analysis-line report-row" key={g.id}>{g.label}<span>{g.recent} / {g.total}</span></div>)}
      </details>
    </div>
    <div className="card analytics report">
      <div className="chips">{['Recent', 'Revisit', 'Events', 'All'].map(v =>
        <Chip key={v} on={v === view} onClick={() => show(v)}>{v}</Chip>)}</div>
      <select className="input" aria-label="Curriculum group" value={group} onChange={e => select(e.target.value)}>
        <option value="">All groups</option>
        {groups.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
      </select>
      <input className="input" type="search" aria-label="Search techniques" placeholder="Search techniques" value={query} onChange={e => search(e.target.value)} />
      <p className="analysis-caption">Sessions in the last 30 days compared with the preceding 30. Event tags apply to the tournament as a whole. Set technique targets in Progress → Goals.</p>
      {!list.length && <p className="analysis-caption">No techniques in this selection. Choose All to include unused tags.</p>}
      {list.map(r => <div key={r.tag} className="report-row">
        <div className="analysis-line"><strong>{r.tag}</strong><span>{r.recent} vs {r.previous}</span></div>
        <div className="analysis-line analysis-caption">
          <span>{r.total} sessions · {r.events} events</span><span>{r.last ? 'Last ' + r.last : 'Never trained'}</span>
        </div>
      </div>)}
    </div>
  </>
}
