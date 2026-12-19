import { useState } from 'react'
import { sessionForm } from '../logging'
import type { Logbook } from '../useLogbook'
import type { Session } from '../types'

export function LogTools({ log, last, today }: { log: Logbook; last?: Session; today: string }) {
  const [template, setTemplate] = useState('')
  const comp = log.mode === 'comp'
  const date = comp ? log.compForm.date : log.form.date
  const pick = (date: string) => comp ? log.patchComp({ date }) : log.patch({ date })
  return <>
    {log.draftFailed && <p role="alert">Draft storage unavailable. Keep this tab open until you save.</p>}
    {!comp && !log.editing && <div className="log-tools">
      {last && <button className="log-link" onClick={() => log.useTemplate(sessionForm(last))}>Repeat last session</button>}
      <details>
        <summary>Class templates</summary>
        <p className="screen-sub">Reuse rounds, length, intensity and tags. Dates, times and notes stay out of templates.</p>
        {log.templates.map(t => <div key={t.name} className="template-row">
          <button onClick={() => log.useTemplate(t.form)}>{t.name}</button>
          <button aria-label={'Remove ' + t.name} onClick={() => log.removeTemplate(t.name)}>Remove</button>
        </div>)}
        <div className="template-row">
          <input className="input" aria-label="Template name" placeholder="Template name" value={template}
            maxLength={60} onChange={e => setTemplate(e.target.value)} />
          <button disabled={!template.trim()} onClick={() => { log.saveTemplate(template); setTemplate('') }}>Save template</button>
        </div>
      </details>
    </div>}
    <div className="log-date">
      <label htmlFor="entry-date">Date</label>
      <input id="entry-date" className="input" type="date" aria-label="Entry date" max={today} value={date}
        onChange={e => pick(e.target.value)} />
      <button className="log-link" onClick={() => pick('')}>{comp ? 'Today' : 'Auto'}</button>
    </div>
    {!date && comp && <div className="screen-sub">Today · {today}</div>}
  </>
}
