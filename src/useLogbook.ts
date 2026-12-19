import { useLayoutEffect, useRef, useState } from 'react'
import { parseIso, toHhmm, toIso } from './dates'
import {
  blankComp, blankSession, competitionForm, currentEntry, makeCompetition, makeSession,
  possibleDuplicate, put, repeat, rounds, sessionForm, target, toggleDeleted, undoEntry,
} from './logging'
import type { Target } from './logging'
import { emptyData, uid } from './store'
import type { HistoryEntry } from './stats'
import type { AppData, CompForm, LogForm, LogMode, PlannedSession, Tab } from './types'
import type { Update } from './syncRunner'
import { validateHistory } from './validateHistory'

const KEY = 'rollbook:log:v1'
interface Fields { form: LogForm; compForm: CompForm }
interface Draft extends Fields {
  mode: LogMode
  editor?: Fields & { original: Target }
  templates: { name: string; form: LogForm }[]
}
const initial: Draft = { form: blankSession, compForm: blankComp, mode: 'training', templates: [] }

export function readDraft(): Draft {
  const raw = localStorage.getItem(KEY)
  if (raw === null) return initial
  const d: Draft = JSON.parse(raw)
  if (!['training', 'comp'].includes(d.mode) || !Array.isArray(d.templates)) throw Error()
  const validate = ({ form, compForm }: Fields) => {
    if (![form.date, compForm.date, form.notes, compForm.name].every(v => typeof v === 'string') ||
      !Array.isArray(form.tags) || !Array.isArray(compForm.tags) || !Number.isInteger(form.untyped) ||
      form.untyped < 0 || typeof form.techniqueOnly !== 'boolean' ||
      (form.when !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(form.when))) throw Error()
    const now = new Date()
    validateHistory({ ...emptyData(), sessions: [makeSession(form, now, 'check')],
      competitions: [makeCompetition(compForm, now, 'check')] })
  }
  validate(d)
  if (d.editor) {
    if (!['comp', 'session'].includes(d.editor.original.kind)) throw Error()
    validate(d.editor)
  }
  for (const t of d.templates) {
    if (typeof t.name !== 'string') throw Error()
    validate({ form: t.form, compForm: blankComp })
  }
  return d
}

interface Action { after: HistoryEntry; before?: HistoryEntry; message: string }

