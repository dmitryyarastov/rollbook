import { describe, expect, it } from 'vitest'
import { enqueue, plan, send } from './outbox'
import { editPreference } from './preferences'
import { decode } from './store'
import { emptyData } from './store'
import {
  fromCompRow,
  fromPromoRow,
  fromRow,
  fromStateRow,
  isPushable,
  mergeAppData,
  mergeCompetitions,
  mergePromotions,
  mergeSessions,
  pullAll,
  toCompRow,
  toPromoRow,
  toRow,
} from './sync'
import type { AppData, Competition, Promotion, Session } from './types'

let seq = 0
function mk(over: Partial<Session> = {}): Session {
  seq++
  return {
    id: `s${seq}`,
    date: '2026-08-01',
    createdAt: 1_754_000_000_123,
    updatedAt: 1_754_000_000_123,
    title: 'Evening class',
    gi: true,
    rolls: 5,
    specific: 0,
    specClosed: 0,
    specMount: 0,
    specOpen: 0,
    specSide: 0,
    specBack: 0,
    specTurtle: 0,
    subsFor: 1,
    subsAgainst: 2,
    roundMin: 5,
    durationMin: 60,
    intensity: 3,
    tags: ['Half guard'],
    time: null,
    ...over,
  }
}

function appData(over: Partial<AppData> = {}): AppData {
  return { ...emptyData(), ...over }
}

function mkComp(over: Partial<Competition> = {}): Competition {
  seq++
  return {
    id: `c${seq}`,
    date: '2026-08-15',
    createdAt: 1_754_000_000_123,
    updatedAt: 1_754_000_000_123,
    title: 'Regional Open',
    gi: true,
    cardio: 4,
    placement: 'none',
    workedWell: 'Grips held up',
    didntWork: 'Gassed in match 3',
    matches: [
      { outcome: 'win', myPoints: 4, theirPoints: 2, submission: '' },
      { outcome: 'loss', myPoints: 0, theirPoints: 0, submission: 'Armbar' },
    ],
    tags: [],
    ...over,
  }
}

function mkPromo(over: Partial<Promotion> = {}): Promotion {
  seq++
  return {
    id: `p${seq}`,
    date: '2026-10-16',
    createdAt: 1_760_600_000_123,
    updatedAt: 1_760_600_000_123,
    belt: 'white',
    stripes: 4,
    ...over,
  }
}

interface Call {
  url: string
  init?: RequestInit
}

function stubFetch(respond: (url: string) => Response = () => okJson([])) {
  const calls: Call[] = []
  const f = (async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return respond(String(input))
  }) as typeof fetch
  return { f, calls }
}

const okJson = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

