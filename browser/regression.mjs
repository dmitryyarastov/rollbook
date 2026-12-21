import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'

const origin = 'https://rollbook.test'
const key = 'rollbook:v1'
let browser
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true })
})
after(async () => browser?.close())

// No real server, user profile, service worker or passthrough requests.
// Reload within a test keeps storage. Every other test gets a clean context.
async function open(t, seed = {}, mockSync = false) {
  const context = await browser.newContext({
    serviceWorkers: 'block', viewport: { width: 360, height: 800 }, timezoneId: 'America/New_York',
    storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries(seed).map(([name, value]) => ({ name, value })) }] },
  })
  const errors = []
  const uploads = []
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === origin && req.method() === 'GET') {
      if (url.pathname === '/') return route.fulfill({ path: 'dist/index.html' })
      if (/^\/assets\/[\w.-]+$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname })
      return route.abort()
    }
    if (mockSync && /^\/rest\/v1\/(sessions|competitions|promotions|app_state)$/.test(url.pathname)) {
      const headers = { 'Access-Control-Allow-Origin': '*' }
      if (req.method() === 'GET') return route.fulfill({ json: [], headers })
      if (req.method() === 'POST' && url.pathname.endsWith('/sessions')) {
        const rows = req.postDataJSON()
        uploads.push(...rows)
        return route.fulfill({ json: rows, headers })
      }
    }
    errors.push('Unexpected request ' + req.method() + ' ' + url.pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await page.clock.setFixedTime(new Date('2026-06-24T19:30:00Z'))
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }))
  await page.goto(origin)
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const raw = name => page.evaluate(k => localStorage.getItem(k), name)
  const read = async () => JSON.parse(await raw(key))
  return { page, click, raw, read, uploads }
}

test('offline draft, edit, undo, delete and restore keep one session ID', async t => {
  const { page, click, read } = await open(t)
  await click('Log')
  await click('More rounds')
  await page.fill('#training-notes', 'Guard drills')
  await page.reload()
  await click('Log')
  assert.equal(await page.inputValue('#training-notes'), 'Guard drills')
  await page.click('.save-btn')
  const [saved] = (await read()).sessions
  assert.equal(saved.rolls, 1)
  await click('Sessions')
  await page.click('.srow')
  await click('Edit')
  await page.fill('#training-notes', 'Revised')
  await page.click('.save-btn')
  assert.equal((await read()).sessions[0].notes, 'Revised')
  await click('Undo')
  assert.equal((await read()).sessions[0].notes, 'Guard drills')
  page.once('dialog', dialog => dialog.accept())
  await click('Delete')
  assert.equal((await read()).sessions[0].deleted, true)
  await page.reload()
  await click('Sessions')
  await click('Deleted')
  await page.click('.srow')
  await click('Restore')
  const { sessions } = await read()
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].id, saved.id)
  assert.equal(sessions[0].deleted, false)
})

test('competition match survives reload and feeds the dashboard', async t => {
  const { page, click, read } = await open(t)
  await click('Log')
  await click('Competition')
  await page.getByLabel('Event name').fill('Test Open')
  await page.click('.match-add')
  await click('Win')
  await click('More points for me, match 1')
  await page.getByLabel('Match 1 submission').fill('Kimura')
  await page.click('.save-btn')
  await page.reload()
  await click('Progress')
  await click('Competition')
  assert.equal(await page.locator('.trend-heading span').innerText(), '100%')
  await page.click('.srow')
  assert.match(await page.locator('.srow--open').innerText(), /Kimura/)
  assert.equal((await read()).competitions[0].matches[0].myPoints, 1)
})

test('reconnect after restart uploads the pending session once', async t => {
  const { page, click, read, uploads } = await open(t, {}, true)
  await click('Log')
  await click('More rounds')
  await page.click('.save-btn')
  const saved = await read()
  assert.equal(saved.pending.length, 1)
  await page.reload()
  await page.locator('.sync-note').waitFor()
  assert.equal(uploads.length, 0)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: true })
    window.dispatchEvent(new Event('online'))
  })
  await page.getByText('Synced', { exact: true }).waitFor()
  assert.deepEqual(uploads.map(row => row.id), [saved.sessions[0].id])
  assert.deepEqual((await read()).pending, [])
})

test('damaged storage requires confirmation and preserves original bytes', async t => {
  const previous = JSON.stringify({ sessions: [], competitions: [], settings: { weeklyGoal: 4 } })
  const { page, click, raw, read } = await open(t, { [key]: '{broken', [key + ':previous']: previous })
  await click('Review previous save')
  await page.getByText(/Backup contains/).waitFor()
  assert.equal(await raw(key), '{broken')
  await click('Confirm restore')
  await page.locator('.tab-log').waitFor()
  assert.equal(await raw(key + ':unreadable'), '{broken')
  assert.equal((await read()).settings.weeklyGoal, 4)
})

test('quota failure keeps the previous snapshot and retry saves once', async t => {
  const original = JSON.stringify({ sessions: [], competitions: [] })
  const { page, click, raw, read } = await open(t, { [key]: original })
  await click('Log')
  await click('More rounds')
  await page.evaluate(k => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name !== k) return write.call(this, name, value)
      Storage.prototype.setItem = write
      throw new DOMException('Test quota', 'QuotaExceededError')
    }
  }, key)
  await page.click('.save-btn')
  await page.locator('.storage-warning').waitFor()
  assert.equal(await raw(key), original)
  await click('Retry')
  await page.locator('.storage-warning').waitFor({ state: 'detached' })
  assert.equal((await read()).sessions.length, 1)
  assert.equal(await raw(key + ':previous'), original)
})

test('declining a duplicate keeps the original session untouched', async t => {
  const { page, click, raw } = await open(t)
  await click('Log')
  await click('More rounds')
  await page.click('.save-btn')
  const saved = await raw(key)
  await click('Repeat last session')
  let prompt = ''
  page.once('dialog', dialog => {
    prompt = dialog.message()
    return dialog.dismiss()
  })
  await page.click('.save-btn')
  assert.match(prompt, /similar entry/)
  assert.equal(await raw(key), saved)
})

