import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { useState } from 'react'
import { canonicalTags } from '../curriculum'
import { addDays, fmtShort, fmtToday, mondayOf } from '../dates'
import { copyWeek, drillProgress, readWeeks } from '../techniquePlan'
import type { AppData, FocusGoal, TechniqueWeek } from '../types'

interface Props {
  data: AppData
  today: string
  onWeeks: (weeks: TechniqueWeek[]) => void
  onFocus: (focus: FocusGoal) => void
}

type Mode = 'plan' | 'review' | number

export function WeeklyPractice({ data, today, onWeeks, onFocus }: Props) {
  const current = mondayOf(today)
  const [choice, choose] = useState<string>()
  const monday = choice ?? current
  const end = addDays(monday, 6)
  const weeks = data.settings.techniqueWeeks ?? []
  const week = weeks.find(w => w.monday === monday)
  const prior = weeks.find(w => w.monday === addDays(monday, -7))
  const [editor, setEditor] = useState<{ mode: Mode; draft: TechniqueWeek; original?: TechniqueWeek }>()
  const [error, warn] = useState('')
  const heading = fmtShort(monday) + ' – ' + fmtShort(end) + ', ' + end.slice(0, 4)
  const tags = canonicalTags([data.focus.tag, ...data.tagList, ...data.sessions.flatMap(s => s.tags),
    ...weeks.flatMap(w => w.drills.map(d => d.tag))]).sort((a, b) => a.localeCompare(b))

  function begin(mode: Mode, source?: TechniqueWeek) {
    warn('')
    setEditor({ mode, original: week, draft: source ? copyWeek(source, monday) : week ?? {
      monday, focus: data.focus.title.slice(0, 160), worked: '', next: '',
      drills: [{ tag: data.focus.tag, target: 50, reps: {} }],
    } })
  }

  if (editor) {
    const { draft, original, mode } = editor
    const changed = JSON.stringify(original) !== JSON.stringify(week) || draft.monday !== monday
    const patch = (fields: Partial<TechniqueWeek>) => {
      setEditor({ ...editor, draft: { ...draft, ...fields } })
      warn('')
    }
    const changeDrill = (index: number, fields: Partial<TechniqueWeek['drills'][number]>) =>
      patch({ drills: draft.drills.map((d, i) => i === index ? { ...d, ...fields } : d) })
    const other = weeks.filter(w => w.monday !== monday)
    const drill = typeof mode === 'number' ? draft.drills[mode] : undefined
    return <form className="card analytics report practice" onSubmit={e => {
      e.preventDefault()
      if (changed) return
      const next = readWeeks([...other, draft])
      if (!next) return warn('Enter a weekly focus and a different technique for each target.')
      onWeeks(next)
      setEditor(undefined)
    }}>
      <div className="kicker">{heading}</div>
      {mode === 'plan' && <>
        <label>Weekly focus
          <input className="input" required maxLength={160} placeholder="e.g. Escape side control"
            value={draft.focus} onChange={e => patch({ focus: e.target.value })} />
        </label>
        {draft.drills.map((d, i) => <div className="report-row" key={i}>
          <label>{i === 0 ? 'Primary technique' : 'Technique ' + (i + 1)}
            <select className="input" required value={d.tag} disabled={!!Object.keys(d.reps).length}
              onChange={e => changeDrill(i, { tag: e.target.value })}>
              <option value="">Choose a technique</option>
              {canonicalTags([d.tag, ...tags]).map(tag => <option key={tag}>{tag}</option>)}
            </select>
          </label>
          <label>Rep target
            <input className="input" type="number" inputMode="numeric" required min="1" max="999999"
              value={d.target || ''} onChange={e => changeDrill(i, { target: Number(e.target.value) })} />
          </label>
          {draft.drills.length > 1 && <button type="button" className="log-link" onClick={() => {
            if (Object.keys(d.reps).length && !confirm('Remove this target and its recorded reps when you save?')) return
            patch({ drills: draft.drills.filter((_, j) => i !== j) })
          }}>Remove target</button>}
        </div>)}
        <button type="button" className="log-link" onClick={() =>
          patch({ drills: [...draft.drills, { tag: '', target: 50, reps: {} }] })}>Add technique</button>
        <p className="analysis-caption">Choose from your training tags. A technique with recorded reps stays linked to those reps.</p>
      </>}
      {typeof mode === 'number' && drill && <>
        <div className="report-row">{drill.tag} · Daily reps</div>
        <p className="analysis-caption">Enter the total for each day. Clear a value to remove it. These counts leave training logs and XP unchanged.</p>
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(day => day <= today).map(day =>
          <label className="rep-day" key={day}>{fmtToday(day)}
            <input type="number" className="input" inputMode="numeric" min="0" max="999999" placeholder="0"
              value={drill.reps[day] ?? ''} onChange={e => {
                const reps = { ...drill.reps }
                if (Number(e.target.value)) reps[day] = Number(e.target.value)
                else delete reps[day]
                changeDrill(mode, { reps })
              }} />
          </label>)}
      </>}
      {mode === 'review' && <>
        <div className="report-row">{draft.focus}</div>
        <label>What worked?
          <textarea className="input input--area" value={draft.worked} onChange={e => patch({ worked: e.target.value })} />
        </label>
        <label>What will you try next?
          <textarea className="input input--area" value={draft.next} onChange={e => patch({ next: e.target.value })} />
        </label>
      </>}
      {(changed || error) && <p role="alert">{changed ? 'The saved plan changed. Cancel and reopen it before editing.' : error}</p>}
      <button className="save-btn" disabled={changed}>{mode === 'plan' ? 'Save weekly plan' : mode === 'review' ? 'Save review' : 'Save reps'}</button>
      <div className="analysis-line">
        <button className="log-link" type="button" onClick={() => setEditor(undefined)}>Cancel</button>
        {mode === 'plan' && original && <button type="button" className="log-link" disabled={changed} onClick={() => {
          if (!confirm('Remove this week’s technique plan, rep counts and review? Training logs and Home focus will stay intact.')) return
          onWeeks(other)
          setEditor(undefined)
        }}>Remove weekly plan</button>}
      </div>
    </form>
  }

  const progress = week && drillProgress(week, data.sessions, today, prior)
  return <>
    <section className="card analytics report planner">
      <div className="calendar-heading">
        <button aria-label="Previous practice week" onClick={() => choose(addDays(monday, -7))}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{heading}</h2>
        <button aria-label="Next practice week" onClick={() => choose(addDays(monday, 7))}><CaretRight size={18} /></button>
      </div>
      <div className="analysis-line">
        <button className="log-link" onClick={() => choose(undefined)}>This week</button>
        {week && <button className="log-link" onClick={() => begin('plan')}>Edit weekly plan</button>}
      </div>
      {prior?.next && <p className="analysis-caption">From last week · {prior.next}</p>}
      {!week && <>
        <p className="analysis-caption">Choose a weekly focus and set rep targets. Your tagged sessions will appear alongside the reps you record.</p>
        <button className="save-btn" onClick={() => begin('plan')}>Create weekly plan</button>
        {prior && <button className="log-link" onClick={() => begin('plan', prior)}>Copy last week’s targets</button>}
      </>}
      {week && progress && <>
        <div className="report-row kicker">Weekly focus</div>
        <div className="practice-focus">{week.focus}</div>
        <div className="analysis-line">{progress.met} of {week.drills.length} targets met · {progress.total} reps · {progress.days} drill days</div>
        {current === monday && <button className="log-link" onClick={() => {
          if ((data.focus.title || data.focus.tag) && !confirm('Replace your Home focus with this plan and its primary technique?')) return
          onFocus({ title: week.focus, tag: week.drills[0].tag })
        }} disabled={data.focus.title === week.focus && data.focus.tag === week.drills[0].tag}>
          {data.focus.title === week.focus && data.focus.tag === week.drills[0].tag ? 'Current Home focus' : 'Use as Home focus'}
        </button>}
      </>}
    </section>
    {progress?.drills.map((d, index) => <section className="card analytics report" key={d.tag}>
      <div className="analysis-line"><strong>{d.tag}</strong><span>{d.done} / {d.target} reps</span></div>
      <div className="progress-track"><div className="progress-fill" style={{ width: d.percent + '%' }} /></div>
      <div className="analysis-line report-row">{d.left ? d.left + ' remaining' : 'Target reached'}
        <span>{d.sessions} tagged {d.sessions === 1 ? 'session' : 'sessions'}</span>
      </div>
      {d.last !== null && <p className="analysis-caption">Last week · {d.last} reps</p>}
      {monday <= today && <button className="log-link" onClick={() => begin(index)}>Record reps</button>}
    </section>)}
    {week && monday <= today && <section className="card analytics report practice">
      <div className="kicker">Weekly review</div>
      {week.worked && <div className="report-row">What worked<p className="analysis-caption">{week.worked}</p></div>}
      {week.next && <div className="report-row">Next steps<p className="analysis-caption">{week.next}</p></div>}
      <button className="log-link" onClick={() => begin('review')}>{week.worked || week.next ? 'Edit review' : 'Write review'}</button>
    </section>}
  </>
}
