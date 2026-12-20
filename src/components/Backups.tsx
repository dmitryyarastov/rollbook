import { restoreJournal } from '../journal'
import { useState } from 'react'
import { toIso } from '../dates'
import { decode, ORIGINAL, PREVIOUS } from '../store'
import type { AppData } from '../types'

function download(raw: string, name: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
  link.href = url
  link.download = 'rollbook-' + name + '-' + toIso(new Date()) + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function missing<T extends { id: string }>(current: T[], incoming: T[]) {
  const ids = new Set(current.map(r => r.id))
  return incoming.filter(r => !ids.has(r.id))
}

// Re-evaluate against the latest state if a pull completed during preview.
export function restore(current: AppData, backup: AppData): AppData {
  const fresh = !current.sessions.length && !current.competitions.length && !current.promotions.length &&
    !current.stateUpdatedAt && !current.journal?.length && !current.eventPlans?.length && !current.recovery?.length
  const days = new Set(current.recovery?.map(entry => entry.date))
  if (fresh) return { ...backup, pending: current.pending }
  return {
    ...current,
    ...(backup.recovery?.length && {
      recovery: (current.recovery ?? []).concat(backup.recovery.filter(entry => !days.has(entry.date))),
    }),
    ...(backup.eventPlans?.length && {
      eventPlans: (current.eventPlans ?? []).concat(missing(current.eventPlans ?? [], backup.eventPlans)),
    }),
    ...(backup.journal?.length && { journal: restoreJournal(current.journal ?? [], backup.journal) }),
    sessions: current.sessions.concat(missing(current.sessions, backup.sessions)),
    competitions: current.competitions.concat(missing(current.competitions, backup.competitions)),
    promotions: current.promotions.concat(missing(current.promotions, backup.promotions)),
  }
}

interface Props {
  data?: AppData
  damaged?: string | null
  onRestore: (backup: AppData) => void
}

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

export function Backups({ data, damaged, onRestore }: Props) {
  const [preview, setPreview] = useState<AppData>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const archived = damaged ?? read(ORIGINAL)
  const previous = read(PREVIOUS)
  async function inspect(source: File | string) {
    setBusy(true)
    setPreview(undefined)
    setMessage('')
    try {
      setPreview(decode(typeof source === 'string' ? source : await source.text()))
    } catch {
      setMessage('Cannot read this backup. No changes made.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="card backups" open={!data || undefined}>
      <summary>Backup &amp; recovery</summary>
      {data && <button onClick={() => download(JSON.stringify(data), 'backup')}>Export JSON</button>}
      {(!!data?.journal?.length || !!data?.eventPlans?.length || !!data?.recovery?.length) &&
        <p>JSON includes journal entries, event plans and recovery check-ins in plain text. Keep backups private.</p>}
      {archived !== null && <button onClick={() => download(archived, 'original')}>Download original data</button>}
      {previous !== null && <button disabled={busy} onClick={() => inspect(previous)}>Review previous save</button>}
      <label>Import your Rollbook JSON
        <input type="file" accept=".json,application/json" disabled={busy} onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void inspect(file)
        }} />
      </label>
      {preview && <>
        <p>Backup contains {preview.sessions.length} sessions, {preview.competitions.length} competitions
          and {preview.promotions.length} promotions. Journal entries: {preview.journal?.length ?? 0}. Event plans: {preview.eventPlans?.length ?? 0}.
          Recovery check-ins: {preview.recovery?.length ?? 0}.</p>
        <p>{data ? 'Existing records, weekly reflections and same-day check-ins take priority. Preferences restore only on a fresh device.'
          : 'This becomes your local history. The unreadable original stays archived.'} Restored records
          can sync to your connected account.</p>
        <button onClick={() => {
          onRestore(preview)
          setPreview(undefined)
          setMessage('Backup processed. Check the save status before closing.')
        }}>Confirm restore</button>
        <button onClick={() => setPreview(undefined)}>Cancel</button>
      </>}
      <div role="status">{message}</div>
    </details>
  )
}

export function EmergencyExport({ data }: { data: AppData }) {
  return <button onClick={() => download(JSON.stringify(data), 'unsaved')}>Export JSON</button>
}
