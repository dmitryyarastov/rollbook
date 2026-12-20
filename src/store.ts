import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { decode, emptyData } from './historyCodec'
import type { AppData } from './types'

export { decode, DEFAULT_TAGS, emptyData, normalize } from './historyCodec'

export const STORAGE_KEY = 'rollbook:v1'
export const PREVIOUS = STORAGE_KEY + ':previous'
export const ORIGINAL = STORAGE_KEY + ':unreadable'

export interface Snapshot { raw: string | null; data: AppData }

export function readHistory() {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null && localStorage.getItem(PREVIOUS) !== null) return { raw, data: null }
    return { raw, data: raw === null ? emptyData() : decode(raw) }
  } catch {
    return { raw, data: null }
  }
}

// Write the exact previous bytes first. Failed writes leave the primary intact.
export function persist(data: AppData, expected: string | null, recovery = false) {
  const raw = JSON.stringify(data)
  decode(raw)
  if (localStorage.getItem(STORAGE_KEY) !== expected) throw new Error('History changed in another window.')
  // Acknowledgements alone must not displace the user's last recovery copy.
  if (expected !== null && expected !== raw && (recovery ||
    JSON.stringify({ ...JSON.parse(expected), pending: undefined }) !== JSON.stringify({ ...data, pending: undefined }))) {
    const key = recovery ? ORIGINAL : PREVIOUS
    if (recovery && localStorage.getItem(key) !== null && localStorage.getItem(key) !== expected) {
      throw new Error('An earlier damaged copy is still archived.')
    }
    localStorage.setItem(key, expected)
  }
  localStorage.setItem(STORAGE_KEY, raw)
  return raw
}

export function useAppData(initial: Snapshot) {
  const [data, setData] = useState(initial.data)
  const last = useRef(initial)
  const [failed, setFailed] = useState(false)
  const update = useCallback((fn: (d: AppData) => AppData) => setData(fn), [])
  const retry = useCallback(() => {
    if (data === last.current.data) return
    try {
      last.current = { raw: persist(data, last.current.raw), data }
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [data])
  useLayoutEffect(retry, [retry])
  const isCurrent = useCallback(() => {
    try { return localStorage.getItem(STORAGE_KEY) === last.current.raw } catch { return false }
  }, [])
  return { data, update, failed, retry, isCurrent }
}

export function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
