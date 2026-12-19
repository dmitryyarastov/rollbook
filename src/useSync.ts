import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SYNC_ENABLED } from './config'
import { enqueue } from './outbox'
import { syncRunner } from './syncRunner'
import type { Progress, Update } from './syncRunner'
import type { AppData } from './types'

export function useSync(data: AppData, update: Update, failed: boolean) {
  const [progress, setProgress] = useState<Progress>({ status: SYNC_ENABLED ? 'syncing' : 'disabled' })
  const latest = useRef(data)
  const runner = useRef<ReturnType<typeof syncRunner>>()
  useLayoutEffect(() => { latest.current = data }, [data])

  useEffect(() => {
    if (!SYNC_ENABLED || failed) return
    const sync = syncRunner(() => latest.current, update, setProgress, () => navigator.onLine)
    runner.current = sync
    const retry = () => sync.request()
    const visible = () => { if (document.visibilityState === 'visible') sync.visible() }
    window.addEventListener('online', retry)
    window.addEventListener('offline', retry)
    document.addEventListener('visibilitychange', visible)
    retry()
    return () => {
      sync.dispose()
      runner.current = undefined
      window.removeEventListener('online', retry)
      window.removeEventListener('offline', retry)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [update, failed])

  const change = useCallback((fn: Parameters<Update>[0]) => {
    update(current => SYNC_ENABLED ? enqueue(current, fn(current)) : fn(current))
    runner.current?.request(2000)
  }, [update])

  return {
    change,
    progress: failed ? { status: 'disabled' as const } : progress,
    retrySync: () => runner.current?.request(),
  }
}
