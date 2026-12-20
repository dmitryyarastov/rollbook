import { expect, test } from 'vitest'
import { historyFacts, restore, restorePlan, validSnapshot } from './backup'
import { exportFile, historyDigest, inspectFile, readExportLog } from './backupFile'
import { newPlan } from './eventPlans'
import { blankSession, makeSession } from './logging'
import { decode, emptyData } from './store'
import type { AppData, JournalEntry } from './types'

const base = emptyData()
const date = '2026-06-22'
const now = new Date(2026, 5, 22, 12)
const session = makeSession({ ...blankSession, date, rolls: 2 }, now, 's')
const reflection: JournalEntry = { id: 'one', date, kind: 'reflection', body: 'First', next: '', challenge: '' }
const check = { date, sleep: 2, energy: 4, soreness: 1, note: 'Notes' }
const event = { ...newPlan('p', date), name: 'Open' }
const local: AppData = { ...base, sessions: [session], journal: [reflection], recovery: [check],
  eventPlans: [event], pending: ['sessions:s'] }

test('preview and restore agree across missing, matching, hidden and conflicting records', () => {
  const hidden = { ...session, id: 'other', deleted: true, visibilityAt: 1 }
  const backup: AppData = { ...local, sessions: [{ ...session, title: 'Different' }, hidden],
    journal: [{ ...reflection, id: 'other' }], recovery: [{ ...check, sleep: 4 }],
    eventPlans: [event, { ...event, id: 'extra' }], pending: ['foreign'] }
  const before = JSON.stringify(local)
  const plan = restorePlan(local, backup)
  expect(plan).toMatchObject({ added: 2, conflicts: 3, hidden: 1, fresh: false, changes: true })
  expect(plan.rows.find(r => r.label === 'Event plans')).toMatchObject({ identical: 1, added: 1 })
  expect(plan.next.sessions).toEqual([session, hidden])
  expect(plan.next.journal).toEqual([reflection])
  expect(plan.next.recovery).toEqual([check])
  expect(plan.next.pending).toEqual(local.pending)
  expect(restore(local, backup)).toEqual(plan.next)
  expect(restore(plan.next, backup)).toBe(plan.next)
  expect(JSON.stringify(local)).toBe(before)
})

test('a customized legacy profile without training or clocks is not a fresh device', () => {
  const profile = decode(JSON.stringify({ sessions: [], settings: { weeklyGoal: 4 } }))
  expect(restore(profile, local).settings.weeklyGoal).toBe(4)
  expect(restore(base, profile).settings.weeklyGoal).toBe(4)
  expect(restore(base, local).pending).toBeUndefined()
  expect(restore({ ...base, journal: [reflection] }, profile).settings.weeklyGoal).toBe(2)
})

test('current snapshots, previous copies and metadata fail independently', () => {
  expect(validSnapshot(JSON.stringify(local))).toBe(true)
  expect(validSnapshot('{')).toBe(false)
  expect(validSnapshot(JSON.stringify({ sessions: [session, session] }))).toBe(false)
  expect(readExportLog('{')).toBeUndefined()
  expect(readExportLog(JSON.stringify({ at: 1, digest: 'bad' }))).toBeUndefined()
  expect(historyFacts(local)).toMatchObject({ privateRows: 3, sessions: 1, first: date, pending: 1 })
  expect(historyFacts({ ...local, sessions: [{ ...session, specMount: 2, specific: 1 }] }).inconsistent).toBe(1)
})

test('exports verify, decode in older readers and expose no private text in the export log', async () => {
  const { raw, log } = await exportFile(local, +now)
  expect(decode(raw)).toEqual(decode(JSON.stringify(local)))
  expect(await inspectFile(raw)).toEqual({ data: decode(raw), exportedAt: +now })
  expect(readExportLog(JSON.stringify(log))).toEqual(log)
  expect(Object.keys(log).sort()).toEqual(['at', 'digest'])
  expect(await historyDigest({ ...local, pending: [] })).toBe(log.digest)
  expect(await historyDigest({ ...local, recovery: [] })).not.toBe(log.digest)
})

test('a changed file fails verification even when the edited record would otherwise validate', async () => {
  const { raw } = await exportFile(local, +now)
  const parsed = JSON.parse(raw)
  parsed.recovery[0].sleep = 5
  await expect(inspectFile(JSON.stringify(parsed))).rejects.toThrow('Checksum mismatch')
  await expect(inspectFile(JSON.stringify({ ...base, rollbookBackup: null }))).rejects.toThrow('metadata')
  await expect(inspectFile(JSON.stringify({ ...base, rollbookBackup: { version: 99 } }))).rejects.toThrow('metadata')
})

test('legacy files still validate and malformed data reports a useful cause', async () => {
  await expect(inspectFile('{"sessions":[]}')).resolves.toMatchObject({ data: base })
  await expect(inspectFile('{')).rejects.toThrow('Invalid JSON')
  await expect(inspectFile('{}')).rejects.toThrow('Rollbook JSON')
  await expect(inspectFile(JSON.stringify({ sessions: [session, session] }))).rejects.toThrow('Duplicate ID')
  await expect(inspectFile(JSON.stringify({ ...base, recovery: [check, check] }))).rejects.toThrow('Duplicate date')
  await expect(inspectFile(JSON.stringify({ ...base, competitions: [{}] }))).rejects.toThrow('competitions')
  await expect(inspectFile(JSON.stringify({ ...base, settings: { weeklyGoal: -1 } }))).rejects.toThrow('settings')
})
