import { useEffect, useMemo, useState } from 'react'
import { TabBar } from './components/TabBar'
import { autoTitle, resolveWhen, toHhmm, toIso } from './dates'
import { demoData } from './demo'
import { Home } from './screens/Home'
import { Log } from './screens/Log'
import { Progress } from './screens/Progress'
import { Sessions } from './screens/Sessions'
import { Techniques } from './screens/Techniques'
import { canonicalTag, canonicalTags, orderTagsByCurriculum } from './curriculum'
import { withSessionTags } from './stats'
import { emptyData, persist, readHistory, uid, useAppData } from './store'
import type { Snapshot } from './store'
import { Backups, EmergencyExport, restore } from './components/Backups'
import { specBreakdownSum } from './specific'
import { useSync } from './useSync'
import { isPromotionDate, isValidRank } from './belts'
import type { Rank } from './belts'
import type { CompForm, Competition, FocusGoal, GiFilter, LogForm, LogMode, Promotion, Session, Tab } from './types'

declare global {
  interface Window {
    rollbook?: { seed: () => void; clear: () => void }
  }
}

function useTodayIso(): string {
  const [iso, setIso] = useState(() => toIso(new Date()))
  useEffect(() => {
    const t = setInterval(() => setIso(toIso(new Date())), 60_000)
    return () => clearInterval(t)
  }, [])
  return iso
}

const EMPTY_FORM: LogForm = {
  rolls: 0,
  specClosed: 0,
  specMount: 0,
  specOpen: 0,
  specSide: 0,
  specBack: 0,
  specTurtle: 0,
  roundMin: 5,
  durationMin: 60,
  intensity: 3,
  gi: true,
  tags: [],
  when: null,
}
const EMPTY_COMP_FORM: CompForm = { name: '', gi: true, cardio: 0, placement: 'none', workedWell: '', didntWork: '', matches: [], tags: [] }

export default function App() {
  const [initial] = useState(readHistory)
  const [error, setError] = useState(false)
  if (!initial.data) {
    return <main className="screen">
      <h1 className="screen-title">Recover training history</h1>
      <p role="alert">Local history could not be loaded. Writes and sync are paused.
        Check storage access or restore a backup.</p>
      <button className="save-btn" onClick={() => location.reload()}>Retry loading</button>
      <Backups damaged={initial.raw} onRestore={backup => {
        try {
          persist(backup, initial.raw, true)
          location.reload()
        } catch {
          setError(true)
        }
      }} />
      {error && <p role="alert">Restore failed. Check available storage and download the original before retrying.</p>}
    </main>
  }
  return <Tracker initial={{ data: initial.data, raw: initial.raw }} />
}