describe('row mapping', () => {
  it('round-trips a session ms-exactly', () => {
    const s = mk({ updatedAt: 1_754_000_000_456, tags: ['Kimura', 'Knee cut'] })
    expect(fromRow(toRow(s))).toEqual(s)
  })

  it('drops rows that are structurally unusable', () => {
    const good = toRow(mk())
    expect(fromRow(null)).toBeNull()
    expect(fromRow({ ...good, id: '' })).toBeNull()
    expect(fromRow({ ...good, id: 42 })).toBeNull()
    expect(fromRow({ ...good, date: '01/08/2026' })).toBeNull()
    expect(fromRow({ ...good, updated_at: 'not a time' })).toBeNull()
  })

  it('sanitizes fixable tampered fields', () => {
    const s = fromRow({
      ...toRow(mk()),
      rolls: -5,
      subs_for: 'lots',
      round_min: 7,
      duration_min: 60.5,
      intensity: 9,
      tags: 'not-an-array',
      title: 7,
      gi: 'yes',
    })
    expect(s).not.toBeNull()
    expect(s!.rolls).toBe(0)
    expect(s!.subsFor).toBe(0)
    expect(s!.roundMin).toBe(5)
    expect(s!.durationMin).toBeNull()
    expect(s!.intensity).toBeNull()
    expect(s!.tags).toEqual([])
    expect(s!.title).toBe('')
    expect(s!.gi).toBe(false)
  })

  it('keeps only string members of tags', () => {
    const s = fromRow({ ...toRow(mk()), tags: ['ok', 3, null, 'also ok'] })
    expect(s!.tags).toEqual(['ok', 'also ok'])
  })

  it('folds pulled tags to their canonical spellings and collapses duplicates (2026-10-28 rename)', () => {
    // a stale device's old spelling can never resurrect a renamed tag — pull re-folds it
    const s = fromRow({ ...toRow(mk()), tags: ['Closed Guard', 'SLX', 'Single leg X', 'kimura', ''] })
    expect(s!.tags).toEqual(['Closed guard', 'Single leg X', 'Kimura'])
    const c = fromCompRow({ ...toCompRow(mkComp()), tags: ['2on1 from closed guard', 'Pendulum'] })
    expect(c!.tags).toEqual(['2-on-1 from closed guard', 'Pendulum sweep'])
    const st = fromStateRow({
      state: { focus: { title: 'Open Guard', tag: 'SLX' }, tagList: ['Over-Under Pass', 'SLX', 'single leg x', 7], settings: {} },
      updated_at: '2026-08-04T10:00:00Z',
    })
    expect(st!.focus).toEqual({ title: 'Open Guard', tag: 'Single leg X' })
    expect(st!.tagList).toEqual(['Over-under pass', 'Single leg X'])
    // nothing left after the fold counts as an empty list: the defaults, as for []
    const junk = fromStateRow({ state: { tagList: [7, '', null], settings: {} }, updated_at: '2026-08-04T10:00:00Z' })
    expect(junk!.tagList).toEqual(emptyData().tagList)
  })

  it('round-trips specific rounds and clamps tampered values', () => {
    const typed = mk({ specific: 6, specClosed: 1, specMount: 1, specOpen: 1, specSide: 1, specBack: 1, specTurtle: 1 })
    expect(fromRow(toRow(typed))).toEqual(typed)
    const bad = fromRow({ ...toRow(mk()), spec_closed: 'lots', spec_mount: -2, spec_open: 1e9 })
    expect([bad!.specClosed, bad!.specMount, bad!.specOpen]).toEqual([0, 0, 1000])
    const bad2 = fromRow({ ...toRow(mk()), spec_side: 'x', spec_back: -1, spec_turtle: 1e9 })
    expect([bad2!.specSide, bad2!.specBack, bad2!.specTurtle]).toEqual([0, 0, 1000])
    expect(fromRow(toRow(mk({ specific: 3 })))!.specific).toBe(3)
    expect(fromRow({ ...toRow(mk()), specific: 'lots' })!.specific).toBe(0)
    expect(fromRow({ ...toRow(mk()), specific: -2 })!.specific).toBe(0)
    expect(fromRow({ ...toRow(mk()), specific: 1e9 })!.specific).toBe(1000)
  })

  it('round-trips the session time and nulls anything malformed', () => {
    expect(fromRow(toRow(mk({ time: '19:30' })))!.time).toBe('19:30')
    expect(fromRow(toRow(mk()))!.time).toBeNull()
    for (const bad of ['25:00', '7:30', '19:60', '7:30pm', 1930]) {
      expect(fromRow({ ...toRow(mk()), time: bad })!.time).toBeNull()
    }
  })

  it('round-trips session duration/RPE and nulls missing or out-of-range values', () => {
    const s = mk({ durationMin: 90, intensity: 5 })
    expect(fromRow(toRow(s))).toEqual(s)
    for (const bad of [0, 601, 59.5, 'long']) {
      expect(fromRow({ ...toRow(s), duration_min: bad })!.durationMin).toBeNull()
    }
    for (const bad of [0, 6, 2.5, 'hard']) {
      expect(fromRow({ ...toRow(s), intensity: bad })!.intensity).toBeNull()
    }
    expect(fromRow({ ...toRow(s), duration_min: null, intensity: null })!).toMatchObject({
      durationMin: null,
      intensity: null,
    })
  })
})