test('legacy history feeds analytics and survives a goal edit and restart', async t => {
  const entry = { id: 'legacy', createdAt: 123456, date: '2026-06-23', title: 'Training',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: ['SLX'] }
  const original = JSON.stringify({ sessions: [entry] })
  const { page, click, read, raw } = await open(t, { [key]: original })
  await click('Techniques')
  await click('Development')
  assert.equal(await page.locator('.report strong').innerText(), 'Single leg X')
  await click('Progress')
  await click('Calendar')
  await page.locator('[aria-label^="2026-06-23"]').click()
  await page.locator('.srow').waitFor()
  assert.equal(await raw(key), original)
  await click('Goals')
  await click('Add goal')
  await page.getByLabel('Measure').selectOption('technique')
  await page.locator('form select').nth(1).selectOption({ label: 'Single leg X' })
  await page.getByLabel('Target', { exact: true }).fill('3')
  await click('Save goal')
  await click('Edit')
  await page.getByLabel('Target', { exact: true }).fill('4')
  await click('Save goal')
  await page.reload()
  await click('Progress')
  await click('Goals')
  assert.equal(await page.locator('.trend-heading span').first().innerText(), '1 / 4')
  const { sessions } = await read()
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].id, entry.id)
  assert.equal(sessions[0].rolls, entry.rolls)
  assert.deepEqual(sessions[0].tags, ['Single leg X'])
})

test('planner, calendar and logging keep planned and actual training separate', async t => {
  const { page, click, read } = await open(t)
  await page.locator('.plan-next').click()
  await click('Set target')
  await page.getByLabel('Sessions this week').fill('3')
  await click('Save target')
  await click('Plan session')
  await page.getByLabel('Class name').fill('Lunchtime class')
  await page.getByLabel('Start time').fill('12:00')
  await page.getByRole('combobox', { name: 'Format' }).selectOption('No-Gi')
  await page.getByLabel('Repeat').selectOption('2')
  await click('Save plan')
  const scheduled = await read()
  assert.equal(scheduled.sessions.length, 0)
  assert.equal(scheduled.settings.planner.slots.length, 2)
  assert.equal(scheduled.settings.planner.targets['2026-06-22'], 3)
  await page.reload()
  assert.match(await page.locator('.plan-next').innerText(), /Lunchtime class/)
  await click('Progress')
  await click('Calendar')
  await click('Next month')
  await page.locator('[aria-label^="2026-07-01"][aria-label*="scheduled"]').click()
  await page.getByRole('button', { name: /Open planner for/ }).click()
  assert.equal(await page.getByRole('button', { name: 'Log session' }).count(), 0)
  await click('Edit plan')
  await page.getByLabel('Session date').fill('2026-07-02')
  await click('Save plan')
  await click('This week')
  await click('Log session')
  assert.equal(await page.inputValue('#entry-date'), '2026-06-24')
  assert.equal(await page.getByLabel('Session start time').inputValue(), '12:00')
  await click('More rounds')
  await page.click('.save-btn')
  const logged = await read()
  assert.equal(logged.sessions[0].gi, false)
  await click('Progress')
  await click('Planner')
  assert.equal(await page.locator('.planner .trend-heading span').innerText(), '1 / 3')
  await page.getByText('Logged', { exact: true }).waitFor()
  await click('Edit plan')
  page.once('dialog', d => d.accept())
  await click('Remove plan')
  const after = await read()
  assert.deepEqual(after.sessions, logged.sessions)
  assert.deepEqual(after.settings.planner.slots.map(s => s.date), ['2026-07-02'])
})

test('a plan never silently replaces a draft or overrides a streak target', async t => {
  const { page, click, read } = await open(t)
  await page.setViewportSize({ width: 320, height: 760 })
  await click('Log')
  await page.fill('#training-notes', 'Unfinished notes')
  await click('Progress')
  await click('Planner')
  await click('Set target')
  await page.getByLabel('Sessions this week').fill('0')
  await click('Save target')
  await page.getByText('Rest week').waitFor()
  await click('Plan session')
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Save plan')
  page.once('dialog', d => d.dismiss())
  await click('Log session')
  await click('Log')
  assert.equal(await page.inputValue('#training-notes'), 'Unfinished notes')
  const data = await read()
  assert.equal(data.settings.weeklyGoal, 2)
  assert.equal(data.sessions.length, 0)
})

test('missed sessions, make-ups and rescheduling preserve attendance and history', async t => {
  const slots = ['2026-06-22', '2026-06-23', '2026-06-24', '2026-06-26'].map((date, i) =>
    ({ id: 'p' + i, date, time: '10:00', title: 'Practice', gi: true, durationMin: 60 }))
  const sessions = [{ id: 's', date: slots[0].date, time: '10:00', createdAt: 123456, title: 'Training',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [] }]
  const settings = { weeklyGoal: 2, showMilestones: true, planner: { slots, targets: { '2026-06-22': 4 } } }
  const original = JSON.stringify({ sessions, settings })
  const { page, click, read, raw } = await open(t, { [key]: original })
  await click('Progress')
  await click('Calendar')
  await page.locator('[aria-label^="2026-06-23"][aria-label*="missed"]').click()
  await click('Planner')
  const summary = page.locator('.adherence')
  assert.match(await summary.innerText(), /50%/)
  await click('84 days')
  await click('28 days')
  await click('Review missed sessions (1)')
  assert.equal(await raw(key), original)
  await click('Schedule make-up')
  await page.getByLabel('New date').fill('2026-06-26')
  await click('Save make-up')
  await page.getByRole('alert').waitFor()
  assert.equal(await raw(key), original)
  await click('Tomorrow')
  await click('Save make-up')
  await page.reload()
  await click('Progress')
  await click('Planner')
  assert.match(await summary.innerText(), /50%/)
  const replacement = page.locator('section.planner').filter({ hasText: 'Make-up for' })
  await replacement.getByRole('button', { name: 'Reschedule' }).click()
  await click('+7 days')
  await click('Save new time')
  await page.getByText('Make-up for Tue, Jun 23').waitFor()
  const after = await read()
  const updated = after.settings.planner
  assert.equal(updated.slots.length, 5)
  assert.equal(updated.slots[4].date, '2026-07-02')
  assert.equal(updated.slots[4].makeupFor, 'p1')
  assert.deepEqual(updated.slots.slice(0, 4), slots)
  assert.deepEqual(updated.targets, settings.planner.targets)
  assert.equal(after.sessions.length, 1)
  assert.equal(after.sessions[0].id, 's')
  assert.equal(after.sessions[0].rolls, 3)
})

