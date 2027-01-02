/*
 * Drives the real app in a headless Chrome or Edge, for what the Node tests cannot see: focus, storage
 * under StrictMode, whole flows, and the production build. Each test gets its own browser context, so
 * they share no storage and run side by side. Any console error or uncaught exception fails its test.
 *
 *   node scripts/browser-test.mjs                      all tests (the last one needs dist/)
 *   node scripts/browser-test.mjs "brew"               tests whose name contains "brew"
 *   SHOTS=some/folder node scripts/browser-test.mjs    also save a screenshot at the end of each test
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer, preview } from 'vite'

const BROWSERS = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
]
const WAIT_MS = 15_000
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const tests = []
const test = (name, run) => tests.push({ name, run })
function expect(actual, wanted, what) {
  const [a, w] = [JSON.stringify(actual), JSON.stringify(wanted)]
  if (a !== w) throw new Error(`${what}\n      expected ${w}\n      got      ${a}`)
}

/* ---- helpers that run inside the page ---- */

const PERSONAL = 'brew-guide:personal-recipes'
const EDITED = 'brew-guide:edited-recipes'
const SESSION = 'brew-guide:active-session'
const stored = (page, key) => page.eval((k) => JSON.parse(localStorage.getItem(k)), key)
const builtIns = (page) => page.eval(async () => (await import('/src/data/builtInRecipes.ts')).BUILT_IN_RECIPES)
const seed = (page, entries) => page.eval((all) => { for (const [k, v] of Object.entries(all)) localStorage.setItem(k, JSON.stringify(v)) }, entries)
const startedAgo = (ms) => ({ startedAtMs: Date.now() - ms, pausedTotalMs: 0, skippedSec: 0 })
const fillStorage = (page) => page.eval(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } })
const importFile = (page, backup) => page.eval((text) => {
  const input = document.querySelector('input[type=file][accept*=json]'), data = new DataTransfer()
  data.items.add(new File([text], 'backup.json', { type: 'application/json' }))
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
}, JSON.stringify({ app: 'brew-guide', version: 1, favorites: [], ...backup }))

/** The first picture inside an element, once it has loaded: its file and the colour behind it. */
const picture = (page, within) => page.eval(async (css) => {
  const img = document.querySelector(`${css} img`)
  img.loading = 'eager'
  await img.decode()
  return [img.getAttribute('src').slice(0, 60), getComputedStyle(img).backgroundColor]
}, within)
const pick = (page, color) => page.eval((c) => document.querySelector(`input[type=radio][aria-label=${c}]`).click(), color)
/** A small real JPEG, different for every number. */
const jpeg = (page, n) => page.eval((i) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 80 })
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = `rgb(${i % 256} ${i >> 8} 90)`
  ctx.fillRect(0, 0, 64, 80)
  return canvas.toDataURL('image/jpeg')
}, n)

/* ---- tests ---- */

test('background: a new color shows on the card, the page and after a reload, and Reset brings the original back', async (page) => {
  const card = 'a[href="#/recipe/kasuya-46-balanced"]'
  const file = 'photos/recipes/kasuya-46-balanced.webp'
  await page.open()
  expect(await picture(page, card), [file, 'rgb(242, 107, 31)'], 'the card before any change')
  await page.click('Manage 4:6 Method')
  await page.click('Edit')
  await page.until(() => document.querySelector('fieldset'))
  expect(await page.eval(() => [...document.querySelectorAll('input[type=radio]')].map((i) => i.ariaLabel + (i.checked ? '*' : ''))),
    ['orange*', 'red', 'brick', 'amber', 'yellow', 'cream', 'sage', 'ice', 'teal', 'night'], 'the colors offered, and the chosen one')
  await pick(page, 'teal')
  expect(await picture(page, '[aria-label="Card preview"]'), [file, 'rgb(92, 122, 123)'], 'the live card')
  await page.shot('editor')
  await page.click('Save recipe')
  await page.until(() => document.body.innerText.includes('Edited by you'))
  await page.eval(() => localStorage.setItem('brew-guide:theme', 'dark'))
  await page.open()
  expect(await picture(page, card), [file, 'rgb(92, 122, 123)'], 'the card after a reload, in the dark theme')
  await page.open('#/recipe/kasuya-46-balanced')
  expect(await picture(page, '#root'), [file, 'rgb(92, 122, 123)'], 'the recipe page')
  await page.click('Reset')
  await page.until(() => !document.body.innerText.includes('Edited by you'))
  expect(await picture(page, '#root'), [file, 'rgb(242, 107, 31)'], 'the recipe page after Reset')
  expect(await stored(page, EDITED), [], 'edits kept after Reset')
})