describe('competition row mapping', () => {
  it('round-trips a competition ms-exactly, matches included', () => {
    const c = mkComp({ updatedAt: 1_754_000_000_456 })
    expect(fromCompRow(toCompRow(c))).toEqual(c)
  })

  it('drops rows that are structurally unusable', () => {
    const good = toCompRow(mkComp())
    expect(fromCompRow(null)).toBeNull()
    expect(fromCompRow({ ...good, id: '' })).toBeNull()
    expect(fromCompRow({ ...good, id: 42 })).toBeNull()
    expect(fromCompRow({ ...good, date: '15/08/2026' })).toBeNull()
    expect(fromCompRow({ ...good, updated_at: 'not a time' })).toBeNull()
  })

  it('sanitizes fixable tampered fields', () => {
    const c = fromCompRow({
      ...toCompRow(mkComp()),
      title: 7,
      gi: 'yes',
      cardio: 9,
      worked_well: 5,
      didnt_work: null,
    })
    expect(c).not.toBeNull()
    expect(c!.title).toBe('Competition')
    expect(c!.gi).toBe(false)
    expect(c!.cardio).toBe(0)
    expect(c!.workedWell).toBe('')
    expect(c!.didntWork).toBe('')
    expect(fromCompRow({ ...toCompRow(mkComp()), cardio: 'bad' })!.cardio).toBe(0)
  })

  it('sanitizes the untrusted matches jsonb', () => {
    const base = toCompRow(mkComp())
    expect(fromCompRow({ ...base, matches: 'not-an-array' })!.matches).toEqual([])
    const c = fromCompRow({
      ...base,
      matches: [
        null,
        42,
        { outcome: 'ko' },
        { outcome: 'win', myPoints: 'lots', theirPoints: -3, submission: 9 },
        { outcome: 'draw', myPoints: 1e9, theirPoints: 2, submission: '  ' },
        { outcome: 'loss', myPoints: 0, theirPoints: 6, submission: ' Triangle ' },
      ],
    })
    expect(c!.matches).toEqual([
      { outcome: 'win', myPoints: 0, theirPoints: 0, submission: '' },
      { outcome: 'draw', myPoints: 1000, theirPoints: 2, submission: '' },
      { outcome: 'loss', myPoints: 0, theirPoints: 6, submission: 'Triangle' },
    ])
  })

  it('round-trips placement and tags; sanitizes tampered values', () => {
    const c = mkComp({ placement: 'silver', tags: ['DLR X', 'Open guard'] })
    expect(fromCompRow(toCompRow(c))).toEqual(c)
    const bad = fromCompRow({ ...toCompRow(mkComp()), placement: 'platinum', tags: ['ok', 7, null] })
    expect(bad!.placement).toBe('none')
    expect(bad!.tags).toEqual(['ok'])
    expect(fromCompRow({ ...toCompRow(mkComp()), placement: 9, tags: 'not-an-array' })!.placement).toBe('none')
    expect(fromCompRow({ ...toCompRow(mkComp()), tags: 'not-an-array' })!.tags).toEqual([])
  })

  it('caps a tampered match list at 50 entries', () => {
    const many = Array.from({ length: 60 }, () => ({ outcome: 'win', myPoints: 0, theirPoints: 0, submission: '' }))
    expect(fromCompRow({ ...toCompRow(mkComp()), matches: many })!.matches).toHaveLength(50)
  })
})

