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

/** What the photo storage holds, as [id, photo] pairs. */
const photoStore = (page) => page.eval(() => new Promise((done, fail) => {
  const opening = indexedDB.open('brew-guide', 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore('photos', { keyPath: 'id' })
  opening.onerror = () => fail(opening.error)
  opening.onsuccess = () => {
    const all = opening.result.transaction('photos').objectStore('photos').getAll()
    all.onsuccess = () => { opening.result.close(); done(all.result.map((p) => [p.id, p.photo])) }
  }
}))
const added = (recipe, id, photo) => ({ ...recipe, id, name: `Added ${id}`, origin: 'personal', background: undefined, photo })
const cardPhoto = (page, id) => page.eval((i) => document.querySelector(`a[href="#/recipe/${i}"] img`)?.getAttribute('src'), id)
/** Picks a photo in the editor, as its file button would. */
const choosePhoto = (page) => page.eval(async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 50 })
  canvas.getContext('2d').fillRect(0, 0, 20, 20)
  const data = new DataTransfer()
  data.items.add(new File([await new Promise((ok) => canvas.toBlob(ok))], 'new.png', { type: 'image/png' }))
  const input = document.querySelector('input[type=file][accept^=image]')
  input.files = data.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
})
/** Presses Save backup and gives back the file's text instead of downloading it. */
const takeBackup = async (page) => {
  await page.eval(() => {
    URL.createObjectURL = (blob) => { void blob.text().then((t) => { window.backup = t }); return '#' }
    HTMLAnchorElement.prototype.click = () => {}
  })
  await page.click('Settings')
  await page.click('Save backup')
  await page.until(() => window.backup)
  return JSON.parse(await page.eval(() => window.backup))
}

/* ---- tests ---- */

test('photos: ones saved inside recipes move to the photo storage, and still show', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  const [one, two] = [await jpeg(page, 1), await jpeg(page, 2)]
  const unreadable = { id: 'from-a-newer-version', photo: one }
  await seed(page, {
    [PERSONAL]: [added(recipe, 'a', one), added(recipe, 'b', one), unreadable],
    [EDITED]: [{ ...recipe, origin: 'edited', background: undefined, photo: two }],
  })
  await page.open()
  await page.until(() => !localStorage.getItem('brew-guide:edited-recipes').includes('data:'))
  const personal = await stored(page, PERSONAL)
  const [edited] = await stored(page, EDITED)
  expect(personal[2], unreadable, 'a recipe this version cannot read')
  expect([personal[0].photo === personal[1].photo, personal[0].photo.startsWith('stored:')], [true, true], 'two recipes with one photo name the same stored one')
  expect((await photoStore(page)).sort(), [[personal[0].photo, one], [edited.photo, two]].sort(), 'stored photos')
  for (const when of ['right after moving', 'after a reload']) {
    expect([await cardPhoto(page, 'a'), await cardPhoto(page, 'b'), await cardPhoto(page, recipe.id)], [one, one, two], `photos on the cards ${when}`)
    await page.open()
  }
})

for (const [how, breakIt] of [
  ['storing fails', () => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') } }],
  ['the copy is damaged', () => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v) { return put.call(this, { ...v, photo: 'damaged' }) } }],
  ['the page ends before the recipes are rewritten', () => { Storage.prototype.setItem = () => { throw new DOMException('gone', 'QuotaExceededError') } }],
  ['the photo storage is missing', () => { IDBFactory.prototype.open = () => { throw new DOMException('no', 'SecurityError') } }],
]) test(`photos: when ${how}, the old ones stay and the next visit moves them`, async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  const photo = await jpeg(page, 3)
  const before = [added(recipe, 'a', photo)]
  await seed(page, { [PERSONAL]: before })
  const mend = await page.beforeLoad(breakIt)
  await page.open()
  await sleep(500)
  expect(await cardPhoto(page, 'a'), photo, 'the photo on its card')
  expect((await stored(page, PERSONAL))[0].photo, photo, 'the old copy')
  await mend()
  await page.open()
  await page.until(() => !localStorage.getItem('brew-guide:personal-recipes').includes('data:'))
  await page.until(async () => (await navigator.locks.query()).held.length === 0)
  const [{ photo: id }] = await stored(page, PERSONAL)
  expect(await photoStore(page), [[id, photo]], 'stored photos, without leftovers from the first try')
})

test('photos: 100 of normal size are saved, and travel in a backup to another device', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  // A real picture followed by filler, which browsers ignore: as big as a detailed photo, and quick to make.
  const makePhotos = `async () => {
    const bytes = atob((${(c) => { c.width = 640; c.height = 800; c.getContext('2d').fillRect(9, 9, 300, 300); return c.toDataURL('image/jpeg') }})(document.createElement('canvas')).split(',')[1])
    return Array.from({ length: 100 }, (_, i) => 'data:image/jpeg;base64,' + btoa(bytes + String(i).padStart(66_000, '-')))
  }`
  await page.click('Settings')
  await page.eval(`async (recipe) => {
    const recipes = (await (${makePhotos})()).map((photo, i) => ({ ...recipe, background: undefined, origin: 'personal', id: 'p' + i, name: 'Photo ' + i, photo }))
    const input = document.querySelector('input[type=file][accept*=json]'), data = new DataTransfer()
    data.items.add(new File([JSON.stringify({ app: 'brew-guide', version: 1, recipes })], 'backup.json'))
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }`, recipe)
  await page.until(() => document.querySelector('[role=status]'))
  expect(await page.eval(() => document.querySelector('[role=status]').textContent), 'Imported 100 recipes.', 'import message')
  const intact = async (when) => {
    await page.open()
    expect(await page.eval(`async () => {
      const photos = await (${makePhotos})()
      const images = photos.map((_, i) => document.querySelector('a[href="#/recipe/p' + i + '"] img'))
      images.forEach((img) => { img.loading = 'eager' })
      await Promise.all(images.map((img) => img.decode()))
      return { right: images.filter((img, i) => img.getAttribute('src') === photos[i]).length, inText: localStorage.getItem('brew-guide:personal-recipes').includes('data:') }
    }`), { right: 100, inText: false }, when)
  }
  await intact('photos after a reload')

  const backup = await takeBackup(page)
  expect(backup.recipes.filter((r) => r.photo.startsWith('data:image/jpeg')).length, 100, 'photos in the backup')
  await page.eval(() => new Promise((done) => { localStorage.clear(); indexedDB.deleteDatabase('brew-guide').onsuccess = () => done() }))
  await page.open()
  expect(await cardPhoto(page, 'p1'), undefined, 'photos on the new device before importing')
  await page.click('Settings')
  await importFile(page, backup)
  await page.until(() => document.querySelector('[role=status]'))
  await intact('photos after importing the backup')
})

