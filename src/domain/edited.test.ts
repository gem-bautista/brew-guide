import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_RECIPES } from '../data/builtInRecipes'
import { loadEditedRecipes, loadFavorites, loadPersonalRecipes, saveEditedRecipes, savePersonalRecipes } from '../storage/library'
import { draftToRecipe, duplicateDraft, recipeToDraft, type RecipeDraft } from './draft'
import { DEFAULT_QUERY, libraryRecipes, queryRecipes } from './library'
import type { Recipe } from './schema'

const original = BUILT_IN_RECIPES.find((r) => r.id === 'kasuya-46-balanced')!

const save = (d: RecipeDraft): Recipe => {
  const r = draftToRecipe(d, 1000)
  if (!r.ok) throw new Error(r.errors.map((e) => e.text).join(' '))
  return r.recipe
}
const edit = (over: Partial<RecipeDraft>, of = original) => save({ ...recipeToDraft(of), ...over })

describe('editing a Built-in recipe', () => {
  it('makes an Edited recipe that keeps its id, Author and source but is no longer verified', () => {
    const e = edit({ dose: '18' })
    expect(e).toMatchObject({ id: 'kasuya-46-balanced', origin: 'edited', author: 'Tetsu Kasuya', doseG: 18, verification: 'user-supplied' })
    expect(e.source).toEqual(original.source)
  })
  it('stays an Edited recipe when edited again', () => {
    expect(edit({ name: 'Mine now' }, edit({ dose: '18' }))).toMatchObject({ origin: 'edited', author: 'Tetsu Kasuya', doseG: 18, name: 'Mine now' })
  })
  it('duplicates the edited version as a Personal recipe that does not credit the Author with the changes', () => {
    const copy = save(duplicateDraft(edit({ dose: '18' })))
    expect(copy).toMatchObject({ origin: 'personal', author: 'You', doseG: 18, copiedFromId: 'kasuya-46-balanced' })
    expect(copy.source?.label).toBe('Copied from your edit of 4:6 Method by Tetsu Kasuya')
  })
})

describe('libraryRecipes', () => {
  it('shows an Edited recipe in place of its original, without a second card', () => {
    const all = libraryRecipes(BUILT_IN_RECIPES, [edit({ dose: '18' })], [])
    expect(all).toHaveLength(BUILT_IN_RECIPES.length)
    expect(all.filter((r) => r.id === original.id).map((r) => r.doseG)).toEqual([18])
  })
  it('keeps the edit when the original is updated, and a Reset shows the newest original', () => {
    const updated = [{ ...original, doseG: 21 }]
    expect(libraryRecipes(updated, [edit({ dose: '18' })], [])[0]!.doseG).toBe(18)
    expect(libraryRecipes(updated, [], [])[0]!.doseG).toBe(21)
  })
  it('lists Edited and Personal recipes under Mine', () => {
    const e = edit({ dose: '18' })
    const all = libraryRecipes(BUILT_IN_RECIPES, [e], [save(duplicateDraft(original))])
    expect(queryRecipes(all, { ...DEFAULT_QUERY, source: 'mine' }, new Set()).map((r) => r.origin).sort()).toEqual(['edited', 'personal'])
  })
})

describe('saved edits', () => {
  const KEY = 'brew-guide:edited-recipes'
  let disk: Map<string, string>
  beforeEach(() => {
    disk = new Map()
    vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) })
  })

  it('survive a reload, and a Reset removes only that one', () => {
    const other = edit({ dose: '16' }, BUILT_IN_RECIPES.find((r) => r.id === 'hoffmann-ultimate-v60'))
    const e = edit({ dose: '18' })
    expect(saveEditedRecipes([e, other])).toBe(true)
    expect(loadEditedRecipes()).toEqual([e, other])
    saveEditedRecipes([other])
    expect(loadEditedRecipes()).toEqual([other])
  })
  it('skip an edit that cannot be read, and keep it on disk when something else is saved', () => {
    const broken = { ...edit({ dose: '18' }), steps: 'from a newer version' }
    disk.set(KEY, JSON.stringify([broken]))
    expect(loadEditedRecipes()).toEqual([])
    const other = edit({ dose: '16' }, BUILT_IN_RECIPES.find((r) => r.id === 'hoffmann-ultimate-v60'))
    saveEditedRecipes([other])
    expect(loadEditedRecipes()).toEqual([other])
    expect(JSON.parse(disk.get(KEY)!)).toContainEqual(broken)
  })
  it('and Personal recipes that cannot be read stay on disk too: they have no original to go back to', () => {
    const mine = save(duplicateDraft(original))
    const broken = { ...mine, id: 'broken', steps: 'from a newer version' }
    disk.set('brew-guide:personal-recipes', JSON.stringify([broken]))
    expect(loadPersonalRecipes()).toEqual([])
    savePersonalRecipes([mine])
    expect(loadPersonalRecipes()).toEqual([mine])
    expect(JSON.parse(disk.get('brew-guide:personal-recipes')!)).toContainEqual(broken)
  })
  it('do not lose every favorite to one that cannot be read', () => {
    disk.set('brew-guide:favorites', JSON.stringify(['a', 7, 'b']))
    expect([...loadFavorites()]).toEqual(['a', 'b'])
  })
})