describe('promotion rows', () => {
  it('round-trips a rank event ms-exactly', () => {
    const p = mkPromo({ belt: 'blue', stripes: 1 })
    expect(fromPromoRow(toPromoRow(p))).toEqual(p)
  })

  it('drops rows whose meaning is unusable instead of guessing a rank', () => {
    const good = toPromoRow(mkPromo())
    expect(fromPromoRow(null)).toBeNull()
    expect(fromPromoRow({ ...good, id: '' })).toBeNull()
    expect(fromPromoRow({ ...good, date: '16/10/2026' })).toBeNull()
    expect(fromPromoRow({ ...good, updated_at: 'junk' })).toBeNull()
    expect(fromPromoRow({ ...good, belt: 'coral' })).toBeNull()
    expect(fromPromoRow({ ...good, belt: 7 })).toBeNull()
    expect(fromPromoRow({ ...good, stripes: 5 })).toBeNull() // white caps at 4
    expect(fromPromoRow({ ...good, stripes: 'lots' })).toBeNull()
    expect(fromPromoRow({ ...good, belt: 'black', stripes: 6 })!.stripes).toBe(6) // degrees
  })

  it('merges like every other entity and ignores demo ids', () => {
    const local = [mkPromo({ id: 'a', date: '2026-10-16' })]
    const merged = mergePromotions(local, [mkPromo({ id: 'b', date: '2027-03-01', belt: 'blue', stripes: 0 }), mkPromo({ id: 'demo-promo-1' })])
    expect(merged.map((p) => p.id)).toEqual(['a', 'b'])
    expect(mergePromotions(local, [])).toBe(local)
  })
})

describe('mergeSessions', () => {
  it('takes the remote version when strictly newer', () => {
    const local = mk({ id: 'a', rolls: 3, updatedAt: 100 })
    const remote = { ...local, rolls: 8, updatedAt: 200 }
    expect(mergeSessions([local], [remote])[0].rolls).toBe(8)
  })

  it('keeps local on ties and when local is newer', () => {
    const local = mk({ id: 'a', rolls: 3, updatedAt: 200 })
    expect(mergeSessions([local], [{ ...local, rolls: 8, updatedAt: 200 }])[0].rolls).toBe(3)
    expect(mergeSessions([local], [{ ...local, rolls: 8, updatedAt: 150 }])[0].rolls).toBe(3)
  })

  it('appends remote-only sessions sorted by date then createdAt', () => {
    const local = [mk({ id: 'a', date: '2026-08-02' })]
    const r1 = mk({ id: 'b', date: '2026-08-03', createdAt: 2 })
    const r2 = mk({ id: 'c', date: '2026-08-01', createdAt: 1 })
    const merged = mergeSessions(local, [r1, r2])
    expect(merged.map((s) => s.id)).toEqual(['a', 'c', 'b'])
  })

  it('never deletes local sessions missing remotely', () => {
    const local = [mk({ id: 'a' }), mk({ id: 'b' })]
    expect(mergeSessions(local, [])).toHaveLength(2)
  })

  it('version skew: on a tie, a remote typed breakdown beats backfilled local zeros', () => {
    // An old build dropped spec_* on pull; the new build backfilled zeros.
    const zeroed = mk({ id: 'a', specific: 3, specClosed: 0, specMount: 0, specOpen: 0, updatedAt: 500 })
    const typed = { ...zeroed, specClosed: 2, specMount: 1 }
    expect(mergeSessions([zeroed], [typed])[0]).toEqual(typed)
    // ...but never the reverse: real local values are not replaced by remote zeros
    expect(mergeSessions([typed], [zeroed])[0]).toEqual(typed)
    // ...and only when the totals agree (a different total is a different fact)
    const otherTotal = { ...typed, specific: 4 }
    expect(mergeSessions([zeroed], [otherTotal])[0]).toEqual(zeroed)
    // a plain tie with identical rows still returns the same reference
    const local = [typed]
    expect(mergeSessions(local, [{ ...typed }])).toBe(local)
  })

  it('version skew, partial: a build that knew only some formats dropped the newer ones', () => {
    // Real row: closed 1 + side 2 = 3. A pre-side build kept closed, dropped side; after updating, side backfilled to 0.
    const partial = mk({ id: 'a', specific: 3, specClosed: 1, specSide: 0, updatedAt: 500 })
    const full = { ...partial, specSide: 2 }
    expect(mergeSessions([partial], [full])[0]).toEqual(full)
    expect(mergeSessions([full], [partial])[0]).toEqual(full) // never the reverse
  })

  it('version skew: a remote breakdown exceeding its own total is not adopted', () => {
    const local = mk({ id: 'a', specific: 2, specClosed: 0, updatedAt: 500 })
    const tampered = { ...local, specClosed: 5 } // breakdown 5 > specific 2
    expect(mergeSessions([local], [tampered])[0]).toEqual(local)
  })

  it('ignores remote rows with demo ids', () => {
    const local = [mk({ id: 'a' })]
    const merged = mergeSessions(local, [mk({ id: 'demo-3' })])
    expect(merged.map((s) => s.id)).toEqual(['a'])
  })

  it('returns the same reference when nothing changed', () => {
    const local = [mk({ id: 'a', updatedAt: 500 })]
    expect(mergeSessions(local, [{ ...local[0], updatedAt: 400 }])).toBe(local)
    expect(mergeSessions(local, [])).toBe(local)
  })
})