test('photos: a stored one goes once nothing uses it', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  const photo = await jpeg(page, 5)
  await seed(page, { [PERSONAL]: [added(recipe, 'a', photo), added(recipe, 'b', photo)] })
  await page.open()
  await page.until(() => !localStorage.getItem('brew-guide:personal-recipes').includes('data:'))
  const held = async () => (await photoStore(page)).map(([, p]) => p)
  await page.click('Manage Added a')
  await page.click('Delete')
  await page.until(() => JSON.parse(localStorage.getItem('brew-guide:personal-recipes')).length === 1)
  await page.until(async () => (await navigator.locks.query()).held.length === 0)
  expect(await held(), [photo], 'after deleting one of the two recipes that use it')

  await page.open('#/edit/b')
  await choosePhoto(page)
  await page.until((old) => document.querySelector('[aria-label="Card preview"] img').getAttribute('src') !== old, photo)
  await page.click('Save recipe')
  const replaced = await cardPhoto(page, 'b')
  await page.until(async () => (await navigator.locks.query()).held.length === 0)
  expect([replaced !== photo, await held()], [true, [replaced]], 'after replacing the photo')

  await page.click('Manage Added b')
  await page.click('Delete')
  await page.until(() => JSON.parse(localStorage.getItem('brew-guide:personal-recipes')).length === 0)
  await page.until(async () => (await navigator.locks.query()).held.length === 0)
  expect(await held(), [], 'after deleting the last recipe')
})

test('photos: one that cannot be read shows the Brewer instead, and saving does not lose it', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  await seed(page, { [PERSONAL]: [added(recipe, 'a', 'stored:gone1')] })
  await page.open()
  expect(await page.eval(() => document.querySelector('a[href="#/recipe/a"] [role=img]').ariaLabel), 'V60, no photo', 'the card')
  await page.click('Manage Added a')
  await page.click('Edit')
  await page.click('Save recipe')
  await page.until(() => document.activeElement.ariaLabel === 'Manage Added a')
  expect((await stored(page, PERSONAL))[0].photo, 'stored:gone1', 'the photo the recipe names')
})

test('photos: when nothing can be saved, the person is told and the recipe keeps its words and photo', async (page) => {
  await page.open()
  await page.click('Manage 4:6 Method')
  await page.click('Duplicate')
  await page.until(() => document.querySelector('form'))
  await choosePhoto(page)
  await page.until(() => document.querySelector('[aria-label="Card preview"] img')?.src.startsWith('data:'))
  await page.eval(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await fillStorage(page)
  await page.click('Save recipe')
  await page.until(() => document.activeElement.ariaLabel === 'Manage 4:6 Method (copy)')
  expect(await page.sees('could not be saved'), true, 'a warning in the Library')
  await page.click('Manage 4:6 Method (copy)')
  await page.click('Edit')
  await page.until(() => document.querySelector('form'))
  expect(await page.eval(() => [document.querySelector('#f-name').value, document.querySelector('[aria-label="Card preview"] img').src.slice(0, 15)]),
    ['4:6 Method (copy)', 'data:image/jpeg'], 'the name and photo in the editor')
})

test('photos: a resumed brew still shows its photo', async (page) => {
  await page.open()
  const [recipe] = await builtIns(page)
  const photo = await jpeg(page, 7)
  await seed(page, { [PERSONAL]: [added(recipe, 'a', photo)] })
  await page.open('#/recipe/a')
  await page.click('Start brew')
  await page.click('Start now')
  await page.open('#/recipe/a')
  await page.click('Resume brew')
  for (let i = 0; i < 4; i++) await page.click('Next step')
  await page.click('Finish')
  await page.until(() => document.body.innerText.includes('Brew done'))
  expect(await page.eval(() => document.querySelector('#root img').getAttribute('src')), photo, 'the photo on Brew done')
})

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
  await page.size(375, 812)
  expect(await page.eval(() => [...document.querySelectorAll('fieldset label')].every((l) => { const r = l.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && r.right <= innerWidth })), true, 'swatches fit a phone and are big enough to tap')
  await page.eval(() => document.querySelector('fieldset').scrollIntoView({ block: 'end' }))
  await page.shot('phone')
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
    /** Runs `fn` in the page before the app's own code, on every load until the function it gives back is called. */
    async beforeLoad(fn) {
      const { identifier } = await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${fn})()` })
      return () => call('Page.removeScriptToEvaluateOnNewDocument', { identifier })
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
