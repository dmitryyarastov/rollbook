import { X } from '@phosphor-icons/react'
import { MAX_MATCHES, MAX_POINTS } from '../limits'
import type { CardioRating, CompForm, CompMatch, CompOutcome, Placement } from '../types'
import { Chip } from './Chip'
import { Stepper } from './Stepper'

const CARDIO_OPTIONS: CardioRating[] = [1, 2, 3, 4, 5]
const OUTCOME_OPTIONS: { value: CompOutcome; label: string }[] = [
  { value: 'win', label: 'Win' },
  { value: 'loss', label: 'Loss' },
  { value: 'draw', label: 'Draw' },
]
const PLACEMENT_OPTIONS: { value: Placement; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'bronze', label: 'Bronze' },
  { value: 'silver', label: 'Silver' },
  { value: 'gold', label: 'Gold' },
]

interface CompFieldsProps {
  compForm: CompForm
  onPatchComp: (patch: Partial<CompForm>) => void
  onSaveComp: () => void
  editing: boolean
  tagList: string[]
}

export function CompFields({ compForm, onPatchComp, onSaveComp, editing, tagList }: CompFieldsProps) {
  const wins = compForm.matches.filter((m) => m.outcome === 'win').length
  const losses = compForm.matches.filter((m) => m.outcome === 'loss').length
  const draws = compForm.matches.filter((m) => m.outcome === 'draw').length
  const record = draws > 0 ? `${wins}-${losses}-${draws}` : `${wins}-${losses}`

  const addMatch = () => {
    if (compForm.matches.length >= MAX_MATCHES) return
    onPatchComp({ matches: [...compForm.matches, { outcome: 'win', myPoints: 0, theirPoints: 0, submission: '' }] })
  }
  const patchMatch = (i: number, patch: Partial<CompMatch>) =>
    onPatchComp({ matches: compForm.matches.map((m, j) => (j === i ? { ...m, ...patch } : m)) })
  const removeMatch = (i: number) => onPatchComp({ matches: compForm.matches.filter((_, j) => j !== i) })

  return (
    <>
      <div className="log-stack">
        <section className="card card--lg log-card">
          <div className="kicker">Event</div>
          <input
            className="input comp-event"
            value={compForm.name}
            placeholder="Competition"
            aria-label="Event name"
            onChange={(e) => onPatchComp({ name: e.target.value })}
          />
          <div className="dur-row">
            {CARDIO_OPTIONS.map((n) => (
              <Chip
                key={n}
                variant="dur"
                on={compForm.cardio === n}
                onClick={() => onPatchComp({ cardio: compForm.cardio === n ? 0 : n })}
              >
                {n}
              </Chip>
            ))}
          </div>
          <div className="dur-cap">cardio — 1 fine · 5 gassed</div>
          <div className="dur-row">
            {PLACEMENT_OPTIONS.map((o) => (
              <Chip
                key={o.value}
                variant="dur"
                on={compForm.placement === o.value}
                onClick={() => onPatchComp({ placement: o.value })}
              >
                {o.label}
              </Chip>
            ))}
          </div>
          <div className="dur-cap">podium</div>
        </section>

        <section className="card card--lg log-card">
          <div className="tech-head">
            <div className="kicker">Matches</div>
            {compForm.matches.length > 0 && <div className="tech-hint">{record}</div>}
          </div>
          {compForm.matches.length === 0 ? (
            <div className="match-empty">No matches yet — add your first below.</div>
          ) : (
            <div className="match-list">
              {compForm.matches.map((m, i) => (
                <MatchEditor key={i} match={m} index={i} onPatch={patchMatch} onRemove={removeMatch} />
              ))}
            </div>
          )}
          <button className="chip chip--tech match-add" onClick={addMatch}>
            + Add match
          </button>
        </section>

        <section className="card card--lg log-card">
          <div className="tech-head">
            <div className="kicker">Techniques worked</div>
            <div className="tech-hint">tap to tag</div>
          </div>
          <div className="chip-wrap log-tags">
            {tagList.map((t) => (
              <Chip
                key={t}
                variant="tech"
                on={compForm.tags.includes(t)}
                onClick={() =>
                  onPatchComp({
                    tags: compForm.tags.includes(t)
                      ? compForm.tags.filter((x) => x !== t)
                      : [...compForm.tags, t],
                  })
                }
              >
                {t}
              </Chip>
            ))}
          </div>
        </section>

        <section className="card card--lg log-card">
          <div className="kicker">Notes</div>
          <div className="comp-notes">
            <div>
              <label className="field-label" htmlFor="comp-worked">
                What worked
              </label>
              <textarea
                id="comp-worked"
                className="input input--area"
                rows={3}
                value={compForm.workedWell}
                onChange={(e) => onPatchComp({ workedWell: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="comp-didnt">
                What didn’t
              </label>
              <textarea
                id="comp-didnt"
                className="input input--area"
                rows={3}
                value={compForm.didntWork}
                onChange={(e) => onPatchComp({ didntWork: e.target.value })}
              />
            </div>
          </div>
        </section>
      </div>

      <button className="save-btn" onClick={onSaveComp} disabled={!compForm.name.trim() && !compForm.matches.length}>
        {editing ? 'Save changes' : 'Save competition'}
      </button>
      {!compForm.name.trim() && !compForm.matches.length && <div className="dur-cap">Enter a name or add a match.</div>}
    </>
  )
}

interface MatchEditorProps {
  match: CompMatch
  index: number
  onPatch: (i: number, patch: Partial<CompMatch>) => void
  onRemove: (i: number) => void
}

function MatchEditor({ match: m, index: i, onPatch, onRemove }: MatchEditorProps) {
  return (
    <div className="match">
      <div className="match-head">
        <span className="micro">MATCH {i + 1}</span>
        <button className="icon-btn" aria-label={`Remove match ${i + 1}`} onClick={() => onRemove(i)}>
          <X size={13} />
        </button>
      </div>
      <div className="chips match-outcomes">
        {OUTCOME_OPTIONS.map((o) => (
          <Chip key={o.value} variant="tech" on={m.outcome === o.value} onClick={() => onPatch(i, { outcome: o.value })}>
            {o.label}
          </Chip>
        ))}
      </div>
      <div className="match-points">
        <div className="match-half">
          <div className="match-half-label match-half-label--me">ME</div>
          <div className="match-stepper">
            <Stepper
              kind="minus"
              size="sm"
              label={`Fewer points for me, match ${i + 1}`}
              onClick={() => onPatch(i, { myPoints: Math.max(0, m.myPoints - 1) })}
            />
            <div className="match-count">{m.myPoints}</div>
            <Stepper
              kind="plus"
              size="sm"
              accent
              label={`More points for me, match ${i + 1}`}
              onClick={() => onPatch(i, { myPoints: Math.min(MAX_POINTS, m.myPoints + 1) })}
            />
          </div>
        </div>
        <div className="vdiv" />
        <div className="match-half">
          <div className="match-half-label match-half-label--them">THEM</div>
          <div className="match-stepper">
            <Stepper
              kind="minus"
              size="sm"
              label={`Fewer points for them, match ${i + 1}`}
              onClick={() => onPatch(i, { theirPoints: Math.max(0, m.theirPoints - 1) })}
            />
            <div className="match-count">{m.theirPoints}</div>
            <Stepper
              kind="plus"
              size="sm"
              label={`More points for them, match ${i + 1}`}
              onClick={() => onPatch(i, { theirPoints: Math.min(MAX_POINTS, m.theirPoints + 1) })}
            />
          </div>
        </div>
      </div>
      <input
        className="input input--sm"
        value={m.submission}
        placeholder="Submission (optional)"
        aria-label={`Match ${i + 1} submission`}
        onChange={(e) => onPatch(i, { submission: e.target.value })}
      />
    </div>
  )
}
