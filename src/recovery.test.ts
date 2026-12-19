import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { demoData } from './demo'
import { restore } from './components/Backups'
import { decode, emptyData, ORIGINAL, persist, PREVIOUS, readHistory, STORAGE_KEY } from './store'

const data = demoData('2026-12-15')
const raw = JSON.stringify(data, null, 2)
const disk = new Map<string, string>()
const write = vi.fn((k: string, v: string) => { disk.set(k, v) })

beforeEach(() => {
  disk.clear()
  write.mockClear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: write })
})
afterEach(() => { vi.unstubAllGlobals() })

it('opens legacy records without rewriting, then rotates exact previous bytes', () => {
  const old = JSON.stringify({ sessions: [{ ...data.sessions[0], updatedAt: undefined, time: undefined }] })
  disk.set(STORAGE_KEY, old)
  const boot = readHistory()
  expect(boot.data?.sessions[0].updatedAt).toBe(data.sessions[0].createdAt)
  expect(write).not.toHaveBeenCalled()
  const next = persist(data, old)
  expect(disk.get(PREVIOUS)).toBe(old)
  expect(readHistory().data).toEqual(data)
  persist({ ...data, stateUpdatedAt: 123 }, next)
  expect(disk.get(PREVIOUS)).toBe(next)
})

it.each(['{', '', '{}', 'null', '{"sessions":[null]}', '{"sessions":[],"promotions":[{}]}'])(
  'blocks startup on damaged data %s and archives before explicit recovery', broken => {
    disk.set(STORAGE_KEY, broken)
    disk.set(PREVIOUS, raw)
    expect(readHistory().data).toBeNull()
    expect(write).not.toHaveBeenCalled()
    persist(decode(raw), broken, true)
    expect(disk.get(ORIGINAL)).toBe(broken)
    expect(disk.get(PREVIOUS)).toBe(raw)
    expect(readHistory().data).toEqual(data)
  })

it('offers the fallback when the primary disappears', () => {
  expect(readHistory().data).toEqual(emptyData())
  disk.set(PREVIOUS, raw)
  expect(readHistory().data).toBeNull()
})

it('blocks startup when storage access is denied', () => {
  vi.stubGlobal('localStorage', { getItem() { throw Error('blocked') } })
  expect(readHistory().data).toBeNull()
})

it.each([PREVIOUS, STORAGE_KEY])('leaves the current history intact on quota failure at %s', key => {
  disk.set(STORAGE_KEY, raw)
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k),
    setItem(k: string, v: string) {
      if (k === key) throw Error('quota')
      disk.set(k, v)
    },
  })
  expect(() => persist(emptyData(), raw)).toThrow('quota')
  expect(disk.get(STORAGE_KEY)).toBe(raw)
})

it('retains the previous save when only pending sync keys change', () => {
  const previous = JSON.stringify(emptyData())
  disk.set(STORAGE_KEY, previous)
  const queued = persist({ ...data, pending: ['sessions:one'] }, previous)
  persist({ ...data, pending: [] }, queued)
  expect(disk.get(PREVIOUS)).toBe(previous)
})

it('refuses stale writes', () => {
  disk.set(STORAGE_KEY, raw)
  expect(() => persist(emptyData(), null)).toThrow()
  expect(write).not.toHaveBeenCalled()
})

it('rejects duplicates and invalid nested matches before import', () => {
  const s = data.sessions[0]
  expect(() => decode(JSON.stringify({ sessions: [s, s] }))).toThrow()
  expect(() => decode(JSON.stringify({ ...data, competitions: [{ ...data.competitions[0], matches: [{}] }] }))).toThrow()
})

it('round trips history and restores missing IDs only, including promotions and competitions', () => {
  const backup = decode(raw)
  expect(restore(emptyData(), backup)).toEqual(data)
  const changed = { ...data.sessions[0], title: 'Keep this' }
  const current = { ...emptyData(), sessions: [changed], stateUpdatedAt: 123 }
  const merged = restore(current, backup)
  expect(merged).toEqual({ ...current, sessions: [changed, ...data.sessions.slice(1)],
    competitions: data.competitions, promotions: data.promotions })
  expect(restore(merged, backup)).toEqual(merged)
})
