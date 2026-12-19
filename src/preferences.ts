import { canonicalTags } from './curriculum'
import type { AppData, StateClocks } from './types'
import type { RemoteState } from './sync'

const fields = ['focus', 'tagList', 'settings'] as const

export function readClocks(value: unknown, fallback: number): StateClocks {
  const v = value as Partial<StateClocks> | null
  const clock = (key: keyof StateClocks) => {
    const n = v?.[key]
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= fallback ? n : fallback
  }
  return { focus: clock('focus'), tagList: clock('tagList'), settings: clock('settings') }
}

export function editPreference<K extends keyof StateClocks>(d: AppData, key: K, value: AppData[K], now: number): AppData {
  const stamp = Math.max(now, d.stateUpdatedAt + 1)
  const clocks = { ...readClocks(d.clocks, d.stateUpdatedAt), [key]: stamp }
  return { ...d, [key]: value, clocks, stateUpdatedAt: stamp }
}

export function preferences(d: AppData) {
  return { focus: d.focus, settings: d.settings, tagList: d.tagList, clocks: readClocks(d.clocks, d.stateUpdatedAt) }
}

export function samePreferences(d: AppData, remote: RemoteState) {
  const clocks = readClocks(remote.clocks, remote.updatedAt)
  const local = preferences(d)
  return fields.every(k => local.clocks[k] === clocks[k] && JSON.stringify(d[k]) === JSON.stringify(remote[k]))
}

export function mergePreferences(d: AppData, remote: RemoteState | null): AppData {
  if (!remote) return d
  const a = readClocks(d.clocks, d.stateUpdatedAt)
  const b = readClocks(remote.clocks, remote.updatedAt)
  const clocks = {
    focus: Math.max(a.focus, b.focus),
    tagList: Math.max(a.tagList, b.tagList),
    settings: Math.max(a.settings, b.settings),
  }
  // The server breaks exact ties. Never union the default vocabulary of a
  // device which hasn't touched its tags. Preserve concurrent additions.
  let tagList = b.tagList >= a.tagList ? remote.tagList : d.tagList
  if (a.tagList && b.tagList && (d.clocks || remote.clocks)) {
    tagList = canonicalTags([...remote.tagList, ...d.tagList])
  }
  const next = {
    ...d, clocks, tagList,
    focus: b.focus >= a.focus ? remote.focus : d.focus,
    settings: b.settings >= a.settings ? remote.settings : d.settings,
    stateUpdatedAt: Math.max(d.stateUpdatedAt, remote.updatedAt),
  }
  if (samePreferences(next, remote)) next.stateUpdatedAt = remote.updatedAt
  else next.stateUpdatedAt = Math.max(next.stateUpdatedAt, remote.updatedAt + 1)
  return d.stateUpdatedAt === next.stateUpdatedAt &&
    JSON.stringify(preferences(d)) === JSON.stringify(preferences(next)) ? d : next
}