test('weekly practice preserves training history and copies targets without reps or review notes', async t => {
  const session = { id: 'drill', createdAt: 123456, date: '2026-06-23', title: 'Training',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: ['Kimura'] }
  const focus = { title: 'Keep this', tag: 'Passing' }
  const { page, click, read } = await open(t, { [key]: JSON.stringify({ sessions: [session], focus }) })
  await page.setViewportSize({ width: 320, height: 760 })
  await click('Techniques')
  await click('Weekly plan')
  await click('Create weekly plan')
  await page.getByLabel('Weekly focus').fill('Isolation from side control')
  await page.getByRole('combobox', { name: 'Primary technique' }).selectOption({ label: 'Kimura' })
  await page.getByLabel('Rep target').fill('25')
  await click('Save weekly plan')
  await page.getByText('1 tagged session', { exact: true }).waitFor()
  await click('Record reps')
  await page.getByLabel('Tue, Jun 23').fill('15')
  await page.getByLabel('Wed, Jun 24').fill('10')
  await click('Save reps')
  await page.getByText('Target reached').waitFor()
  await click('Record reps')
  await page.getByLabel('Tue, Jun 23').fill('12')
  await click('Save reps')
  await click('Write review')
  await page.getByLabel('What worked?').fill('Control the wrist')
  await page.getByLabel('What will you try next?').fill('Add resistance')
  await click('Save review')
  await page.reload()
  await click('Techniques')
  await click('Weekly plan')
  await page.getByText('22 / 25 reps').waitFor()
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Next practice week')
  await click('Copy last week’s targets')
  await click('Save weekly plan')
  await page.getByText('0 / 25 reps').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Record reps' }).count(), 0)
  const data = await read()
  assert.deepEqual(data.focus, focus)
  assert.equal(data.sessions.length, 1)
  assert.equal(data.sessions[0].id, session.id)
  assert.equal(data.sessions[0].rolls, session.rolls)
  const [next, original] = data.settings.techniqueWeeks
  assert.equal(next.worked, '')
  assert.deepEqual(next.drills[0].reps, {})
  assert.equal(original.next, 'Add resistance')
  assert.equal(original.drills[0].reps['2026-06-23'], 12)
})

test('history search combines filters, updates summaries and never writes a snapshot', async t => {
  const session = { id: 's', date: '2026-06-23', time: '10:00', createdAt: 123456, title: 'Training',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: ['SLX'], notes: 'Passing drills', durationMin: 60, intensity: 4 }
  const comp = { id: 's', date: '2026-06-22', createdAt: 123456, updatedAt: 123456, title: 'Test Open', gi: false,
    tags: ['Kimura'], workedWell: 'Passing', didntWork: 'Grips', placement: 'silver', cardio: 3,
    matches: [{ outcome: 'win', submission: 'Armbar', myPoints: 2, theirPoints: 0 }] }
  const original = JSON.stringify({ sessions: [session], competitions: [comp] })
  const { page, click, raw } = await open(t, { [key]: original })
  await page.setViewportSize({ width: 320, height: 760 })
  await click('Sessions')
  const search = page.getByRole('searchbox', { name: 'Search history' })
  const summary = page.locator('.history-totals')
  await search.fill('passing')
  assert.equal(await page.locator('.srow').count(), 2)
  assert.match(await summary.innerText(), /3 rounds/)
  assert.match(await summary.innerText(), /100% won/)
  await page.locator('.srow').first().click()
  assert.equal(await page.locator('.srow--open').count(), 1)
  await page.locator('.srow').first().click()
  await click('Gi')
  await click('Filters')
  const select = (name, value) => page.getByRole('combobox', { name }).selectOption(value)
  await select('Entry type', 'session')
  await select('Technique', { label: 'Single leg X' })
  await select('Activity', 'free')
  await select('Intensity', '4')
  await click('This week')
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Show 1 entry')
  assert.match(await summary.innerText(), /Load 240/)
  await page.click('.srow')
  await click('Edit')
  await page.getByRole('button', { name: /Cancel edit/ }).click()
  assert.equal(await search.inputValue(), 'passing')
  await click('Clear all')
  await search.fill('armbar grips')
  await click('Filters')
  await select('Entry type', 'comp')
  await select('Match result', 'win')
  await select('Medal', 'silver')
  await page.getByLabel('From', { exact: true }).fill('2026-06-23')
  await page.getByLabel('Through', { exact: true }).fill('2026-06-22')
  await page.getByRole('alert').waitFor()
  await click('All dates')
  await click('Show 1 entry')
  assert.match(await page.locator('.srow').innerText(), /Test Open/)
  await click('Clear all')
  assert.equal(await page.locator('.srow').count(), 2)
  assert.equal(await raw(key), original)
})