describe('mergeCompetitions', () => {
  it('mirrors session merge semantics: newer remote wins, ties keep local', () => {
    const local = mkComp({ id: 'a', cardio: 2, updatedAt: 200 })
    expect(mergeCompetitions([local], [{ ...local, cardio: 5, updatedAt: 300 }])[0].cardio).toBe(5)
    expect(mergeCompetitions([local], [{ ...local, cardio: 5, updatedAt: 200 }])[0].cardio).toBe(2)
  })

  it('appends remote-only comps, never deletes local, ignores demo ids', () => {
    const local = [mkComp({ id: 'a', date: '2026-08-02' })]
    const merged = mergeCompetitions(local, [
      mkComp({ id: 'b', date: '2026-08-01' }),
      mkComp({ id: 'demo-comp-1' }),
    ])
    expect(merged.map((c) => c.id)).toEqual(['a', 'b'])
    expect(mergeCompetitions(local, [])).toHaveLength(1)
  })

  it('returns the same reference when nothing changed', () => {
    const local = [mkComp({ id: 'a', updatedAt: 500 })]
    expect(mergeCompetitions(local, [{ ...local[0], updatedAt: 400 }])).toBe(local)
    expect(mergeCompetitions(local, [])).toBe(local)
  })
})

describe('mergeAppData', () => {
  const remoteState = {
    focus: { title: 'Berimbolo month', tag: 'Berimbolo' },
    tagList: ['Berimbolo'],
    settings: { weeklyGoal: 3, showMilestones: false },
    updatedAt: 900,
  }

  it('adopts remote state when strictly newer', () => {
    const d = appData({ stateUpdatedAt: 100 })
    const out = mergeAppData(d, { sessions: [], competitions: [], promotions: [], state: remoteState })
    expect(out.focus.tag).toBe('Berimbolo')
    expect(out.settings.weeklyGoal).toBe(3)
    expect(out.stateUpdatedAt).toBe(900)
  })

  it('keeps local state when remote is older or absent', () => {
    const d = appData({ stateUpdatedAt: 1000, focus: { title: 'Mine', tag: 'Kimura' } })
    expect(mergeAppData(d, { sessions: [], competitions: [], promotions: [], state: remoteState }).focus.tag).toBe('Kimura')
    expect(mergeAppData(d, { sessions: [], competitions: [], promotions: [], state: null })).toBe(d)
  })

  it('adopts pulled competitions in both state branches', () => {
    const c = mkComp({ id: 'r-comp' })
    const d = appData({ stateUpdatedAt: 1000 })
    expect(mergeAppData(d, { sessions: [], competitions: [c], promotions: [], state: null }).competitions).toEqual([c])
    const adopted = mergeAppData(appData({ stateUpdatedAt: 100 }), { sessions: [], competitions: [c], promotions: [], state: remoteState })
    expect(adopted.competitions).toEqual([c])
    expect(adopted.focus.tag).toBe('Berimbolo')
  })

  it('adopts pulled promotions', () => {
    const p = mkPromo({ id: 'r-promo' })
    const d = appData({ stateUpdatedAt: 1000 })
    expect(mergeAppData(d, { sessions: [], competitions: [], promotions: [p], state: null }).promotions).toEqual([p])
  })

  it('returns the same reference when sessions, competitions, and state are all unchanged', () => {
    const d = appData({ sessions: [mk()], competitions: [mkComp()], stateUpdatedAt: 1000 })
    expect(mergeAppData(d, { sessions: d.sessions, competitions: d.competitions, promotions: d.promotions, state: null })).toBe(d)
  })
})

