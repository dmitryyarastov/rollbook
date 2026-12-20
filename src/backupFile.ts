import { stable } from './backup'
import { decode } from './historyCodec'
import type { AppData } from './types'

export const EXPORT_LOG = 'rollbook:v1:lastExport'
export interface ExportLog { at: number; digest: string }
export interface InspectedBackup { data: AppData; exportedAt?: number }

const timestamp = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(stable(value))
  const result = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(result), n => n.toString(16).padStart(2, '0')).join('')
}

// Sync acknowledgements alone do not make an external copy outdated.
export function historyDigest(data: AppData) {
  return digest({ ...data, pending: undefined })
}

export function readExportLog(raw: string | null): ExportLog | undefined {
  if (raw === null) return
  try {
    const value = JSON.parse(raw)
    if (timestamp(value?.at) && typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest)) {
      return { at: value.at, digest: value.digest }
    }
  } catch { /* Metadata never blocks recovery. */ }
}

// Keep the history at the root so older versions can still decode the file.
export async function exportFile(data: AppData, at: number) {
  const version = 1
  const checksum = await digest({ version, at, data })
  const raw = JSON.stringify({ ...data, rollbookBackup: { version, at, checksum } })
  return { raw, log: { at, digest: await historyDigest(data) } }
}

function issue(value: unknown) {
  if (!value || typeof value !== 'object' || !('sessions' in value)) return 'Expected a Rollbook JSON backup.'
  const fields = ['sessions', 'competitions', 'promotions', 'journal', 'eventPlans', 'recovery', 'settings', 'focus', 'tagList']
  for (const field of fields) {
    const rows = (value as Record<string, unknown>)[field]
    if (rows === undefined) continue
    try { decode(JSON.stringify({ sessions: [], [field]: rows })) } catch {
      const name = field === 'eventPlans' ? 'event plans' : field === 'tagList' ? 'technique tags' : field
      if (Array.isArray(rows)) {
        const ids = new Set<string>()
        for (const row of rows) {
          const id = field === 'recovery' ? row?.date : row?.id
          if (typeof id !== 'string') continue
          if (ids.has(id)) return 'Duplicate ' + (field === 'recovery' ? 'date' : 'ID') + ' in ' + name + '.'
          ids.add(id)
        }
      }
      return 'Invalid records in ' + name + '.'
    }
  }
  return 'Invalid Rollbook history.'
}

export async function inspectFile(raw: string): Promise<InspectedBackup> {
  let value
  try { value = JSON.parse(raw) } catch { throw new Error('Invalid JSON. The file may be incomplete.') }
  let exportedAt: number | undefined
  if (value && typeof value === 'object' && 'rollbookBackup' in value) {
    const { rollbookBackup: stamp, ...data } = value
    if (stamp?.version !== 1 || !timestamp(stamp.at) || typeof stamp.checksum !== 'string') {
      throw new Error('Unsupported or damaged backup metadata.')
    }
    if (!globalThis.crypto?.subtle) throw new Error('Open Rollbook over HTTPS to verify this backup.')
    const actual = await digest({ version: 1, at: stamp.at, data })
    if (stamp.checksum !== actual) throw new Error('Checksum mismatch. Choose an unchanged export.')
    exportedAt = stamp.at
  }
  try { return { data: decode(raw), exportedAt } } catch { throw new Error(issue(value)) }
}