test('backup health, verification and additive restore keep local conflicts and pending work', async t => {
  const session = { id: 's', date: '2026-06-23', createdAt: 123456, title: 'Evening class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [], durationMin: 60, intensity: 4 }
  const check = { date: '2026-06-23', sleep: 3, energy: 4, soreness: 2, note: 'Local notes' }
  const original = JSON.stringify({ sessions: [session], recovery: [check], settings: { weeklyGoal: 3 } })
  const previous = JSON.stringify({ sessions: [session, { ...session, id: 'extra', date: '2026-06-19' }],
    recovery: [{ ...check, energy: 2 }], settings: { weeklyGoal: 4 } })
  const { page, click, raw, read } = await open(t, { [key]: original, [key + ':previous']: previous })
  await page.locator('.backups summary').click()
  await page.getByText('No JSON export recorded in this browser.').waitFor()
  const pending = page.waitForEvent('download')
  await click('Export JSON')
  const file = await pending
  const chunks = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk)
  const exported = Buffer.concat(chunks).toString('utf8')
  await page.getByText('History matches that export.').waitFor()
  assert.equal(await raw(key), original)
  assert.equal(await raw(key + ':previous'), previous)
  const select = text => page.locator('.backups input[type=file]').setInputFiles({
    name: 'example.json', mimeType: 'application/json', buffer: Buffer.from(text),
  })
  await select(exported)
  await page.getByText(/Checksum verified/).waitFor()
  await page.getByText(/Nothing to add/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Confirm restore' }).count(), 0)
  await click('Close preview')
  await select(exported.replace('Evening class', 'Edited class'))
  await page.getByText(/Checksum mismatch/).waitFor()
  await select(JSON.stringify({ sessions: [session, session] }))
  await page.getByText(/Duplicate ID in sessions/).waitFor()
  assert.equal(await page.locator('.backup-preview').count(), 0)
  await click('Review previous save')
  await page.getByText(/No checksum in this copy/).waitFor()
  const counts = name => page.locator('.backup-preview tr').filter({ hasText: name }).locator('td').allTextContents()
  assert.deepEqual(await counts('Sessions'), ['1', '1', '0'])
  assert.deepEqual(await counts('Check-ins'), ['0', '0', '1'])
  await page.locator('.backup-details summary').click()
  await page.getByText('2026-06-19 · Evening class · Add').waitFor()
  await page.getByText('2026-06-23 · Recovery check-in · Keep local').waitFor()
  assert.doesNotMatch(await page.locator('.backup-details').innerText(), /Local notes/)
  await click('Cancel')
  assert.equal(await raw(key), original)
  assert.equal(await raw(key + ':previous'), previous)
  await click('Review previous save')
  await click('Confirm restore')
  await page.getByText('History changed since that export.').waitFor()
  const merged = await read()
  assert.deepEqual(merged.sessions.map(r => r.id), ['s', 'extra'])
  assert.deepEqual(merged.recovery, [check])
  assert.equal(merged.settings.weeklyGoal, 3)
  assert.equal(await raw(key + ':previous'), original)
  await page.reload()
  await page.locator('.backups summary').click()
  await page.getByText('History changed since that export.').waitFor()
})

test('an unreadable fallback and a concurrent edit never replace current history', async t => {
  const original = JSON.stringify({ sessions: [] })
  const { page, raw, click } = await open(t, { [key]: original, [key + ':previous']: '{broken' })
  await page.locator('.backups summary').click()
  await page.getByText('Unreadable', { exact: true }).waitFor()
  await click('Review previous save')
  await page.getByText(/Invalid JSON/).waitFor()
  assert.equal(await raw(key), original)
  const incoming = JSON.stringify({ sessions: [], settings: { weeklyGoal: 4 } })
  await page.locator('.backups input[type=file]').setInputFiles({
    name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(incoming),
  })
  await page.getByText(/Backup contains/).waitFor()
  const other = JSON.stringify({ sessions: [], settings: { weeklyGoal: 5 } })
  await page.evaluate(([name, text]) => localStorage.setItem(name, text), [key, other])
  await click('Confirm restore')
  await page.getByText(/Storage changed or is unavailable/).waitFor()
  assert.equal(await raw(key), other)
  assert.equal(await raw(key + ':previous'), '{broken')
})

test('unified calendar keeps plans, results and recovery distinct in both layouts without writing', async t => {
  const date = '2026-06-24'
  const session = { id: 'gi', date, time: '10:00', createdAt: 123456, title: 'Morning class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [], durationMin: 60, intensity: 4 }
  const slot = { id: 'class', date, time: '10:00', gi: true, durationMin: 60, title: 'Guard passing' }
  const competition = { id: 'result', date, createdAt: 12345, updatedAt: 12345, title: 'Open result',
    gi: true, cardio: 0, workedWell: 'Frames', didntWork: '', matches: [] }
  const plan = { id: 'event', date, name: 'Summer Open', location: 'West Arena', division: 'Gi',
    opening: 'Inside grip', top: '', bottom: '', fallback: '', checklist: [{ label: 'Pack belt', done: true }] }
  const check = { date, sleep: 4, energy: 3, soreness: 2, note: 'Private recovery note' }
  const data = {
    sessions: [session, { ...session, id: 'nogi', time: '15:00', gi: false, title: 'Open mat' }],
    competitions: [competition],
    settings: { planner: { slots: [slot, { ...slot, id: 'miss', date: '2026-06-23' },
      { ...slot, id: 'makeup', time: '19:00', makeupFor: 'miss', title: 'Make-up class' }], targets: {} } },
    recovery: [check, { ...check, date: '2026-06-22' }],
    eventPlans: [plan, { ...plan, id: 'next', name: 'July Open', date: '2026-07-02' }],
  }
  const original = JSON.stringify(data)
  const { page, click, raw } = await open(t, { [key]: original })
  await page.setViewportSize({ width: 320, height: 800 })
  await click('Progress')
  await click('Calendar')
  const filter = page.getByLabel('Calendar filter')
  const selected = page.locator('.calendar-date[aria-pressed="true"]')
  const label = await selected.getAttribute('aria-label')
  for (const text of ['Gi', 'No-Gi', 'competition result', 'event plan', 'scheduled', 'Recovery check-in']) {
    assert.ok(label.includes(text))
  }
  assert.equal(await page.locator('.calendar-details .srow').count(), 3)
  await page.getByText('Make-up for Jun 23').waitFor()
  await page.getByText('1 / 1 tasks complete', { exact: false }).waitFor()
  await page.getByText('Summer Open', { exact: true }).click()
  await page.getByText('Opening · Inside grip').waitFor()
  await page.getByText('Recovery notes', { exact: true }).click()
  await page.getByText('Private recovery note').waitFor()
  assert.equal(await page.locator('.training-split tbody tr:last-child td').first().innerText(), '2')
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await filter.selectOption({ label: 'Sessions' })
  assert.equal(await page.locator('.calendar-details .srow').count(), 2)
  assert.equal(await page.locator('.calendar-details .calendar-card').count(), 0)
  await filter.selectOption({ label: 'Training plans' })
  assert.match(await selected.getAttribute('aria-label'), /logged as planned/)
  await page.locator('[aria-label^="2026-06-23"]').click()
  await page.getByText(/Make-up on Jun 24/).waitFor()
  await filter.selectOption({ label: 'Recovery' })
  await click('Agenda')
  assert.equal(await page.locator('.calendar-agenda > details').count(), 2)
  await page.locator('.calendar-agenda > details > summary').first().click()
  await page.getByText('Sleep 4').first().waitFor()
  await click('Next month')
  await page.getByText('No matching activity this month.').waitFor()
  await filter.selectOption({ label: 'Competitions' })
  await page.locator('.calendar-agenda > details > summary').click()
  await page.getByText('July Open', { exact: true }).waitFor()
  await page.getByText(/8 days to go/).waitFor()
  await click('Month')
  await page.locator('[aria-label^="2026-07-02"]').click()
  assert.equal(await page.locator('.calendar-details .srow').count(), 0)
  await click('Today')
  assert.equal(await page.locator('.calendar-details .srow').count(), 1)
  assert.equal(await page.locator('.training-split').count(), 0)
  await filter.selectOption({ label: 'All activity' })
  assert.equal(await page.locator('.calendar-details .srow').count(), 3)
  assert.equal(await raw(key), original)
})

test('recovery compares load and preserves training through edits, reload and JSON recovery', async t => {
  const session = { id: 's', date: '2026-06-23', createdAt: 123456, title: 'Evening class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [], durationMin: 60, intensity: 4 }
  const { page, click, read } = await open(t, { [key]: JSON.stringify({
    sessions: [session, { ...session, id: 'b', date: '2026-06-16', durationMin: 30 }],
  }) })
  async function recovery() {
    await click('Progress')
    await click('Training')
    await click('Recovery')
  }
  await recovery()
  await page.getByText('+120', { exact: true }).waitFor()
  await click('Add check-in')
  await click('Sleep quality 4')
  await click('Energy 5')
  assert.ok(await page.getByRole('button', { name: 'Save check-in' }).isDisabled())
  await click('Soreness 2')
  await page.getByLabel('Recovery notes').fill('Rest day')
  await click('Save check-in')
  const saved = await read()
  assert.equal(saved.recovery[0].date, '2026-06-24')
  assert.equal(saved.sessions.length, 2)
  await page.reload()
  await recovery()
  await page.getByText('Rest day', { exact: true }).waitFor()
  await click('Edit check-in')
  await click('Energy 3')
  await click('Save check-in')
  const edited = await read()
  assert.equal(edited.recovery.length, 1)
  assert.equal(edited.recovery[0].energy, 3)
  assert.deepEqual(edited.sessions, saved.sessions)
  await page.getByLabel('Check-in date').fill('2026-06-25')
  assert.ok(await page.getByRole('button', { name: 'Add check-in' }).isDisabled())
  await page.getByLabel('Saved check-ins').selectOption('2026-06-24')
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Home')
  await page.locator('.backups summary').click()
  const pending = page.waitForEvent('download')
  await click('Export JSON')
  const file = await pending
  const chunks = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk)
  await recovery()
  page.once('dialog', dialog => dialog.accept())
  await click('Delete check-in')
  assert.deepEqual((await read()).recovery, [])
  await click('Home')
  await page.locator('.backups summary').click()
  await page.locator('.backups input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.concat(chunks),
  })
  await page.getByText(/Recovery check-ins: 1/).waitFor()
  await click('Confirm restore')
  assert.deepEqual((await read()).recovery, edited.recovery)
  assert.deepEqual((await read()).sessions, saved.sessions)
})

test('competition prep persists independently of results and restores from JSON', async t => {
  const { page, click, read } = await open(t)
  await click('Log')
  await click('Competition')
  await page.getByLabel('Event name').fill('Earlier Open')
  await page.click('.match-add')
  await click('Win')
  await page.click('.save-btn')
  const before = await read()
  async function prep() {
    await click('Progress')
    await click('Competition')
    await click('Preparation')
  }
  await prep()
  await click('Plan event')
  await page.getByLabel('Event name').fill('Summer Open')
  await page.getByLabel('Event date').fill('2026-06-27')
  await page.getByLabel('Opening', { exact: true }).fill('Inside grip')
  await click('Remove task 5')
  await click('Add task')
  await page.getByLabel('Task 5', { exact: true }).fill('Bring spare belt')
  await click('Save event plan')
  await page.getByText('3 days to go').waitFor()
  await page.getByLabel('Bring spare belt').check()
  await page.reload()
  await prep()
  await page.getByText('1 / 5 complete').waitFor()
  await page.getByText('Inside grip').waitFor()
  await click('Edit plan')
  await page.getByLabel('Event date').fill('2026-06-24')
  await click('Save event plan')
  await page.getByText('Event day').waitFor()
  await click('Reuse plan')
  await page.getByLabel('Event date').fill('2026-06-23')
  await click('Save event plan')
  await page.getByText('Yesterday').waitFor()
  await page.getByText('0 / 5 complete').waitFor()
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  page.once('dialog', dialog => dialog.accept())
  await click('Delete plan')
  await click('Upcoming')
  await page.getByText('1 / 5 complete').waitFor()
  await click('Results')
  assert.equal(await page.locator('.trend-heading span').innerText(), '100%')
  const { eventPlans, ...rest } = await read()
  assert.deepEqual(rest, before)
  assert.equal(eventPlans.length, 1)
  await click('Home')
  await page.locator('.backups summary').click()
  const pending = page.waitForEvent('download')
  await click('Export JSON')
  const file = await pending
  const chunks = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk)
  const other = await open(t)
  await other.page.locator('.backups summary').click()
  await other.page.locator('.backups input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.concat(chunks),
  })
  await other.page.getByText(/Event plans: 1/).waitFor()
  await other.click('Confirm restore')
  await other.page.reload()
  assert.deepEqual((await other.read()).eventPlans, eventPlans)
  assert.deepEqual((await other.read()).competitions, before.competitions)
})