describe('fromStateRow', () => {
  it('parses a well-formed row', () => {
    const st = fromStateRow({
      user_id: 'dmitrii',
      state: { focus: { title: 'T', tag: 'x' }, tagList: ['x'], settings: { weeklyGoal: 4, showMilestones: true } },
      updated_at: '2026-08-04T10:00:00.5+00:00',
    })
    expect(st).toMatchObject({ focus: { title: 'T', tag: 'x' }, tagList: ['x'] })
    expect(st!.updatedAt).toBe(Date.parse('2026-08-04T10:00:00.5+00:00'))
  })

  it('clamps weeklyGoal to a positive integer (a 0 goal would stall the streak walk)', () => {
    const row = (weeklyGoal: unknown) =>
      fromStateRow({ state: { settings: { weeklyGoal, showMilestones: true } }, updated_at: '2026-08-04T10:00:00Z' })
    expect(row(0)!.settings.weeklyGoal).toBe(2)
    expect(row(-3)!.settings.weeklyGoal).toBe(2)
    expect(row(Number.NaN)!.settings.weeklyGoal).toBe(2)
    expect(row(2.6)!.settings.weeklyGoal).toBe(3)
    expect(row(4)!.settings.weeklyGoal).toBe(4)
  })

  it('falls back to defaults for malformed fields and rejects bad timestamps', () => {
    const st = fromStateRow({ state: { focus: 42, tagList: [], settings: null }, updated_at: '2026-08-04T10:00:00Z' })
    expect(st!.focus).toEqual({ title: '', tag: '' })
    expect(st!.tagList).toEqual(emptyData().tagList)
    expect(st!.settings).toEqual(emptyData().settings)
    expect(fromStateRow({ state: {}, updated_at: 'junk' })).toBeNull()
  })
})

