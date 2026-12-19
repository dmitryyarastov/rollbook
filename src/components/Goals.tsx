import { useState } from 'react'
import { canonicalTags } from '../curriculum'
import { goalMetrics, goalPeriods, goalProgress, readGoals } from '../goals'
import { uid } from '../store'
import type { AppData, TrainingGoal } from '../types'

export type UpdateGoals = (update: (items: TrainingGoal[]) => TrainingGoal[]) => void

interface Props {
  data: AppData
  today: string
  onGoals: UpdateGoals
}

function GoalCard({ data, today, goal, edit }: Pick<Props, 'data' | 'today'> & { goal: TrainingGoal, edit?: () => void }) {
  const p = goalProgress(data.sessions, goal, today)
  return <div className="card analytics report">
    <div className="analysis-line">
      <span className="kicker">{edit ? goalPeriods[goal.period] + ' · ' + (goal.gi === 'All' ? 'All formats' : goal.gi) : 'Weekly streak target'}</span>
      {edit && <button className="log-link" onClick={edit}>Edit</button>}
    </div>
    <div className="trend-heading">{goal.tag || goalMetrics[goal.metric]}{goal.tag && ' · sessions'}<span>{p.done} / {goal.target}</span></div>
    <div className="progress-track"><div className="progress-fill" style={{ width: p.percent + '%' }} /></div>
    <div className="analysis-line report-row">{p.left ? p.left + ' remaining' : 'Target reached'}<span>Last {goal.period} · {p.prior}</span></div>
    <div className="analysis-caption">{p.start} – {p.end}</div>
    {!!(p.missing + p.priorMissing) && <p className="analysis-caption">Sessions without duration excluded · {p.missing} this {goal.period}, {p.priorMissing} last {goal.period}</p>}
  </div>
}

export function Goals({ data, today, onGoals }: Props) {
  const [draft, set] = useState<TrainingGoal | null>(null)
  const goals = data.settings.trainingGoals ?? []
  const weekly: TrainingGoal = { id: '', metric: 'sessions', target: data.settings.weeklyGoal, period: 'week', gi: 'All', tag: '' }
  const tags = canonicalTags([draft?.tag, data.focus.tag, ...data.tagList,
    ...data.sessions.flatMap(s => s.tags), ...data.competitions.flatMap(c => c.tags)]).sort((a, b) => a.localeCompare(b))
  if (draft) return <form className="card analytics report" onSubmit={e => {
    e.preventDefault()
    const goal = readGoals([{ ...draft, id: draft.id || uid() }])?.[0]
    if (!goal) return
    onGoals(items => draft.id ? items.map(g => g.id === draft.id ? goal : g) : [...items, goal])
    set(null)
  }}>
    <div className="kicker">{draft.id ? 'Edit goal' : 'New goal'}</div>
    <label>Measure
      <select className="input" value={draft.metric} onChange={e => set({ ...draft, metric: e.target.value as TrainingGoal['metric'] })}>
        {Object.entries(goalMetrics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {draft.metric === 'technique' && <label>Technique
      <select className="input" required value={draft.tag} onChange={e => set({ ...draft, tag: e.target.value })}>
        <option value="">Choose a technique</option>
        {tags.map(t => <option key={t}>{t}</option>)}
      </select>
    </label>}
    <label>Target
      <input className="input" required type="number" min="1" max="999999" step="1" inputMode="numeric"
        value={draft.target || ''} onChange={e => set({ ...draft, target: Number(e.target.value) })} />
    </label>
    <label>Repeat
      <select className="input" value={draft.period} onChange={e => set({ ...draft, period: e.target.value as TrainingGoal['period'] })}>
        {Object.entries(goalPeriods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <label>Format
      <select className="input" value={draft.gi} onChange={e => set({ ...draft, gi: e.target.value as TrainingGoal['gi'] })}>
        {['All', 'Gi', 'No-Gi'].map(v => <option key={v}>{v}</option>)}
      </select>
    </label>
    <p className="analysis-caption">Includes sessions already logged in this calendar period. Weeks start Monday.</p>
    <button className="save-btn" type="submit">Save goal</button>
    <div className="analysis-line">
      <button type="button" className="log-link" onClick={() => set(null)}>Cancel</button>
      {draft.id && <button type="button" className="log-link" onClick={() => {
        if (!window.confirm('Remove this goal? All training logs will be kept.')) return
        onGoals(items => items.filter(g => g.id !== draft.id))
        set(null)
      }}>Remove goal</button>}
    </div>
  </form>
  return <>
    <button className="save-btn" onClick={() => set({ ...weekly, tag: data.focus.tag })}>Add goal</button>
    <p className="analysis-caption">Track sessions, rounds, minutes or a technique. Extra goals leave your weekly streak and focus unchanged.</p>
    {goals.map(g => <GoalCard key={g.id} data={data} today={today} goal={g} edit={() => set(g)} />)}
    <GoalCard data={data} today={today} goal={weekly} />
  </>
}