test('weekly journal and coaching feedback survive reload and JSON export without editing training', async t => {
  const session = { id: 's', date: '2026-06-23', createdAt: 123456, title: 'Evening class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: ['Kimura'], notes: 'Private drills' }
  const { page, click, read, uploads } = await open(t, { [key]: JSON.stringify({ sessions: [session] }) })
  async function journal() {
    await click('Progress')
    await click('Training')
    await click('Journal')
  }
  const fill = (name, value) => page.getByLabel(name, { exact: true }).fill(value)
  await journal()
  await page.getByText(/3 rounds/).first().waitFor()
  await click('Previous journal week')
  await click('Reflect on this week')
  await fill('What went well?', 'Sweeps')
  await fill('Focus for next week', 'Frames')
  await click('Save reflection')
  await click('Edit reflection')
  await fill('What was difficult?', 'Timing')
  await click('Save reflection')
  await click('Next journal week')
  await page.getByText(/Last week’s focus.*Frames/).waitFor()
  await click('Add coaching feedback')
  await fill('Coach', 'José')
  await fill('Technique', 'Half guard')
  await fill('Feedback', 'Find the underhook')
  await click('Save feedback')
  const saved = await read()
  assert.equal(saved.journal.length, 2)
  assert.equal(saved.journal[1].date, '2026-06-15')
  assert.equal(saved.journal[1].challenge, 'Timing')
  assert.equal(saved.sessions[0].notes, session.notes)
  await page.reload()
  await journal()
  await fill('Search journal', 'JOSE guard under')
  const entries = page.locator('.journal article')
  assert.equal(await entries.count(), 1)
  await click('To try')
  await click('Mark applied')
  assert.equal(await entries.count(), 0)
  await click('Feedback')
  await page.getByText('Mark to try').waitFor()
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Home')
  await page.locator('.backups summary').click()
  const pending = page.waitForEvent('download')
  await click('Export JSON')
  const file = await pending
  const chunks = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk)
  const backup = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  assert.equal(backup.journal[0].applied, true)
  assert.deepEqual(backup.sessions, saved.sessions)
  await journal()
  await click('Feedback')
  page.once('dialog', dialog => dialog.accept())
  await click('Delete')
  assert.deepEqual((await read()).journal, [saved.journal[1]])
  assert.deepEqual((await read()).sessions, saved.sessions)
  assert.equal(uploads.length, 0)
})