describe('conditional uploads', () => {
  const blank = { sessions: [], competitions: [], promotions: [], state: null }
  it('uploads only missing records and excludes demo IDs across tables', () => {
    const local = appData({
      sessions: [mk(), mk(), mk({ id: 'demo-s' })],
      competitions: [mkComp(), mkComp({ id: 'demo-c' })],
      promotions: [mkPromo(), mkPromo({ id: 'demo-p' })],
    })
    const work = plan(local, { ...blank, sessions: [local.sessions[0]] })
    expect(work.writes.map(w => w.path)).toEqual(['sessions', 'competitions', 'promotions'])
    expect(work.writes.map(w => w.body)).toEqual([
      [toRow(local.sessions[1])], [toCompRow(local.competitions[0])], [toPromoRow(local.promotions[0])],
    ])
    expect(plan(local, { ...local, state: null }).writes).toEqual([])
  })

  it('persists work atomically and rediscovers missing rows even without a queue', () => {
    const local = appData({ sessions: [mk()], competitions: [mkComp()], promotions: [mkPromo()] })
    const queued = enqueue(emptyData(), editPreference(local, 'settings', { weeklyGoal: 4, showMilestones: true }, 50))
    const reloaded = decode(JSON.stringify(queued))
    expect(reloaded.pending).toHaveLength(4)
    expect(reloaded.clocks).toEqual({ focus: 0, tagList: 0, settings: 50 })
    expect(plan({ ...reloaded, pending: undefined }, blank).pending).toEqual(queued.pending)
  })

  it('uses insert only with returned acknowledgements and no blind merge header', async () => {
    const s = mk()
    const work = plan(appData({ sessions: [s] }), blank)
    const { f, calls } = stubFetch(() => okJson([toRow(s)]))
    await send(work.writes[0], f)
    expect(calls[0].url).toMatch(/rest\/v1\/sessions$/)
    expect(calls[0].init?.method).toBe('POST')
    expect(calls[0].init?.headers).toMatchObject({ Prefer: 'return=representation', apikey: expect.any(String) })
    expect(JSON.parse(String(calls[0].init?.body))).toEqual([toRow(s)])
  })

  it.each([404, 409, 503])('rejects failed inserts with status %i', async status => {
    const work = plan(appData({ sessions: [mk()] }), blank)
    const { f } = stubFetch(() => new Response('', { status }))
    await expect(send(work.writes[0], f)).rejects.toThrow(String(status))
  })

  it('requires strictly older versions on PATCH and detects a lost race', async () => {
    const old = mk({ updatedAt: 10 })
    const newer = { ...old, updatedAt: 20 }
    const work = plan(appData({ sessions: [newer] }), { ...blank, sessions: [old] })
    expect(work.writes[0].method).toBe('PATCH')
    expect(new URLSearchParams(work.writes[0].path.split('?')[1]).get('id')).toBe('eq.' + old.id)
    expect(decodeURIComponent(work.writes[0].path)).toContain('updated_at=lt.' + new Date(20).toISOString())
    await expect(send(work.writes[0], stubFetch().f)).rejects.toThrow('conflict')
    expect(plan(appData({ sessions: [old] }), { ...blank, sessions: [newer] }).pending).toEqual([])
  })

  it('keeps unavailable tables queued while allowing session writes', () => {
    const local = appData({ sessions: [mk()], competitions: [mkComp()], promotions: [mkPromo()] })
    const work = plan(local, { ...blank, unavailable: ['competitions', 'promotions'] })
    expect(work.pending).toHaveLength(3)
    expect(work.writes.map(w => w.path)).toEqual(['sessions'])
  })

  it('batches a large restore', () => {
    const work = plan(appData({ sessions: Array.from({ length: 211 }, () => mk()) }), blank)
    expect(work.writes.map(w => w.keys.length)).toEqual([100, 100, 11])
  })

  it('keeps a newer remote focus and local settings without overwriting added tags', () => {
    const initial = appData({ tagList: ['Kimura'], stateUpdatedAt: 1 })
    const local = editPreference(editPreference(initial, 'settings', { weeklyGoal: 5, showMilestones: true }, 2),
      'tagList', ['Kimura', 'Passing'], 3)
    const state = { ...initial, updatedAt: 9, clocks: { focus: 9, tagList: 8, settings: 1 },
      focus: { title: 'New focus', tag: 'Armbar' }, tagList: ['Kimura', 'Armbar'],
      version: '2026-09-01T10:00:00.123456+00:00' }
    const remote = { ...blank, state }
    const merged = mergeAppData(local, remote)
    expect(merged.focus).toEqual(state.focus)
    expect(merged.settings.weeklyGoal).toBe(5)
    expect(merged.tagList).toEqual(['Kimura', 'Armbar', 'Passing'])
    expect(merged.stateUpdatedAt).toBe(10)
    const [write] = plan(merged, remote).writes
    expect(write.method).toBe('PATCH')
    expect(decodeURIComponent(write.path)).toContain('updated_at=eq.' + state.version)
    const roundTrip = fromStateRow(write.body)!
    expect(roundTrip.clocks).toEqual({ focus: 9, tagList: 8, settings: 2 })
    expect(plan(merged, { ...blank, state: roundTrip }).writes).toEqual([])
  })

  it('never sends stale preferences when logging a session', () => {
    const local = appData({ stateUpdatedAt: 10, sessions: [mk()] })
    const remote = { ...blank, state: { ...emptyData(), updatedAt: 15, focus: { title: 'New', tag: 'Kimura' } } }
    const merged = mergeAppData(local, remote)
    expect(merged.focus.title).toBe('New')
    expect(plan(merged, remote).writes.map(w => w.path)).toEqual(['sessions'])
  })
})

