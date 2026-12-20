import { useEffect, useMemo, useState } from 'react'
import { TabBar } from './components/TabBar'
import { toIso } from './dates'
import { demoData } from './demo'
import { Home } from './screens/Home'
import { Log } from './screens/Log'
import type { UpdateGoals } from './components/Goals'
import { Progress, type ProgressStart } from './screens/Progress'
import { clearFilters } from './historySearch'
import { Sessions } from './screens/Sessions'
import { Techniques } from './screens/Techniques'
import { canonicalTag, canonicalTags, orderTagsByCurriculum } from './curriculum'
import { sortByDateDesc, withSessionTags } from './stats'
import { emptyData, persist, readHistory, uid, useAppData } from './store'
import type { Snapshot } from './store'
import { Backups, EmergencyExport, restore } from './components/Backups'
import { activeHistory } from './logging'
import { useLogbook } from './useLogbook'
import { editPreference } from './preferences'
import { useSync } from './useSync'
import { isPromotionDate, isValidRank } from './belts'
import type { Rank } from './belts'
import type { FocusGoal, Promotion, Tab, TechniqueWeek, TrainingPlan } from './types'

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
          return false
        }
      }} />
      {error && <p role="alert">Restore failed. Check available storage and download the original before retrying.</p>}
    </main>
  }
  return <Tracker initial={{ data: initial.data, raw: initial.raw }} />
}

function Tracker({ initial }: { initial: Snapshot }) {
  const { data, update, failed, retry, isCurrent } = useAppData(initial)
  const { progress, change, retrySync } = useSync(data, update, failed)
  const todayIso = useTodayIso()
  const [tab, setTab] = useState<Tab>('dash')
  const [progressStart, setProgressStart] = useState<ProgressStart>()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [filter, setFilter] = useState(clearFilters)
  const log = useLogbook(data, change, setTab)
  const visible = useMemo(() => activeHistory(data), [data])
  const last = useMemo(() => sortByDateDesc(visible.sessions)[0], [visible.sessions])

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

  // A recent-session tap on Home opens Sessions with that row expanded;
  // on Sessions itself the same tap toggles the accordion.
  const openSession = (id: string) => {
    if (tab !== 'history') setFilter(clearFilters)
    setExpandedId((cur) => (tab === 'history' && cur === id ? null : id))
    setTab('history')
  }

  // Form state lives here, so every Log keystroke re-renders App; the tag
  // ordering only actually depends on the data.
  const selectedTags = log.mode === 'comp' ? log.compForm.tags : log.form.tags
  const logTagList = useMemo(
    () => orderTagsByCurriculum(canonicalTags([...withSessionTags(visible.tagList, visible.sessions), ...selectedTags])),
    [visible.tagList, visible.sessions, selectedTags],
  )

  // A new name enters in its canonical spelling (an alias of a known tag folds
  // into that tag, so "slx" never becomes a second leaf beside Single leg X).
  const addTag = (name: string) => {
    const tag = canonicalTag(name)
    const stamp = Date.now()
    change((d) =>
      tag === '' || d.tagList.some((t) => t.toLowerCase() === tag.toLowerCase())
        ? d
        : editPreference(d, 'tagList', [...d.tagList, tag], stamp),
    )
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
    change((d) => ({ ...d, promotions: [...d.promotions, promotion] }))
  }

  const setPlan = (planner: TrainingPlan) => {
    const stamp = Date.now()
    change(d => {
      const { techniqueWeeks, ...settings } = d.settings
      return editPreference(d, 'settings', { ...settings, planner, ...(techniqueWeeks && { techniqueWeeks }) }, stamp)
    })
  }

  const setWeeks = (techniqueWeeks: TechniqueWeek[]) => {
    const stamp = Date.now()
    change(d => editPreference(d, 'settings', { ...d.settings, techniqueWeeks }, stamp))
  }

  const setGoals: UpdateGoals = update => {
    const stamp = Date.now()
    change(d => {
      // Keep the same field order as the settings decoded from app_state.
      const { planner, techniqueWeeks, ...settings } = d.settings
      return editPreference(d, 'settings', {
        ...settings, trainingGoals: update(settings.trainingGoals ?? []), ...(planner && { planner }), ...(techniqueWeeks && { techniqueWeeks }),
      }, stamp)
    })
  }

  const setFocus = (focus: FocusGoal) => {
    const stamp = Date.now()
    change((d) => editPreference(d, 'focus', focus, stamp))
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
            data={visible}
            todayIso={todayIso}
            progress={progress}
            retrySync={retrySync}
            backups={<Backups data={data} failed={failed} isCurrent={isCurrent} onRestore={backup => {
              change(current => restore(current, backup))
            }} />}
            onPlanner={date => { setProgressStart({ view: 'Planner', date }); setTab('progress') }}
            onPreparation={() => { setProgressStart({ view: 'Competition' }); setTab('progress') }}
            onSeeAll={() => { setFilter(clearFilters); setExpandedId(null); setTab('history') }}
            onOpenSession={openSession}
            onChangeFocus={setFocus}
          />
        )}
        {tab === 'history' && (
          <Sessions
            data={data}
            log={log}
            today={todayIso}
            filter={filter}
            onFilter={setFilter}
            expandedId={expandedId}
            onToggle={openSession}
          />
        )}
        {tab === 'log' && (
          <Log log={log} last={last} tagList={logTagList} onAddTag={addTag} today={todayIso} />
        )}
        {tab === 'tech' && <Techniques onWeeks={setWeeks} data={visible} todayIso={todayIso} onChangeFocus={setFocus} />}
        {tab === 'progress' && <Progress
          onRecovery={recovery => update(current => ({ ...current, recovery }))}
          onPlans={eventPlans => update(current => ({ ...current, eventPlans }))}
          onJournal={journal => update(current => ({ ...current, journal }))}
          start={progressStart} onPlan={setPlan} onLogPlan={log.logPlan}
          onGoals={setGoals} data={visible} todayIso={todayIso} onAddPromotion={addPromotion} />}
      </main>
      {!failed && log.action && <div className="log-result" role="status">
        <span>{log.action.message} on this device</span>
        <button onClick={log.undo}>Undo</button>
        <button aria-label="Dismiss" onClick={log.dismiss}>×</button>
      </div>}
      <TabBar tab={tab} onPick={next => { setProgressStart(undefined); setTab(next) }} />
    </div>
  )
}