test('Home shows weekly progress and opens scheduled classes and preparation without writes', async t => {
  const date = '2026-06-24'
  const session = { id: 's', date, time: '10:00', createdAt: 123456, title: 'Morning class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [], durationMin: 60, intensity: 4 }
  const slot = { id: 'first', date, time: '10:00', title: 'Guard passing', gi: true, durationMin: 60 }
  const settings = { weeklyGoal: 2, planner: { targets: { '2026-06-22': 4 }, slots: [slot,
    { ...slot, id: 'evening', title: 'Open mat', time: '18:30', gi: false, durationMin: 90 }] } }
  const plan = { id: 'event', name: 'Summer Open', date: '2026-06-27', location: '', division: 'Gi',
    opening: 'Private game plan', top: '', bottom: '', fallback: '',
    checklist: [{ label: 'Private task', done: true }, { label: 'Pack gear', done: false }] }
  const data = { settings, sessions: [session], eventPlans: [plan, { ...plan, id: 'old', date: '2026-06-12', name: 'Past Open' }] }
  const original = JSON.stringify(data)
  const { page, click, raw } = await open(t, { [key]: original })
  await page.setViewportSize({ width: 320, height: 800 })
  const schedule = page.locator('.home-schedule')
  assert.match(await page.locator('.week-target').innerText(), /1 \/ 4 sessions/)
  assert.match(await page.locator('.week-target').innerText(), /3 to go · 2 to schedule/)
  assert.match(await schedule.innerText(), /Guard passing[\s\S]*Logged/)
  assert.match(await page.locator('.plan-next').innerText(), /Open mat[\s\S]*Scheduled/)
  assert.match(await schedule.innerText(), /Summer Open[\s\S]*3 days to go[\s\S]*1 \/ 2 tasks/)
  assert.doesNotMatch(await schedule.innerText(), /Private|Past Open/)
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await page.locator('.plan-next').click()
  await page.getByText('Open mat · No-Gi · 90 min', { exact: true }).waitFor()
  await click('Home')
  await click('View all (1) →')
  await page.locator('.prep').getByText('Summer Open').waitFor()
  await click('Home')
  await click('Progress')
  assert.equal(await page.getByRole('button', { name: 'Overview' }).getAttribute('aria-pressed'), 'true')
  await click('Home')
  await page.locator('.week-target').click()
  assert.equal(await page.locator('.planner .trend-heading span').innerText(), '1 / 4')
  assert.equal(await raw(key), original)
})

test('Home respects rest weeks and the next planned date in another week', async t => {
  const slot = { id: 'next', date: '2026-06-30', time: '18:00', title: 'Next week class', gi: true, durationMin: 60 }
  const original = JSON.stringify({ sessions: [], settings: { planner: { slots: [slot], targets: { '2026-06-22': 0 } } } })
  const { page, click, raw } = await open(t, { [key]: original })
  await page.getByText('Rest week', { exact: true }).waitFor()
  await page.locator('.plan-next').click()
  await click('Plan session')
  assert.equal(await page.getByLabel('Session date').inputValue(), slot.date)
  await click('Home')
  await click('Plan an event →')
  await page.getByRole('button', { name: 'Plan event', exact: true }).waitFor()
  assert.equal(await raw(key), original)
})

test('training reports compare dates and download filtered CSV files without changing history', async t => {
  const session = { id: 's', date: '2026-06-23', createdAt: 123456, title: 'Evening class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: ['Kimura'], notes: 'Private drills', durationMin: 60, intensity: 4 }
  const original = JSON.stringify({ sessions: [session, { ...session, id: 'a', gi: false, title: 'Open mat' },
    { ...session, id: 'b', date: '2026-05-10', title: 'Earlier class' }] })
  const { page, click, raw } = await open(t, { [key]: original })
  await page.setViewportSize({ width: 320, height: 760 })
  await click('Progress')
  await click('Training')
  await click('Reports')
  const counts = page.locator('.report-table tbody tr').first()
  assert.deepEqual(await counts.locator('td').allInnerTexts(), ['2', '1', '+1'])
  await click('Gi')
  assert.deepEqual(await counts.locator('td').allInnerTexts(), ['1', '1', '0'])
  await page.getByRole('combobox', { name: 'Compare with' }).selectOption('custom')
  await page.getByLabel('Comparison from').fill('2026-06-01')
  await page.getByRole('alert').waitFor()
  assert.equal(await page.locator('.report-export').count(), 0)
  await page.getByLabel('Comparison through').fill('2026-06-05')
  assert.deepEqual(await counts.locator('td').allInnerTexts(), ['1', '0', '+1'])
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  async function download(name) {
    const pending = page.waitForEvent('download')
    await click(name)
    const file = await pending
    assert.match(file.suggestedFilename(), /Gi-2026-05-26-to-2026-06-24\.csv$/)
    const chunks = []
    for await (const chunk of await file.createReadStream()) chunks.push(chunk)
    return Buffer.concat(chunks).toString('utf8')
  }
  const summary = await download('Export comparison CSV')
  assert.match(summary, /"Training load",240,0,240/)
  const detail = await download('Export sessions CSV')
  assert.match(detail, /Evening class/)
  assert.doesNotMatch(detail, /Private drills|Earlier class|Open mat/)
  await page.getByLabel('Include session notes').check()
  assert.match(await download('Export sessions CSV'), /Private drills/)
  assert.equal(await raw(key), original)
})

test('a sync pull during restore requires another review and preserves the incoming session', async t => {
  const session = { id: 'same', date: '2026-06-23', createdAt: 123456, title: 'Backup class',
    gi: true, rolls: 3, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [] }
  const { page, click, read, uploads } = await open(t, {}, true)
  await page.route(/\/rest\/v1\/sessions\?/, route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: [{ id: session.id, date: session.date, title: 'Synced class', gi: true, rolls: 1,
      round_min: 5, tags: [], created_at: '2026-06-23T12:00:00Z', updated_at: '2026-06-23T12:01:00Z' }],
  }))
  await page.locator('.backups summary').click()
  await page.locator('.backups input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ sessions: [session] })),
  })
  await page.getByRole('button', { name: 'Confirm restore' }).waitFor()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: true })
    window.dispatchEvent(new Event('online'))
  })
  await page.getByText(/Local history changed/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Confirm restore' }).count(), 0)
  await click('Review updated preview')
  await page.getByText(/Nothing to add/).waitFor()
  await click('Close preview')
  assert.equal((await read()).sessions[0].title, 'Synced class')
  assert.equal(uploads.length, 0)
})