export function useLogbook(data: AppData, change: Update, navigate: (t: Tab) => void) {
  const [boot] = useState(() => {
    try { return { value: readDraft(), invalid: false } }
    catch { return { value: initial, invalid: true } }
  })
  const [draft, setDraft] = useState(boot.value)
  const [draftFailed, setDraftFailed] = useState(boot.invalid)
  const [action, setAction] = useState<Action>()
  const saved = useRef(boot.value)
  useLayoutEffect(() => {
    if (draft === saved.current || boot.invalid) return
    try {
      const stored = localStorage.getItem(KEY)
      if (stored !== null && JSON.stringify(JSON.parse(stored)) !== JSON.stringify(saved.current)) {
        throw new Error('Another tab updated this draft')
      }
      localStorage.setItem(KEY, JSON.stringify(draft))
      saved.current = draft
      setDraftFailed(false)
    } catch { setDraftFailed(true) }
  }, [draft, boot])

  const { editor, templates } = draft
  const { form, compForm } = editor ?? draft
  const original = editor && currentEntry(data, editor.original)
  const hadUntyped = original?.kind === 'session' && sessionForm(original.item).untyped > 0
  const mode = editor ? (editor.original.kind === 'comp' ? 'comp' : 'training') : draft.mode
  const editFields = (fn: (fields: Fields) => Partial<Fields>) => {
    setAction(undefined)
    setDraft(d => d.editor ? { ...d, editor: { ...d.editor, ...fn(d.editor) } } : { ...d, ...fn(d) })
  }

  const commit = (after: HistoryEntry, message: string, before?: HistoryEntry) => {
    change(d => put(d, after, before && target(before)))
    setAction({ after, before, message })
  }

  function save() {
    const now = new Date()
    const before = editor && currentEntry(data, editor.original)
    if (editor && (!before || before.item.deleted)) {
      alert('This entry changed on another device. Your draft is intact. Cancel and reopen the latest version before editing.')
      return
    }
    const date = mode === 'training' ? form.date : compForm.date
    if (date && (date > toIso(now) || toIso(parseIso(date)) !== date)) return alert('Choose today or an earlier date.')
    if (mode === 'training' && form.date === toIso(now) && form.when &&
      form.when > toHhmm(now)) return alert('Choose a time that has already passed, or use Auto for yesterday.')
    if (mode === 'training' && !rounds(form) && !form.techniqueOnly)
      return alert('Add rounds or select Technique only.')
    if (mode === 'comp' && !compForm.name.trim() && !compForm.matches.length)
      return alert('Enter an event name or add a match.')
    const entry: HistoryEntry = mode === 'training'
      ? { kind: 'session', item: makeSession(form, now, uid(), before?.kind === 'session' ? before.item : undefined) }
      : { kind: 'comp', item: makeCompetition(compForm, now, uid(), before?.kind === 'comp' ? before.item : undefined) }
    if (entry.kind === 'session' && entry.item.specific > 1000) return alert('Reduce the total to 1,000 specific rounds or fewer.')
    if (possibleDuplicate(data, entry) && !confirm('A similar entry exists on ' + entry.item.date + '. Save anyway?')) return
    commit(entry, before ? 'Changes saved' : mode === 'training' ? 'Session saved' : 'Competition saved', before)
    setDraft(d => d.editor ? { ...d, editor: undefined } : mode === 'training'
      ? { ...d, form: { ...blankSession, gi: form.gi, roundMin: form.roundMin } }
      : { ...d, compForm: { ...blankComp, gi: compForm.gi } })
    if (before) navigate('history')
  }

  function edit(entry: HistoryEntry) {
    if (editor && !confirm('Discard the other unfinished edit?')) return
    setAction(undefined)
    setDraft(d => ({ ...d, editor: {
      original: target(entry),
      form: entry.kind === 'session' ? sessionForm(entry.item) : blankSession,
      compForm: entry.kind === 'comp' ? competitionForm(entry.item) : blankComp,
    } }))
    navigate('log')
  }

  function startDraft(source: LogForm) {
    if (editor) return alert('Finish or cancel your edit first.')
    if (JSON.stringify(form) !== JSON.stringify({ ...blankSession, gi: form.gi, roundMin: form.roundMin }) &&
      !confirm('Replace the current training draft?')) return
    setAction(undefined)
    setDraft(d => ({ ...d, mode: 'training', form: source }))
    navigate('log')
  }

  function saveTemplate(name: string) {
    const label = name.trim()
    if (!label) return
    const keep = templates.filter(t => t.name.toLowerCase() !== label.toLowerCase())
    if (keep.length !== templates.length && !confirm('Replace the existing template?')) return
    setDraft(d => ({ ...d, templates: [...keep, { name: label, form: repeat(form) }] }))
  }

  function toggle(entry: HistoryEntry) {
    if (!entry.item.deleted && !confirm('Move “' + entry.item.title + '” from ' + entry.item.date + ' to Deleted?')) return
    commit(toggleDeleted(entry, Date.now()), entry.item.deleted ? 'Entry restored' : 'Moved to Deleted', entry)
  }

  function undo() {
    if (!action) return
    const ref = target(action.after)
    if (!currentEntry(data, ref)) return alert('A newer change exists. Review the latest entry in Sessions.')
    const row = undoEntry(action.after, action.before, Date.now())
    change(d => put(d, row, ref))
    setAction(undefined)
  }

  return {
    form, compForm, mode, hadUntyped, editing: !!editor, draftFailed, action, undo, toggle, edit, save,
    dismiss: () => setAction(undefined),
    cancel: () => { setDraft(d => ({ ...d, editor: undefined })); navigate('history') },
    patch: (p: Partial<LogForm>) => editFields(v => ({ form: { ...v.form, ...p } })),
    patchComp: (p: Partial<CompForm>) => editFields(v => ({ compForm: { ...v.compForm, ...p } })),
    switchMode: (m: LogMode) => setDraft(d => ({ ...d, mode: m })),
    templates, saveTemplate,
    useTemplate: (source: LogForm) => startDraft(repeat(source)),
    logPlan: (slot: PlannedSession) => startDraft({
      ...blankSession, date: slot.date, when: slot.time, gi: slot.gi, durationMin: slot.durationMin,
    }),
    removeTemplate: (name: string) => {
      if (confirm('Remove template “' + name + '”?')) setDraft(d => ({ ...d, templates: d.templates.filter(t => t.name !== name) }))
    },
  }
}

export type Logbook = ReturnType<typeof useLogbook>