test('background: not offered for a flat photo saved earlier, which still shows', async (page) => {
  await page.open()
  const [{ background: _, ...recipe }] = await builtIns(page)
  const photo = await jpeg(page, 1)
  await seed(page, { [PERSONAL]: [{ ...recipe, id: 'flat', origin: 'personal', photo }] })
  await page.open('#/edit/flat')
  await page.until(() => document.querySelector('[aria-label="Card preview"] img'))
  expect((await picture(page, '[aria-label="Card preview"]'))[0], photo.slice(0, 60), 'the photo in the editor')
  expect(await page.eval(() => document.querySelectorAll('input[type=radio]').length), 0, 'colors offered')
})

test('sheet: choosing something keeps focus on it, and Escape returns focus to the opener', async (page) => {
  await page.open()
  await page.click('Filters')
  await page.click('Under 3 min')
  expect(await page.focused(), 'Under 3 min', 'focus after choosing a filter')
  await page.key('Escape')
  await page.until(() => !document.querySelector('[role=dialog]'))
  expect(await page.focused(), 'Filters1', 'focus after Escape')
  await page.click('Settings')
  await page.click('Dark')
  expect(await page.focused(), 'Dark', 'focus after choosing a theme')
})

test('brew in progress: offered while it can be resumed, never once it has expired', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  await seed(page, { [SESSION]: { recipe, session: startedAgo(24 * 3600_000) } })
  await page.open()
  expect(await page.sees('Brew in progress'), false, 'a day-old brew is offered in the Library')
  await seed(page, { [SESSION]: { recipe, session: startedAgo(20_000) } })
  await page.open()
  await page.click('Brew in progress')
  await page.click('Resume brew')
  await page.until(() => document.querySelector('[role=timer]'))
})

test('brew in progress: not offered when its recipe is gone', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  await seed(page, { [SESSION]: { recipe: { ...recipe, id: 'deleted', origin: 'personal' }, session: startedAgo(20_000) } })
  await page.open()
  expect(await page.sees('Brew in progress'), false, 'the Library links to a recipe that does not exist')
})

test('storage: loading rewrites nothing, and saving keeps recipes this version cannot read', async (page) => {
  const unreadable = { id: 'from-a-newer-version', name: 'Mine' }
  await page.open()
  await seed(page, { [PERSONAL]: [unreadable] })
  await page.open()
  expect(await stored(page, PERSONAL), [unreadable], 'personal recipes after only loading the page')
  await page.open('#/duplicate/kasuya-46-balanced')
  await page.click('Save recipe')
  await page.until(() => document.body.innerText.includes('4:6 Method (copy)'))
  expect((await stored(page, PERSONAL)).map((r) => r.name).sort(), ['4:6 Method (copy)', 'Mine'], 'personal recipes after saving another')
})

test('storage full: an import says it was not saved', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  await page.click('Settings')
  await fillStorage(page)
  await importFile(page, { recipes: [{ ...recipe, id: 'mine', origin: 'personal' }] })
  await page.until(() => document.querySelector('[role=status]'))
  const message = await page.eval(() => document.querySelector('[role=status]').textContent)
  expect(/not|could/.test(message) && message.includes('storage'), true, `import message was "${message}"`)
})

test('storage full: saving from a recipe page warns there', async (page) => {
  await page.open('#/recipe/kasuya-46-balanced')
  await page.click('Edit')
  await page.until(() => document.querySelector('form'))
  await fillStorage(page)
  await page.click('Save recipe')
  await page.until(() => document.body.innerText.includes('Edited by you'))
  expect(await page.sees('could not be saved'), true, 'a warning on the page the user lands on')
})

test('storage full: a favorite that was not saved warns', async (page) => {
  await page.open()
  await fillStorage(page)
  await page.click('Add 4:6 Method to favorites')
  await page.until(() => document.querySelector('[aria-pressed=true][aria-label^="Remove 4:6 Method"]'))
  expect(await page.sees('could not be saved'), true, 'a warning in the Library')
})

test('editor: goes back to where it was opened, and the Library to the card it was about', async (page) => {
  await page.open()
  await page.click('Manage 1-2-1 V60')
  await page.click('Edit')
  await page.click('Cancel')
  expect(await page.focused(), 'Manage 1-2-1 V60', 'focus after cancelling an edit opened from the Library')
  await page.click('Manage 1-2-1 V60')
  await page.click('Duplicate')
  await page.click('Save recipe')
  expect(await page.focused(), 'Manage 1-2-1 V60 (copy)', 'focus after saving a copy opened from the Library')
  await page.click('1-2-1 V60 (copy)')
  await page.click('Edit')
  await page.click('Cancel')
  await page.until(() => location.hash.startsWith('#/recipe/') && document.body.innerText.includes('Start brew'))
})

