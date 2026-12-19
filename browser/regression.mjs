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
