import { CompFields } from '../components/CompetitionFields'
import { MAX_ROUNDS } from '../limits'
import { useEffect, useRef, useState } from 'react'
import { canonicalTag } from '../curriculum'
import { autoTitle, fmtTime, toIso } from '../dates'
import { Chip } from '../components/Chip'
import { Stepper } from '../components/Stepper'
import { rounds, sessionStart } from '../logging'
import { LogTools } from '../components/LogTools'
import type { Logbook } from '../useLogbook'
import { SPEC_FORMATS } from '../specific'
import type { LogForm, Session, RoundMin, SessionIntensity } from '../types'

const DUR_OPTIONS: RoundMin[] = [4, 5, 6, 8]
const INTENSITY_OPTIONS: SessionIntensity[] = [1, 2, 3, 4, 5]
/** Pre-scheduled class slots (local, 24h): 7:30 PM no-gi, 8:30 PM gi. */
const SCHEDULED_SLOTS = ['19:30', '20:30']

interface LogProps {
  log: Logbook
  last?: Session
  today: string
  tagList: string[]
  onAddTag: (name: string) => void
}

export function Log({ log, last, today, tagList, onAddTag }: LogProps) {
  const { form, patch: onPatch, mode, switchMode: onMode, compForm, patchComp: onPatchComp, editing } = log
  const [adding, setAdding] = useState(false)
  const [newTag, setNewTag] = useState('')
  const committed = useRef(false)

  const toggleTag = (t: string) =>
    onPatch({ tags: form.tags.includes(t) ? form.tags.filter((x) => x !== t) : [...form.tags, t] })

  const commitTag = () => {
    if (committed.current) return
    committed.current = true
    // Fold to the canonical spelling first, so an alias ("slx") lands on the existing tag.
    const name = canonicalTag(newTag)
    setAdding(false)
    setNewTag('')
    if (!name) return
    const existing = tagList.find((t) => t.toLowerCase() === name.toLowerCase())
    if (existing) {
      if (!form.tags.includes(existing)) toggleTag(existing)
    } else {
      onAddTag(name)
      onPatch({ tags: [...form.tags, name] })
    }
  }

  const comp = mode === 'comp'
  const gi = comp ? compForm.gi : form.gi
  const setGi = (v: boolean) => (comp ? onPatchComp({ gi: v }) : onPatch({ gi: v }))

  return (
    <div className="screen">
      <h1 className="screen-title">{editing ? 'Edit' : 'Log'} {comp ? 'competition' : 'session'}</h1>
      {editing ? <button className="log-link" onClick={log.cancel}>Cancel edit</button> :
      <div className="chips log-mode">
        <Chip on={!comp} onClick={() => onMode('training')}>
          Training
        </Chip>
        <Chip on={comp} onClick={() => onMode('comp')}>
          Competition
        </Chip>
      </div>}
      <LogTools log={log} last={last} today={today} />

      {/* The design captures no session type; this mirrors its filter chips. */}
      <div className="chips log-type">
        <Chip on={gi} onClick={() => setGi(true)}>
          Gi
        </Chip>
        <Chip on={!gi} onClick={() => setGi(false)}>
          No-Gi
        </Chip>
      </div>

      {comp ? (
        <CompFields
          compForm={compForm}
          onPatchComp={onPatchComp}
          onSaveComp={log.save}
          editing={editing}
          tagList={tagList}
        />
      ) : (
        <>
      <div className="log-stack">
        <WhenCard date={form.date} when={form.when} onPick={(when) => onPatch({ when })} />

        <section className="card card--lg log-card">
          <div className="kicker">Rounds sparred</div>
          <div className="stepper-row">
            <Stepper
              kind="minus"
              size="lg"
              label="Fewer rounds"
              onClick={() => onPatch({ rolls: Math.max(0, form.rolls - 1) })}
            />
            <div className="log-count">{form.rolls}</div>
            <Stepper kind="plus" size="lg" accent label="More rounds" onClick={() => onPatch({ rolls: Math.min(MAX_ROUNDS, form.rolls + 1), techniqueOnly: false })} />
          </div>
          {(form.untyped > 0 || log.hadUntyped) && <div className="spec-row">
            <span className="spec-row-label">Unclassified rounds</span>
            <div className="spec-stepper">
              <Stepper kind="minus" size="sm" label="Fewer unclassified rounds"
                onClick={() => onPatch({ untyped: Math.max(0, form.untyped - 1) })} />
              <span className="spec-count">{form.untyped}</span>
              <Stepper kind="plus" size="sm" label="More unclassified rounds"
                onClick={() => onPatch({ untyped: Math.min(MAX_ROUNDS, form.untyped + 1), techniqueOnly: false })} />
            </div>
          </div>}
          {!rounds(form) && <label className="tech-only">
            <input type="checkbox" checked={form.techniqueOnly} onChange={e => onPatch({ techniqueOnly: e.target.checked })} />
            Technique only · no rounds
          </label>}
          <div className="spec-label">SPECIFIC · 2+2 MIN SWAP ROUNDS</div>
          <div className="spec-grid">
            {SPEC_FORMATS.map(({ key, label }) => (
              <div key={key} className="spec-row">
                <div className="spec-row-label">{label}</div>
                <div className="spec-stepper">
                  <Stepper
                    kind="minus"
                    size="sm"
                    label={`Fewer ${label.toLowerCase()} specific rounds`}
                    onClick={() => onPatch({ [key]: Math.max(0, form[key] - 1) } as Partial<LogForm>)}
                  />
                  <div className="spec-count">{form[key]}</div>
                  <Stepper
                    kind="plus"
                    size="sm"
                    label={`More ${label.toLowerCase()} specific rounds`}
                    onClick={() => onPatch({ [key]: Math.min(MAX_ROUNDS, form[key] + 1), techniqueOnly: false } as Partial<LogForm>)}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="dur-row">
            {DUR_OPTIONS.map((d) => (
              <Chip key={d} variant="dur" on={form.roundMin === d} onClick={() => onPatch({ roundMin: d })}>
                {d} min
              </Chip>
            ))}
          </div>
          <div className="dur-cap">round length</div>
        </section>

        <section className="card card--lg log-card">
          <div className="kicker">Session load</div>
          <div className="load-duration">
            <Stepper
              kind="minus"
              size="sm"
              label="15 fewer session minutes"
              onClick={() => onPatch({ durationMin: Math.max(15, (form.durationMin ?? 60) - 15) })}
            />
            <div className="load-count">
              {form.durationMin ?? '—'}
              <span className="load-unit"> min</span>
            </div>
            <Stepper
              kind="plus"
              size="sm"
              accent
              label="15 more session minutes"
              onClick={() => onPatch({ durationMin: Math.min(600, (form.durationMin ?? 60) + 15) })}
            />
          </div>
          <div className="dur-cap">whole class · 15 minute steps</div>
          <div className="dur-row">
            {INTENSITY_OPTIONS.map((n) => (
              <Chip key={n} variant="dur" on={form.intensity === n} onClick={() => onPatch({ intensity: n })}>
                {n}
              </Chip>
            ))}
          </div>
          <div className="dur-cap">session RPE — 1 easy · 5 maximal</div>
        </section>

        <section className="card card--lg log-card">
          <div className="tech-head">
            <div className="kicker">Techniques worked</div>
            <div className="tech-hint">tap to tag</div>
          </div>
          <div className="chip-wrap log-tags">
            {tagList.map((t) => (
              <Chip key={t} variant="tech" on={form.tags.includes(t)} onClick={() => toggleTag(t)}>
                {t}
              </Chip>
            ))}
            {adding ? (
              <input
                className="chip-input"
                autoFocus
                value={newTag}
                placeholder="New tag"
                aria-label="New technique tag"
                onChange={(e) => setNewTag(e.target.value)}
                onFocus={() => {
                  committed.current = false
                }}
                onBlur={commitTag}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTag()
                  if (e.key === 'Escape') {
                    committed.current = true
                    setAdding(false)
                    setNewTag('')
                  }
                }}
              />
            ) : (
              <button className="chip chip--tech" onClick={() => setAdding(true)}>
                + Add
              </button>
            )}
          </div>
        </section>
        <section className="card card--lg log-card">
          <label className="field-label" htmlFor="training-notes">Session notes</label>
          <textarea id="training-notes" className="input input--area" rows={4} value={form.notes}
            placeholder="What worked? What would you try next time?"
            onChange={e => onPatch({ notes: e.target.value })} />
        </section>
      </div>
      <button className="save-btn" onClick={log.save} disabled={!rounds(form) && !form.techniqueOnly}>
        {editing ? 'Save changes' : 'Save session'}
      </button>
      {!rounds(form) && !form.techniqueOnly && <div className="dur-cap">Add rounds or choose Technique only above.</div>}
        </>
      )}
    </div>
  )
}

interface WhenCardProps {
  date: string
  when: string | null
  onPick: (when: string | null) => void
}

/**
 * Session start picker: "Now" for logging right after class, the scheduled
 * slots (and a free time input) for logging later — typically the morning
 * after an evening class, which is why a not-yet-passed time means yesterday.
 */
function WhenCard({ date, when, onPick }: WhenCardProps) {
  // Live clock: the today/yesterday caption must track the wall clock, or an
  // idle screen promises one day while save (which re-resolves) writes another.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  const start = sessionStart(now, { date, when })
  const caption = date ? date + (when ? ' · ' + autoTitle(start) : ' · time not recorded')
    : when === null ? 'Now · ' + toIso(now) : toIso(start) + ' · ' + autoTitle(start)
  return (
    <section className="card card--lg log-card">
      <div className="kicker">When</div>
      <div className="when-row">
        <Chip variant="dur" on={when === null} onClick={() => onPick(null)}>
          {date ? 'No time' : 'Now'}
        </Chip>
        {SCHEDULED_SLOTS.map((t) => (
          <Chip key={t} variant="dur" on={when === t} onClick={() => onPick(t)}>
            {fmtTime(t)}
          </Chip>
        ))}
        <input
          className="input input--time"
          type="time"
          value={when ?? ''}
          aria-label="Session start time"
          onChange={(e) => onPick(e.target.value || null)}
        />
      </div>
      <div className="dur-cap">{caption}</div>
    </section>
  )
}