test('weekly review separates attendance from plans and opens the selected week without writes', async t => {
  const date = '2026-06-24'
  const monday = '2026-06-22'
  const slot = { id: 'one', date, time: '10:00', title: 'Passing', gi: true, durationMin: 60 }
  const session = { id: 'log', date, time: '10:00', createdAt: 123456, title: 'Class', gi: true,
    rolls: 3, specific: 2, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: ['SLX'], durationMin: 60, intensity: 4 }
  const settings = { weeklyGoal: 2, planner: { targets: { [monday]: 3, '2026-06-15': 0 }, slots: [
    slot, { ...slot, id: 'missed', date: monday }, { ...slot, id: 'open', time: '20:00' },
  ] }, techniqueWeeks: [{ monday, focus: 'Guard entries', worked: '', next: '',
    drills: [{ tag: 'Single leg X', target: 30, reps: { [monday]: 12, [date]: 8 } }] }] }
  const recovery = [{ date, sleep: 3, energy: 4, soreness: 2, note: 'Private note' }]
  const journal = [{ id: 'r', date: '2026-06-15', kind: 'reflection', body: 'Previous reflection', challenge: '', next: '' }]
  const original = JSON.stringify({ settings, sessions: [session], recovery, journal })
  const { page, click, raw } = await open(t, { [key]: original })
  await page.setViewportSize({ width: 320, height: 740 })
  await click('Progress')
  await click('Training')
  await click('Weekly review')
  const review = page.locator('.weekly-review')
  assert.match(await review.locator('.trend-heading').innerText(), /1 \/ 3/)
  assert.match(await review.innerText(), /50%[\s\S]*1 matched · 1 missed · 1 open/)
  assert.deepEqual(await review.locator('.analysis-grid dd').allTextContents(), ['1h', '5', '1', '240', '3.0', '4.0', '2.0'])
  assert.match(await review.innerText(), /Guard entries[\s\S]*20 \/ 30 reps[\s\S]*1 tagged session/)
  assert.doesNotMatch(await review.innerText(), /Private note|Previous reflection/)
  assert.ok(await page.getByRole('button', { name: 'Next review week' }).isDisabled())
  await review.locator('summary').click()
  await review.locator('.review-tag').getByText('Single leg X').waitFor()
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Previous review week')
  assert.match(await review.innerText(), /Rest week[\s\S]*Reflection saved/)
  assert.equal(await review.locator('details[open]').count(), 0)
  await click('Open journal →')
  assert.equal(await page.getByLabel('Selected week only').isChecked(), true)
  await page.getByText('Previous reflection', { exact: true }).waitFor()
  await click('Weekly review')
  await click('This week')
  assert.match(await review.innerText(), /20 \/ 30 reps/)
  await click('Previous review week')
  await click('Open planner →')
  assert.match(await page.locator('.planner h2').first().innerText(), /Jun 15 – Jun 21/)
  assert.equal(await raw(key), original)
  await page.reload()
  assert.equal(await raw(key), original)
})

