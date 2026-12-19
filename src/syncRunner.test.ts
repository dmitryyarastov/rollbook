import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { demoData } from './demo'
import { enqueue } from './outbox'
import { editPreference } from './preferences'
import { decode, emptyData } from './store'
import { pullAll, toRow } from './sync'
import { syncRunner } from './syncRunner'
import type { Progress } from './syncRunner'
import type { AppData } from './types'

const sample = demoData('2026-10-21')
const first = { ...sample.sessions[0], id: 'first' }
const second = { ...first, id: 'second' }
const local = enqueue(emptyData(), { ...emptyData(), sessions: [first] })
const json = (value: unknown) => new Response(JSON.stringify(value))
const tick = (n = 0) => vi.advanceTimersByTimeAsync(n)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function harness(f: typeof fetch, start: AppData = local) {
  const model = { data: start, online: true, progress: { status: 'disabled' } as Progress }
  const sync = syncRunner(() => model.data, fn => { model.data = fn(model.data) },
    p => { model.progress = p }, () => model.online, f)
  return { model, sync }
}

it('recovers over 1000 sessions with a lower server cap and tied timestamps', async () => {
  const rows = Array.from({ length: 1103 }, (_, i) => toRow({ ...first, id: String(i).padStart(4, '0') }))
  const offsets: number[] = []
  const pull = await pullAll(async url => {
    const u = new URL(String(url))
    if (!u.pathname.endsWith('/sessions')) return json([])
    const offset = Number(u.searchParams.get('offset'))
    offsets.push(offset)
    const page = rows.slice(offset, offset + 300)
    return new Response(JSON.stringify(page), {
      headers: { 'Content-Range': offset + '-' + (offset + page.length - 1) + '/' + rows.length },
    })
  })
  expect(offsets).toEqual([0, 300, 600, 900])
  expect(pull.sessions.map(s => s.id)).toEqual(rows.map(s => s.id))
})

it('fails closed if pages repeat or the total changes', async () => {
  for (const total of [2, 3]) {
    let n = 0
    await expect(pullAll(async url => String(url).includes('/sessions')
      ? new Response(JSON.stringify([toRow(first)]), { headers: { 'Content-Range': '0-0/' + (n++ ? total : 2) } })
      : json([]))).rejects.toThrow()
  }
})

it('persists offline work through restart and flushes only the missing record', async () => {
  const posts: string[][] = []
  const { model, sync } = harness(async (url, opts) => {
    if (opts?.method === 'POST') {
      const rows = JSON.parse(String(opts.body))
      posts.push(rows.map((r: { id: string }) => r.id))
      return json(rows)
    }
    return json(String(url).includes('/sessions') ? [toRow(second)] : [])
  }, decode(JSON.stringify(local)))
  model.online = false
  sync.request()
  await tick(10000)
  expect(model.progress.status).toBe('offline')
  expect(posts).toEqual([])
  model.online = true
  sync.request()
  await tick()
  expect(posts).toEqual([['first']])
  expect(model.data.sessions).toHaveLength(2)
  expect(model.data.pending).toEqual([])
  expect(model.progress.status).toBe('synced')
  sync.dispose()
})

it('backs off, re-pulls after failed writes and stops retries on disposal', async () => {
  let attempts = 0
  const { model, sync } = harness(async (_, opts) => {
    if (!opts?.method) return json([])
    attempts++
    return new Response('', { status: 503 })
  })
  sync.request()
  await tick()
  expect(model.progress).toEqual({ status: 'error', count: 1 })
  expect(model.data.pending).toEqual(['sessions:first'])
  await tick(1999)
  expect(attempts).toBe(1)
  await tick(1)
  expect(attempts).toBe(2)
  await tick(3999)
  expect(attempts).toBe(2)
  await tick(1)
  expect(attempts).toBe(3)
  sync.dispose()
  await tick(600000)
  expect(attempts).toBe(3)
})

it('reports partial coverage and retries without resending successful rows', async () => {
  const comp = { ...sample.competitions[0], id: 'event' }
  const rows: unknown[] = []
  const { model, sync } = harness(async (url, opts) => {
    if (String(url).includes('/competitions')) return new Response('', { status: 404 })
    if (!String(url).includes('/sessions')) return json([])
    if (opts?.method) rows.push(...JSON.parse(String(opts.body)))
    return json(rows)
  }, enqueue(local, { ...local, competitions: [comp] }))
  sync.request()
  await tick()
  expect(model.progress).toEqual({ status: 'partial', missing: 'competitions', count: 1 })
  expect(model.data.pending).toEqual(['competitions:event'])
  await tick(2000)
  expect(rows).toHaveLength(1)
  sync.dispose()
})

it('re-reads a concurrent focus edit before retrying a settings change', async () => {
  const base = { ...emptyData(), stateUpdatedAt: 10 }
  const settings = { ...base.settings, weeklyGoal: 4 }
  const changed = enqueue(base, editPreference(base, 'settings', settings, 20))
  const focus = { title: 'Other device', tag: 'Kimura' }
  let row = { state: { ...base, clocks: { focus: 10, tagList: 10, settings: 10 } },
    updated_at: new Date(10).toISOString() }
  let attempts = 0
  const { model, sync } = harness(async (url, options) => {
    const u = new URL(String(url))
    if (!u.pathname.endsWith('/app_state')) return json([])
    if (!options?.method) return json([row])
    attempts++
    if (attempts === 1) {
      row = { state: { ...row.state, focus, clocks: { ...row.state.clocks, focus: 30 } },
        updated_at: new Date(30).toISOString() }
    }
    if (u.searchParams.get('updated_at') !== 'eq.' + row.updated_at) return json([])
    row = JSON.parse(String(options.body))
    return json([row])
  }, changed)
  sync.request()
  await tick()
  expect(model.progress.status).toBe('error')
  expect(model.data.pending).toEqual(['app_state'])
  await tick(2000)
  expect(attempts).toBe(2)
  expect(model.progress.status).toBe('synced')
  expect(model.data.focus).toEqual(focus)
  expect(row.state.focus).toEqual(focus)
  expect(row.state.settings).toEqual(settings)
  expect(model.data.pending).toEqual([])
  sync.dispose()
})

it('never acknowledges a save made during a pending write and serializes the next pull', async () => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const server: unknown[] = []
  let pulls = 0
  const { model, sync } = harness(async (url, opts) => {
    if (!String(url).includes('/sessions')) return json([])
    if (!opts?.method) { pulls++; return json(server) }
    const batch = JSON.parse(String(opts.body))
    await gate
    server.push(...batch)
    return json(batch)
  })
  sync.request()
  await tick()
  model.data = enqueue(model.data, { ...model.data, sessions: [first, second] })
  sync.request(2000)
  await tick(3000)
  expect(pulls).toBe(1)
  expect(model.progress.status).toBe('pending')
  release()
  await tick(5)
  expect(pulls).toBe(2)
  expect(server).toEqual([toRow(first), toRow(second)])
  expect(model.data.pending).toEqual([])
  sync.dispose()
})