describe('pullAll', () => {
  it('fetches all three tables, maps rows, drops junk, picks the state row', async () => {
    const good = toRow(mk({ id: 'r1' }))
    const goodComp = toCompRow(mkComp({ id: 'rc1' }))
    const { f, calls } = stubFetch((url) =>
      url.includes('/sessions')
        ? okJson([good, { junk: true }])
        : url.includes('/competitions')
          ? okJson([goodComp, { junk: true }])
          : okJson([{ state: {}, updated_at: '2026-08-04T09:00:00Z' }]),
    )
    const pull = await pullAll(f)
    expect(calls.some((c) => c.url.includes('sessions?select=*&user_id=eq.dmitrii&order=id.asc'))).toBe(true)
    expect(calls.some((c) => c.url.includes('competitions?select=*&user_id=eq.dmitrii&order=id.asc'))).toBe(
      true,
    )
    expect(calls.some((c) => c.url.includes('app_state?select=*&user_id=eq.dmitrii'))).toBe(true)
    expect(pull.sessions.map((s) => s.id)).toEqual(['r1'])
    expect(pull.unavailable).toContain('sessions')
    expect(pull.competitions.map((c) => c.id)).toEqual(['rc1'])
    expect(pull.state).not.toBeNull()
  })

  it('pulls promotions and tolerates their table being missing', async () => {
    const goodPromo = toPromoRow(mkPromo({ id: 'rp1' }))
    const { f } = stubFetch((url) =>
      url.includes('/promotions') ? okJson([goodPromo, { junk: true }]) : okJson([]),
    )
    expect((await pullAll(f)).promotions.map((p) => p.id)).toEqual(['rp1'])
    const missing = stubFetch((url) => (url.includes('/promotions') ? new Response('', { status: 404 }) : okJson([])))
    expect((await pullAll(missing.f)).promotions).toEqual([])
    const down = stubFetch((url) => (url.includes('/promotions') ? new Response('', { status: 500 }) : okJson([])))
    await expect(pullAll(down.f)).rejects.toThrow('500')
  })

  it('tolerates a 404 on competitions only (table not created yet)', async () => {
    const good = toRow(mk({ id: 'r1' }))
    const { f } = stubFetch((url) =>
      url.includes('/competitions')
        ? new Response('missing', { status: 404 })
        : url.includes('/sessions')
          ? okJson([good])
          : okJson([]),
    )
    const pull = await pullAll(f)
    expect(pull.competitions).toEqual([])
    expect(pull.sessions.map((s) => s.id)).toEqual(['r1'])
    const bad = stubFetch((url) =>
      url.includes('/competitions') ? new Response('down', { status: 500 }) : okJson([]),
    )
    await expect(pullAll(bad.f)).rejects.toThrow('500')
  })

  it('returns null state when the table is empty and rejects on failure', async () => {
    const { f } = stubFetch(() => okJson([]))
    expect((await pullAll(f)).state).toBeNull()
    const bad = stubFetch(() => new Response('x', { status: 500 }))
    await expect(pullAll(bad.f)).rejects.toThrow('500')
  })
})

describe('isPushable', () => {
  it('filters demo ids only, for sessions and competitions alike', () => {
    expect(isPushable(mk({ id: 'demo-12' }))).toBe(false)
    expect(isPushable(mk({ id: 'a-demo' }))).toBe(true)
    expect(isPushable(mkComp({ id: 'demo-comp-1' }))).toBe(false)
    expect(isPushable(mkComp({ id: 'real-comp' }))).toBe(true)
  })
})