test('an open weekly review refreshes after sync without uploading device-only records', async t => {
  const recovery = [{ date: '2026-06-23', sleep: 4, energy: 3, soreness: 2, note: 'Local check-in' }]
  const { page, click, read, uploads } = await open(t, { [key]: JSON.stringify({ sessions: [], recovery }) }, true)
  await page.route(/\/rest\/v1\/sessions\?/, route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: [{ id: 'new', date: '2026-06-23', title: 'Training', gi: true, rolls: 4, specific: 1,
      round_min: 5, tags: [], created_at: '2026-06-23T12:00:00Z', updated_at: '2026-06-23T12:01:00Z' }],
  }))
  await click('Progress')
  await click('Training')
  await click('Weekly review')
  const progress = page.locator('.weekly-review .trend-heading')
  assert.match(await progress.innerText(), /0 \/ 2/)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: true })
    window.dispatchEvent(new Event('online'))
  })
  await progress.getByText('1 / 2').waitFor()
  assert.deepEqual(await page.locator('.weekly-review .analysis-grid dd').allTextContents(),
    ['—', '5', '1', '—', '4.0', '3.0', '2.0'])
  await click('Home')
  await page.getByText('Synced', { exact: true }).waitFor()
  assert.deepEqual((await read()).recovery, recovery)
  assert.equal(uploads.length, 0)
})

test('monthly and yearly reviews compare elapsed periods, show records and open the selected week without writes', async t => {
  const session = { id: 'a', date: '2026-06-04', time: '18:30', createdAt: 123456, title: 'Training',
    gi: true, rolls: 3, specific: 2, roundMin: 5, subsFor: 0, subsAgainst: 0, tags: [], durationMin: 75, intensity: 4 }
  const sessions = [session, { ...session, id: 'b', date: '2026-06-12', durationMin: 90, rolls: 8, gi: false },
    { ...session, id: 'c', date: '2026-06-23', durationMin: 60, rolls: 2 },
    { ...session, id: 'd', date: '2026-05-03', rolls: 7 }, { ...session, id: 'e', date: '2026-05-25', rolls: 4 },
    { ...session, id: 'later', date: '2026-06-25', rolls: 30 }]
  const promotions = [{ id: 'p', date: '2026-06-12', createdAt: 123456, updatedAt: 123456, belt: 'blue', stripes: 1 }]
  const original = JSON.stringify({ sessions, promotions })
  const { page, click, raw } = await open(t, { [key]: original })
  await page.setViewportSize({ width: 320, height: 800 })
  await click('Progress')
  await click('Training')
  await click('Month & year')
  const view = page.locator('.period-review')
  assert.equal(await view.locator('h2').innerText(), 'June 2026')
  assert.ok(await view.locator('.chip').evaluateAll(chips => chips.every(chip =>
    chip.scrollWidth <= chip.clientWidth && chip.offsetHeight <= 46)))
  assert.ok(await page.getByRole('button', { name: 'Next review month' }).isDisabled())
  assert.deepEqual(await view.locator('tbody tr:first-child td').allTextContents(), ['3', '1', '+2'])
  assert.match(await view.innerText(), /New record[\s\S]*Blue belt · 1 stripe/)
  assert.equal(await view.locator('.review-chart button').count(), 4)
  await click('Rounds')
  assert.equal(await view.locator('.trend-heading span').innerText(), '19')
  await click('Previous review month')
  assert.equal(await view.locator('.trend-heading span').innerText(), '15')
  await click('This month')
  await click('Yearly')
  assert.equal(await view.locator('h2').innerText(), '2026')
  assert.equal(await view.locator('.trend-heading span').innerText(), '34')
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  await click('Previous review year')
  assert.equal(await view.locator('.review-chart button').count(), 12)
  assert.ok(await page.evaluate(() => document.querySelector('.screens').scrollWidth <= innerWidth))
  assert.equal(await view.locator('.trend-heading span').innerText(), '0')
  await click('Next review year')
  await view.locator('.review-chart button').nth(4).click()
  await click('Review month →')
  assert.equal(await view.locator('h2').innerText(), 'May 2026')
  await view.locator('.review-chart button').first().click()
  await click('Review week →')
  assert.match(await page.locator('.weekly-review h2').innerText(), /Apr 27 – May 3/)
  await click('Month & year')
  assert.equal(await view.locator('h2').innerText(), 'May 2026')
  assert.equal(await raw(key), original)
  await page.reload()
  assert.equal(await raw(key), original)
})

test('a sync pull refreshes the annual review and leaves missing time and load unavailable', async t => {
  const { page, click, uploads } = await open(t, {}, true)
  await page.route(/\/rest\/v1\/sessions\?/, route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: [{ id: 'remote', date: '2026-06-12', title: 'Class', gi: true, rolls: 3, specific: 4,
      round_min: 5, tags: [], created_at: '2026-06-12T12:00:00Z', updated_at: '2026-06-12T12:01:00Z' }],
  }))
  await click('Progress')
  await click('Training')
  await click('Month & year')
  await click('Yearly')
  await click('Rounds')
  const view = page.locator('.period-review')
  assert.equal(await view.locator('.trend-heading span').innerText(), '0')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: true })
    window.dispatchEvent(new Event('online'))
  })
  await view.locator('.trend-heading').getByText('7', { exact: true }).waitFor()
  await view.getByText('First logged session').waitFor()
  for (const metric of ['Time', 'Load']) {
    await click(metric)
    assert.equal(await view.locator('.trend-heading span').innerText(), '—')
    assert.match(await view.locator('.review-chart button').last().getAttribute('aria-label'), /incomplete/)
  }
  await click('Home')
  await page.getByText('Synced', { exact: true }).waitFor()
  assert.equal(uploads.length, 0)
})
