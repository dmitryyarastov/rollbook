import { plan, send } from './outbox'
import { mergeAppData, pullAll } from './sync'
import type { AppData } from './types'

export type Status = 'disabled' | 'syncing' | 'synced' | 'pending' | 'offline' | 'error' | 'partial'
export interface Progress { status: Status; missing?: string; count?: number }
export type Update = (fn: (d: AppData) => AppData) => void

/** Single flight. A save during IO invalidates this cycle's acknowledgement. */
export function syncRunner(
  read: () => AppData,
  update: Update,
  report: (progress: Progress) => void,
  online: () => boolean,
  f: typeof fetch = fetch,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = false
  let disposed = false
  let revision = 0
  let failures = 0
  let lastStart = 0

  function schedule(delay: number) {
    clearTimeout(timer)
    if (!disposed && !active && online()) timer = setTimeout(run, delay)
  }

  async function run() {
    if (disposed || active) return
    if (!online()) return report({ status: 'offline' })
    active = true
    const start = revision
    lastStart = Date.now()
    report({ status: 'syncing' })
    let count = read().pending?.length ?? 0
    try {
      const remote = await pullAll(f)
      if (disposed || start !== revision) return
      const snapshot = read()
      const merged = mergeAppData(snapshot, remote)
      const work = plan(merged, remote)
      const remaining = new Set(work.pending)
      count = remaining.size
      try {
        for (const write of work.writes) {
          if (disposed || start !== revision) return
          report({ status: 'syncing', count: remaining.size })
          await send(write, f)
          for (const token of write.keys) remaining.delete(token)
          count = remaining.size
        }
      } finally {
        if (!disposed && start === revision) {
          update(current => {
            // Never apply a stale snapshot over another local action.
            if (current !== snapshot) return mergeAppData(current, remote)
            if (!remaining.size && !current.pending?.length) return merged
            return { ...merged, pending: [...remaining] }
          })
        }
      }
      if (disposed || start !== revision) return
      if (remote.unavailable?.length) {
        report({ status: 'partial', missing: remote.unavailable.join(', '), count })
        failures++
      } else {
        failures = 0
        report({ status: 'synced' })
      }
    } catch {
      if (!disposed && start === revision) {
        failures++
        report({ status: online() ? 'error' : 'offline', count })
      }
    } finally {
      active = false
      if (start !== revision) schedule(0)
      else if (failures) schedule(Math.min(300000, 2000 * 2 ** Math.min(8, failures - 1)))
    }
  }

  function request(delay = 0) {
    if (disposed) return
    revision++
    report({ status: !online() ? 'offline' : delay ? 'pending' : 'syncing' })
    schedule(delay)
  }

  return {
    request,
    visible: () => { if (Date.now() - lastStart >= 60000 && !active) request() },
    dispose() { disposed = true; clearTimeout(timer) },
  }
}