test('recipe page: a personal recipe can be duplicated there, and its buttons fit a phone', async (page) => {
  await page.open('#/duplicate/kasuya-46-balanced')
  await page.click('Save recipe')
  await page.click('4:6 Method (copy)')
  await page.size(375, 812)
  await page.until(() => document.body.innerText.includes('Start brew'))
  expect(await page.eval(() => {
    const row = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Delete').parentElement
    return { actions: [...row.children].map((e) => e.textContent), fits: [...row.children].every((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth) }
  }), { actions: ['Edit', 'Duplicate and edit', 'Delete'], fits: true }, 'actions on a personal recipe')
  await page.eval(() => window.scrollTo(0, document.body.scrollHeight))
  await page.shot('phone')
  await page.click('Duplicate and edit')
  await page.click('Save')
  await page.until(() => document.querySelector('h1')?.textContent === '4:6 Method (copy) (copy)')
})

test('brew: runs from start to done, keeping the screen awake after the app was in the background', async (page) => {
  await page.open('#/recipe/kasuya-46-balanced')
  await page.eval(() => {
    window.held = 0
    let locks = []
    const request = async () => {
      const lock = { released: false, release: async () => { if (!lock.released) { lock.released = true; window.held-- } } }
      window.held++
      locks.push(lock)
      return lock
    }
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
    // What a browser does: hiding the page releases every lock.
    window.show = (on) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'visible' : 'hidden') })
      if (!on) { locks.forEach((l) => void l.release()); locks = [] }
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  await page.click('Start brew')
  await page.click('Start now')
  await page.until(() => window.held === 1)
  await page.shot('brewing')
  await page.eval(() => window.show(false))
  expect(await page.eval(() => window.held), 0, 'locks held in the background')
  await page.eval(() => window.show(true))
  await sleep(300)
  expect(await page.eval(() => window.held), 1, 'locks held after coming back')
  for (let i = 0; i < 4; i++) await page.click('Next step')
  await page.click('Finish')
  await page.until(() => document.body.innerText.includes('Brew done'))
  await page.until(() => window.held === 0)
})

test('pages: every built-in opens, and both brewing scenes draw, without errors', async (page) => {
  await page.open()
  await page.eval(() => localStorage.setItem('brew-guide:theme', 'dark'))
  for (const r of await builtIns(page)) {
    await page.open(`#/recipe/${r.id}`)
    await page.until((name) => document.querySelector('h1')?.textContent === name, r.name)
  }
  for (const [id, scene] of [['kasuya-46-iced', '.poster:not(.loading) canvas'], ['wac-2025-nemo-pop', 'section svg[viewBox="0 -116 400 616"]']]) {
    await page.open(`#/recipe/${id}`)
    await page.click('Start brew')
    await page.until((css) => document.querySelector(css), scene)
  }
  await page.open('#/new')
  await page.click('Save recipe')
  await page.until(() => document.body.innerText.includes('Give the recipe a name.'))
})

test('production build: loads under its deployed path with its photos, offline too', async (page) => {
  await page.openBuilt()
  await page.eval(() => navigator.serviceWorker.ready.then(() => true))
  await page.offline()
  await page.openBuilt()
  const broken = await page.eval(async () => {
    const images = [...document.querySelectorAll('li img')]
    images.forEach((i) => { i.loading = 'eager' })
    await Promise.all(images.map((i) => i.decode().catch(() => {})))
    return { count: images.length > 0, broken: images.filter((i) => !i.naturalWidth).map((i) => i.src) }
  })
  expect(broken, { count: true, broken: [] }, 'card photos')
})

/* ---- running them ---- */

async function launch() {
  const path = BROWSERS.find((p) => p && existsSync(p))
  if (!path) throw new Error('No Chrome or Edge found. Install one, or set CHROME_PATH to its program file.')
  const profile = mkdtempSync(join(tmpdir(), 'brew-guide-browser-'))
  const child = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-sandbox', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
  const portFile = join(profile, 'DevToolsActivePort')
  for (let waited = 0; !existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2; waited += 100) {
    if (waited > WAIT_MS) { child.kill(); throw new Error(`The browser did not start: ${path}`) }
    await sleep(100)
  }
  const [port, address] = readFileSync(portFile, 'utf8').trim().split('\n')
  const socket = new WebSocket(`ws://127.0.0.1:${port}${address}`)
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail })
  let last = 0
  const replies = new Map(), listeners = new Map()
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (!m.id) return listeners.get(m.sessionId)?.(m)
    const { ok, fail } = replies.get(m.id)
    replies.delete(m.id)
    if (m.error) fail(new Error(m.error.message))
    else ok(m.result)
  }
  const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    replies.set(++last, { ok, fail })
    socket.send(JSON.stringify({ id: last, method, params, sessionId }))
  })
  const close = async () => {
    const gone = new Promise((done) => child.once('exit', done))
    await send('Browser.close').catch(() => child.kill())
    await Promise.race([gone, sleep(3000)])
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* the system clears its temp folder */ }
  }
  return { send, listeners, close }
}