function Tracker({ initial }: { initial: Snapshot }) {
  const { data, update, failed, retry } = useAppData(initial)
  const { status: syncStatus, requestPush } = useSync(data, update)
  const todayIso = useTodayIso()
  const [tab, setTab] = useState<Tab>('dash')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [filter, setFilter] = useState<GiFilter>('All')
  const [form, setForm] = useState<LogForm>(EMPTY_FORM)
  const [logMode, setLogMode] = useState<LogMode>('training')
  const [compForm, setCompForm] = useState<CompForm>(EMPTY_COMP_FORM)
  const [saved, setSaved] = useState(false)

  // Demo/reset helpers for trying the app: window.rollbook.seed() / .clear()
  useEffect(() => {
    window.rollbook = {
      seed: () => update(() => demoData(toIso(new Date()))),
      clear: () => update(() => emptyData()),
    }
    return () => {
      delete window.rollbook
    }
  }, [update])

  // Switching away from Log clears the saved confirmation (per the handoff).
  const pickTab = (t: Tab) => {
    setTab(t)
    setSaved(false)
  }

  // A recent-session tap on Home opens Sessions with that row expanded;
  // on Sessions itself the same tap toggles the accordion.
  const openSession = (id: string) => {
    setExpandedId((cur) => (tab === 'history' && cur === id ? null : id))
    setTab('history')
  }

  const patchForm = (patch: Partial<LogForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    setSaved(false)
  }

  const patchComp = (patch: Partial<CompForm>) => {
    setCompForm((f) => ({ ...f, ...patch }))
    setSaved(false)
  }

  // Both forms keep their state across a mode switch; only the confirmation clears.
  const pickMode = (m: LogMode) => {
    setLogMode(m)
    setSaved(false)
  }

  // Form state lives here, so every Log keystroke re-renders App; the tag
  // ordering only actually depends on the data.
  const logTagList = useMemo(
    () => orderTagsByCurriculum(withSessionTags(data.tagList, data.sessions)),
    [data.tagList, data.sessions],
  )

  const saveSession = () => {
    const now = new Date()
    // The picked class time resolves to its most recent occurrence, so an
    // evening session logged the next morning lands on the right day.
    const start = resolveWhen(now, form.when)
    const session: Session = {
      id: uid(),
      date: toIso(start),
      createdAt: now.getTime(),
      updatedAt: now.getTime(),
      title: autoTitle(start),
      gi: form.gi,
      rolls: form.rolls,
      // Stored total stays in lockstep with the typed breakdown.
      specific: specBreakdownSum(form),
      specClosed: form.specClosed,
      specMount: form.specMount,
      specOpen: form.specOpen,
      specSide: form.specSide,
      specBack: form.specBack,
      specTurtle: form.specTurtle,
      // Submission counting retired from the UI; historical rows keep theirs.
      subsFor: 0,
      subsAgainst: 0,
      roundMin: form.roundMin,
      durationMin: form.durationMin,
      intensity: form.intensity,
      tags: canonicalTags(form.tags),
      time: toHhmm(start),
    }
    update((d) => ({ ...d, sessions: [...d.sessions, session] }))
    // `when` resets too: a stale picked time would silently re-date the next
    // session. Gi/roundMin stay because they are sticky preferences; duration
    // and intensity reset because they are facts about this particular class.
    setForm((f) => ({
      ...f,
      rolls: 0,
      specClosed: 0,
      specMount: 0,
      specOpen: 0,
      specSide: 0,
      specBack: 0,
      specTurtle: 0,
      durationMin: EMPTY_FORM.durationMin,
      intensity: EMPTY_FORM.intensity,
      tags: [],
      when: null,
    }))
    setSaved(true)
    requestPush()
  }

  const saveComp = () => {
    const now = new Date()
    const comp: Competition = {
      id: uid(),
      date: toIso(now),
      createdAt: now.getTime(),
      updatedAt: now.getTime(),
      title: compForm.name.trim() || 'Competition',
      gi: compForm.gi,
      cardio: compForm.cardio,
      placement: compForm.placement,
      workedWell: compForm.workedWell.trim(),
      didntWork: compForm.didntWork.trim(),
      matches: compForm.matches.map((m) => ({ ...m, submission: m.submission.trim() })),
      tags: canonicalTags(compForm.tags),
    }
    update((d) => ({ ...d, competitions: [...d.competitions, comp] }))
    setCompForm((f) => ({ ...EMPTY_COMP_FORM, gi: f.gi }))
    setSaved(true)
    requestPush()
  }

  // A new name enters in its canonical spelling (an alias of a known tag folds
  // into that tag, so "slx" never becomes a second leaf beside Single leg X).
  const addTag = (name: string) => {
    const tag = canonicalTag(name)
    const stamp = Date.now()
    update((d) =>
      tag === '' || d.tagList.some((t) => t.toLowerCase() === tag.toLowerCase())
        ? d
        : { ...d, tagList: [...d.tagList, tag], stateUpdatedAt: stamp },
    )
    requestPush()
  }

  // A promotion (or a correction) is a new rank event — never an edit.
  const addPromotion = (rank: Rank, dateIso: string) => {
    if (!isValidRank(rank) || !isPromotionDate(dateIso, todayIso)) return
    const now = Date.now()
    const promotion: Promotion = {
      id: uid(),
      date: dateIso,
      createdAt: now,
      updatedAt: now,
      belt: rank.belt,
      stripes: rank.stripes,
    }
    update((d) => ({ ...d, promotions: [...d.promotions, promotion] }))
    requestPush()
  }

  const setFocus = (focus: FocusGoal) => {
    const stamp = Date.now()
    update((d) => ({ ...d, focus, stateUpdatedAt: stamp }))
    requestPush()
  }

  return (
    <div className="app">
      {failed && <div className="storage-warning" role="alert">
        Changes not saved on this device. Export before closing. Check storage space and other open tabs.
        <button onClick={retry}>Retry</button><EmergencyExport data={data} />
      </div>}
      {/* Keyed by tab so scroll position resets on switch (per the handoff). */}
      <main className="screens" key={tab}>
        {tab === 'dash' && (
          <Home
            data={data}
            todayIso={todayIso}
            syncStatus={failed ? 'disabled' : syncStatus}
            backups={<Backups data={data} onRestore={backup => {
              update(current => restore(current, backup))
              requestPush()
            }} />}
            onSeeAll={() => pickTab('history')}
            onOpenSession={openSession}
            onChangeFocus={setFocus}
          />
        )}
        {tab === 'history' && (
          <Sessions
            data={data}
            filter={filter}
            onFilter={setFilter}
            expandedId={expandedId}
            onToggle={openSession}
          />
        )}
        {tab === 'log' && (
          <Log
            form={form}
            onPatch={patchForm}
            mode={logMode}
            onMode={pickMode}
            compForm={compForm}
            onPatchComp={patchComp}
            onSaveComp={saveComp}
            tagList={logTagList}
            onAddTag={addTag}
            onSave={saveSession}
            saved={saved && !failed}
          />
        )}
        {tab === 'tech' && <Techniques data={data} todayIso={todayIso} onChangeFocus={setFocus} />}
        {tab === 'progress' && <Progress data={data} todayIso={todayIso} onAddPromotion={addPromotion} />}
      </main>
      <TabBar tab={tab} onPick={pickTab} />
    </div>
  )
}
