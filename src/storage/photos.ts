import { uid } from '../domain/clock'
import { isAddedPhoto, isStoredPhoto } from '../domain/photo'
import type { Recipe } from '../domain/schema'
import { loadEditedRecipes, loadPersonalRecipes, saveEditedRecipes, savePersonalRecipes } from './library'

/*
 * Photos people add live in IndexedDB, which has room for hundreds; localStorage holds only a few megabytes.
 * In memory and in backups a recipe carries its photo itself. Only the copy in localStorage names it by id,
 * so nothing outside this file has to know (ADR 0007).
 */
interface StoredPhoto { id: string; photo: string }

/** Safari has been seen never to answer, and a page that waits for ever is worse than one without its photos. */
const PATIENCE_MS = 5000

/** Runs one transaction and gives back its results once the browser has finished it. */
function inStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>[]): Promise<T[]> {
  return new Promise((done, fail) => {
    setTimeout(fail, PATIENCE_MS, new Error('The photo storage did not answer.'))
    const opening = indexedDB.open('brew-guide', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('photos', { keyPath: 'id' })
    opening.onerror = () => fail(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      try {
        const tx = db.transaction('photos', mode)
        const requests = work(tx.objectStore('photos'))
        tx.oncomplete = () => done(requests.map((r) => r.result))
        tx.onabort = () => fail(tx.error)
      } catch (e) {
        fail(e)
      } finally {
        // Takes effect once the transaction is over.
        db.close()
      }
    }
  })
}

/** One save at a time, over all open tabs, so none removes a photo another has stored but not yet named in a recipe. */
const inTurn = <T>(job: () => Promise<T>): Promise<T> =>
  // Missing on plain-http pages, such as a phone opening the dev server.
  navigator.locks ? navigator.locks.request('brew-guide:photos', job) as Promise<T> : job()

/** The id each photo is stored under, so recipes that share a photo share the stored one. */
const idOf = new Map<string, string>()

/**
 * The recipes as they go to localStorage: each added photo is stored, read back, and replaced by its id.
 * If that fails the photos stay inside the recipes, which is where they all were once, and the next save tries again.
 */
async function putAway(recipes: readonly Recipe[]): Promise<readonly Recipe[]> {
  const photos = [...new Set(recipes.flatMap((r) => (isAddedPhoto(r.photo) ? [r.photo] : [])))]
  if (!photos.length) return recipes
  try {
    const [ids] = await inStore('readonly', (s) => [s.getAllKeys()])
    const stored = new Set<unknown>(ids)
    const missing = photos.filter((p) => !stored.has(idOf.get(p)))
    for (const photo of missing) idOf.set(photo, `stored:${uid()}`)
    if (missing.length) {
      await inStore('readwrite', (s) => missing.map((photo) => s.put({ id: idOf.get(photo)!, photo } satisfies StoredPhoto)))
      const back = await inStore<StoredPhoto | undefined>('readonly', (s) => missing.map((photo) => s.get(idOf.get(photo)!)))
      if (missing.some((photo, i) => back[i]?.photo !== photo)) throw new Error('A photo did not read back as it was stored.')
    }
    return recipes.map((r) => (isAddedPhoto(r.photo) ? { ...r, photo: idOf.get(r.photo) } : r))
  } catch (e) {
    console.warn('Brew Guide could not move photos to the larger storage', e)
    return recipes
  }
}

/** Removes stored photos that nothing in localStorage names any more, recipes this version cannot read included. */
async function sweep(): Promise<void> {
  try {
    const onDisk = JSON.stringify(localStorage)
    const [ids] = await inStore('readonly', (s) => [s.getAllKeys()])
    const unused = ids!.filter((id) => !onDisk.includes(String(id)))
    if (unused.length) await inStore('readwrite', (s) => unused.map((id) => s.delete(id)))
  } catch {
    /* they only take up room, and the next save tries again */
  }
}

const withSave = (save: (recipes: readonly Recipe[]) => boolean) => (recipes: readonly Recipe[]): Promise<boolean> =>
  inTurn(async () => {
    const saved = save(await putAway(recipes))
    if (saved) await sweep()
    return saved
  })

/** False if the recipes could not be saved; they then last only until the page closes. */
export const savePersonalWithPhotos = withSave(savePersonalRecipes)
export const saveEditedWithPhotos = withSave(saveEditedRecipes)

/** Puts stored photos back into their recipes. One that cannot be read leaves its id there, so saving does not lose it. */
export async function withPhotos(recipes: Recipe[]): Promise<Recipe[]> {
  if (!recipes.some((r) => isStoredPhoto(r.photo))) return recipes
  const [all = []] = await inStore<StoredPhoto[]>('readonly', (s) => [s.getAll()]).catch(() => [])
  for (const { id, photo } of all) idOf.set(photo, id)
  const byId = new Map(all.map(({ id, photo }) => [id, photo]))
  return recipes.map((r) => (isStoredPhoto(r.photo) ? { ...r, photo: byId.get(r.photo) ?? r.photo } : r))
}

/** Moves photos saved inside recipes, as all of them once were. The old copies go only when the whole list is rewritten. */
export const carryOverPhotos = (): Promise<void> =>
  inTurn(async () => {
    for (const [load, save] of [[loadPersonalRecipes, savePersonalRecipes], [loadEditedRecipes, saveEditedRecipes]] as const) {
      const before = load()
      const after = await putAway(before)
      // Refused, the old list is still whole, and the next visit tries again.
      if (after !== before && save(after)) await sweep()
    }
  })