async function newPage({ send, listeners }, urls, name) {
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, width: 1100, height: 900 })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const call = (method, params) => send(method, params, sessionId)
  const errors = []
  listeners.set(sessionId, ({ method, params }) => {
    if (method === 'Page.javascriptDialogOpening') void call('Page.handleJavaScriptDialog', { accept: true })
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((a) => a.value ?? a.description).join(' '))
    if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(`${params.entry.text} ${params.entry.url ?? ''}`)
  })
  await Promise.all([call('Page.enable'), call('Runtime.enable'), call('Log.enable'), call('Network.enable'), call('Emulation.setFocusEmulationEnabled', { enabled: true })])

  const page = {
    errors,
    async eval(fn, ...args) {
      const r = await call('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    },
    async until(fn, ...args) {
      for (const end = Date.now() + WAIT_MS; Date.now() < end; await sleep(50)) {
        if (await page.eval(`(...a) => !!(${fn})(...a)`, ...args).catch(() => false)) return
      }
      throw new Error(`waited ${WAIT_MS / 1000} s for: ${fn} ${args}`)
    },
    async load(url) {
      // By way of a blank page, so a new hash is a fresh load and not a hash change.
      await call('Page.navigate', { url: 'about:blank' })
      await page.until(() => location.href === 'about:blank')
      await call('Page.navigate', { url })
      await page.until(() => document.querySelector('h1'))
    },
    open: (hash = '') => page.load(`${urls.dev}${hash}`),
    openBuilt: () => page.load(urls.built),
    sees: (text) => page.eval((t) => document.body.innerText.includes(t), text),
    focused: () => page.eval(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent),
    /** A real mouse click on the first visible button or link whose name or text starts with `name`. */
    async click(name) {
      const find = (n) => [...document.querySelectorAll('button, a')].find((e) =>
        [e.getAttribute('aria-label'), e.textContent.trim()].some((t) => t?.startsWith(n)) && e.checkVisibility())
      await page.until(find, name)
      const at = await page.eval(`async (n) => {
        const e = (${find})(n)
        e.scrollIntoView({ block: 'center' })
        // Sheets slide in; wait until it stands still.
        for (let was; ;) { const r = e.getBoundingClientRect(), now = r.x + ',' + r.y; if (was === now) return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; was = now; await new Promise((d) => setTimeout(d, 50)) }
      }`, name)
      for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
      await sleep(100)
    },
    offline: () => call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }),
    size: (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
    async key(key) {
      for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key, code: key })
    },
    async shot(label) {
      if (!process.env.SHOTS) return
      await sleep(400)
      mkdirSync(process.env.SHOTS, { recursive: true })
      const { data } = await call('Page.captureScreenshot')
      writeFileSync(join(process.env.SHOTS, `${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 50)}-${label}.png`), Buffer.from(data, 'base64'))
    },
  }
  return page
}

const wanted = tests.filter((t) => t.name.includes(process.argv[2] ?? ''))
if (!wanted.length) throw new Error(`No browser test has "${process.argv[2]}" in its name.`)
if (!existsSync(resolve('dist/index.html'))) throw new Error('dist/ is missing. Run `npm run build` first, or `npm run check`, which does.')

const began = Date.now()
const quiet = { logLevel: 'error' }
const [dev, built, browser] = await Promise.all([
  createServer({ ...quiet, server: { port: 5190 } }).then((s) => s.listen()),
  preview({ ...quiet, preview: { port: 5290 } }),
  launch(),
])
const urls = { dev: dev.resolvedUrls.local[0], built: built.resolvedUrls.local[0] }
let failed = 0
try {
  // One load first: the dev server prepares its modules once instead of once per test.
  await (await newPage(browser, urls, 'warm up')).open()
  const queue = [...wanted]
  // Four at a time, so a laptop or a CI machine is not swamped and timings stay honest.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const page = await newPage(browser, urls, t.name)
      let problem
      try {
        await t.run(page)
        if (page.errors.length) problem = `the page logged errors:\n      ${page.errors.join('\n      ')}`
      } catch (e) {
        problem = e.message
      }
      await page.shot('end')
      if (problem) failed++
      console.log(problem ? `FAIL  ${t.name}\n      ${problem}` : `ok    ${t.name}`)
    }
  }))
} finally {
  await Promise.all([browser.close(), dev.close(), built.close()])
}
console.log(`${wanted.length - failed} of ${wanted.length} browser tests passed in ${((Date.now() - began) / 1000).toFixed(1)} s`)
process.exit(failed ? 1 : 0)
