import { useEffect, useMemo, useState } from 'react'
import { historyFacts, restorePlan, validSnapshot } from '../backup'
import { EXPORT_LOG, exportFile, historyDigest, inspectFile, readExportLog } from '../backupFile'
import type { ExportLog, InspectedBackup } from '../backupFile'
import { toIso } from '../dates'
import { emptyData, ORIGINAL, PREVIOUS, STORAGE_KEY } from '../store'
import type { AppData } from '../types'

export { restore } from '../backup'

function download(raw: string, name: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
  link.href = url
  link.download = 'rollbook-' + name + '-' + toIso(new Date()) + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

interface Props {
  data?: AppData
  damaged?: string | null
  failed?: boolean
  isCurrent?: () => boolean
  onRestore: (backup: AppData) => void | false
}

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function count(n: number, word: string) {
  return n + ' ' + word + (n === 1 ? '' : 's')
}

function when(at: number) {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function Health({ data, log, previous, failed }: {
  data: AppData; log?: ExportLog; previous: string | null; failed?: boolean
}) {
  const facts = useMemo(() => historyFacts(data), [data])
  const [digest, setDigest] = useState<string>()
  useEffect(() => {
    if (!log) return
    let ignore = false
    setDigest(undefined)
    historyDigest(data).then(value => { if (!ignore) setDigest(value) },
      () => { if (!ignore) setDigest('') })
    return () => { ignore = true }
  }, [data, log])
  const stored = read(STORAGE_KEY)
  const valid = useMemo(() => stored !== null && validSnapshot(stored), [stored])
  const fallback = useMemo(() => previous === null ? 'None' : validSnapshot(previous) ? 'Valid' : 'Unreadable', [previous])
  return <section className="backup-health">
    <div className="kicker">Backup health</div>
    <div className="analysis-line">Local history<strong>{failed ? 'Unsaved changes' :
      stored === null ? 'No saved copy' : valid ? 'Valid' : 'Unreadable'}</strong></div>
    <div className="analysis-line">Previous save<strong>{fallback}</strong></div>
    <div className="analysis-line">Pending sync items<strong>{facts.pending}</strong></div>
    <p>{count(facts.sessions, 'active session')} · {count(facts.competitions, 'competition')} · {count(data.promotions.length, 'promotion')}</p>
    {facts.first && <p className="analysis-caption">{facts.first === facts.last ? 'Session date · ' + facts.first : 'Session dates · ' + facts.first + ' – ' + facts.last}</p>}
    {facts.inconsistent > 0 && <p role="alert">Review {count(facts.inconsistent, 'session')} where typed rounds exceed the positional total.</p>}
    <div className="report-row" role="status">
      {!log ? 'No JSON export recorded in this browser.' : <>
        <div>Last export requested · {when(log.at)}</div>
        <strong>{digest === undefined ? 'Checking history…' : !digest ? 'Unable to compare history.' :
          digest === log.digest ? 'History matches that export.' : 'History changed since that export.'}</strong>
      </>}
    </div>
    <p className="analysis-caption">{facts.privateRows} device-only {facts.privateRows === 1 ? 'entry' : 'entries'}. Keep a private copy of the plain-text JSON.
      Select a downloaded file below to verify it without restoring.</p>
  </section>
}

type Preview = InspectedBackup & { source: string; base?: AppData }

function RestorePreview({ data, preview, confirm, cancel, refresh, failed }: {
  data?: AppData
  preview: Preview
  confirm: () => void
  cancel: () => void
  refresh: () => void
  failed?: boolean
}) {
  const backup = preview.data
  const plan = useMemo(() => restorePlan(data ?? emptyData(), backup), [data, backup])
  const info = historyFacts(backup)
  const changed = data !== preview.base
  const canRestore = !data || plan.changes
  return <section className="backup-preview report-row">
    <div className="kicker">Restore preview</div>
    <p>{preview.source}</p>
    <p>{preview.exportedAt ? 'Checksum verified · ' + when(preview.exportedAt) :
      'Structure verified · No checksum in this copy.'}</p>
    <p className="analysis-caption">Backup contains {count(backup.sessions.length, 'session')}, {count(backup.competitions.length, 'competition')} and {count(backup.promotions.length, 'promotion')}. Journal entries: {backup.journal?.length ?? 0}. Event plans: {backup.eventPlans?.length ?? 0}.
      Recovery check-ins: {backup.recovery?.length ?? 0}.</p>
    {info.first && <p className="analysis-caption">Active sessions · {info.first} – {info.last}</p>}
    {info.inconsistent > 0 && <p role="alert">Typed rounds exceed the positional total in {count(info.inconsistent, 'session')}.</p>}
    <table className="training-split" aria-label="Restore comparison">
      <thead><tr><th>Records</th><th>Add</th><th>Same</th><th>Conflict</th></tr></thead>
      <tbody>{plan.rows.map(r => <tr key={r.label}>
        <th>{r.label}</th><td>{r.added}</td><td>{r.identical}</td><td>{r.conflicts}</td>
      </tr>)}</tbody>
    </table>
    <p>{count(plan.added, 'new record')}. {plan.hidden > 0 && <>{plan.hidden} will stay deleted. </>}
      {plan.conflicts > 0 && <>Local data takes priority for {count(plan.conflicts, 'conflicting record')}.</>}</p>
    {(plan.added > 0 || plan.conflicts > 0) && <details className="backup-details">
      <summary>Review additions and conflicts</summary>
      {plan.rows.map(row => row.details.length > 0 && <div key={row.label}>
        <strong>{row.label}</strong>
        {row.details.map((item, i) => <p key={i}>{item.date} · {item.name} · {item.conflict ? 'Keep local' : 'Add'}</p>)}
      </div>)}
    </details>}
    <p className="analysis-caption">{plan.fresh ? 'Preferences, goals and plans will come from this copy.' :
      plan.different ? 'Preferences differ. Your current settings, goals and plans stay in place.' : 'Preferences match.'}</p>
    {!data && <p>This replaces the unreadable local history. The original, if present, stays archived.</p>}
    {canRestore && <p className="analysis-caption">Restored training records can sync. Journal entries, event plans and check-ins stay local.</p>}
    {failed ? <p role="alert">Resolve the save warning before restoring.</p> :
      changed ? <>
        <p role="alert">Local history changed. Review the updated counts before continuing.</p>
        <button onClick={refresh}>Review updated preview</button>
      </> : canRestore ? <button className="backup-confirm" onClick={confirm}>Confirm restore</button> :
        <p role="status">Nothing to add. No changes made.</p>}
    <button onClick={cancel}>{canRestore ? 'Cancel' : 'Close preview'}</button>
  </section>
}

function BackupPanel({ data, damaged, failed, isCurrent, onRestore }: Props) {
  const [preview, setPreview] = useState<Preview>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState(() => readExportLog(read(EXPORT_LOG)))
  const archived = damaged ?? read(ORIGINAL)
  const previous = read(PREVIOUS)

  async function inspect(source: File | string) {
    setBusy(true)
    setPreview(undefined)
    setMessage('')
    try {
      const fromDisk = typeof source === 'string'
      const file = await inspectFile(fromDisk ? source : await source.text())
      setPreview({ ...file, source: fromDisk ? 'Previous save' : source.name, base: data })
    } catch (error) {
      setMessage((error instanceof Error ? error.message : 'Cannot read this backup.') + ' No changes made.')
    } finally {
      setBusy(false)
    }
  }

  async function exportCopy(snapshot: AppData) {
    setBusy(true)
    setMessage('')
    try {
      const file = await exportFile(snapshot, Date.now()).catch(() => undefined)
      download(file?.raw ?? JSON.stringify(snapshot), 'backup')
      if (file) {
        setLog(file.log)
        try { localStorage.setItem(EXPORT_LOG, JSON.stringify(file.log)) } catch {
          setMessage('Download requested. Could not save the export time in this browser.')
        }
      } else setMessage('Download requested without a checksum. Verification is unavailable here.')
    } catch {
      setMessage('Download failed. Check your browser settings and try again.')
    } finally {
      setBusy(false)
    }
  }

  function confirm() {
    if (!preview || failed || preview.base !== data) return
    if (isCurrent && !isCurrent()) {
      setMessage('Storage changed or is unavailable. Reload before restoring. No changes made.')
      setPreview(undefined)
      return
    }
    if (onRestore(preview.data) === false) return
    setPreview(undefined)
    setMessage('Backup processed. Check the save status before closing.')
  }

  return <>
    {data && <>
      <Health data={data} log={log} previous={previous} failed={failed} />
      <button disabled={busy} onClick={() => exportCopy(data)}>Export JSON</button>
    </>}
    {archived !== null && <button onClick={() => download(archived, 'original')}>Download original data</button>}
    {previous !== null && <button disabled={busy} onClick={() => inspect(previous)}>Review previous save</button>}
    <label>Import your Rollbook JSON
      <input type="file" accept=".json,application/json" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void inspect(file)
      }} />
    </label>
    {preview && <RestorePreview data={data} preview={preview} confirm={confirm} failed={failed}
      refresh={() => setPreview({ ...preview, base: data })} cancel={() => setPreview(undefined)} />}
    <div role="status">{busy ? 'Checking backup…' : message}</div>
  </>
}

export function Backups(props: Props) {
  const [open, show] = useState(!props.data)
  return <details className="card backups" open={open} onToggle={e => show(e.currentTarget.open)}>
    <summary>Backup &amp; recovery</summary>
    {open && <BackupPanel {...props} />}
  </details>
}

export function EmergencyExport({ data }: { data: AppData }) {
  return <button onClick={() => download(JSON.stringify(data), 'unsaved')}>Export JSON</button>
}
