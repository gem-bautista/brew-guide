import { describe, expect, it } from 'vitest'
import { BUILT_IN_RECIPES } from '../data/builtInRecipes'
import { draftToRecipe, recipeToDraft, templateDraft, type RecipeDraft } from './draft'
import type { Recipe } from './schema'
import { exportJson, mergeBackup, parseImport } from './transfer'

const BUILT_IN_IDS = new Set(BUILT_IN_RECIPES.map((r) => r.id))
const save = (d: RecipeDraft): Recipe => {
  const r = draftToRecipe(d, 1000)
  if (!r.ok) throw new Error(r.errors.map((e) => e.text).join(' '))
  return r.recipe
}
const edit = (dose: string) => save({ ...recipeToDraft(BUILT_IN_RECIPES.find((r) => r.id === 'kasuya-46-balanced')!), dose })
const mine = (id: string) => save({ ...templateDraft(), id, name: 'My V60' })

type Shelf = { personal: Recipe[]; edited: Recipe[] }
const empty: Shelf = { personal: [], edited: [] }
const importInto = (shelf: Shelf, text: string) => {
  const file = parseImport(text)
  if (!file.ok) throw new Error(file.error)
  const { personal, edited } = mergeBackup(shelf, file, BUILT_IN_IDS)
  return { personal, edited }
}

describe('a backup with Edited recipes', () => {
  const e = edit('18')
  const backup = exportJson({ personal: [mine('a')], edited: [e] }, new Set())

  it('restores the edit as an edit on a new device, and changes nothing the second time', () => {
    const once = importInto(empty, backup)
    expect(once.edited).toEqual([e])
    expect(once.personal.map((r) => r.id)).toEqual(['a'])
    expect(importInto(once, backup)).toEqual(once)
  })

  it('keeps the edit already on the device and adds a different one as a Personal recipe marked as imported', () => {
    const here = { personal: [], edited: [edit('25')] }
    const after = importInto(here, backup)
    expect(after.edited).toEqual(here.edited)
    const copy = after.personal.find((r) => r.id !== 'a')
    expect(after.personal).toHaveLength(2)
    expect(copy).toMatchObject({ name: '4:6 Method (imported)', author: 'You', origin: 'personal', doseG: 18, copiedFromId: 'kasuya-46-balanced' })
    expect(copy!.source?.label).toBe('Imported edit of 4:6 Method by Tetsu Kasuya')
  })

  it('adds nothing when the same clashing backup is imported again, even after the user changed the imported copy', () => {
    const after = importInto({ personal: [], edited: [edit('25')] }, backup)
    expect(importInto(after, backup)).toEqual(after)
    const renamed = { ...after, personal: after.personal.map((r) => (r.id === 'a' ? r : { ...r, name: 'From the iPad' })) }
    expect(importInto(renamed, backup)).toEqual(renamed)
  })

  it('adds a later, different edit from the other device as its own copy', () => {
    const after = importInto({ personal: [], edited: [edit('25')] }, backup)
    const later = importInto(after, exportJson({ personal: [], edited: [{ ...e, doseG: 19 }] }, new Set()))
    expect(later.personal.map((r) => r.doseG).sort()).toEqual([15, 18, 19])
  })

  it('keeps an edit of a recipe this version of the app does not have, as a Personal recipe', () => {
    const after = importInto(empty, exportJson({ personal: [], edited: [{ ...e, id: 'from-a-newer-app' }] }, new Set()))
    expect(after.edited).toEqual([])
    expect(after.personal).toHaveLength(1)
  })

  it('counts an edit it cannot read as skipped', () => {
    const file = parseImport(JSON.stringify({ ...JSON.parse(backup), edited: [{ id: 'bad' }] }))
    expect(file.ok && [file.edited.length, file.skipped]).toEqual([0, 1])
  })
})

describe('a backup made before Edited recipes', () => {
  it('still imports', () => {
    const a = mine('a')
    const old = JSON.stringify({ app: 'brew-guide', version: 1, recipes: [a], favorites: ['a'] })
    expect(importInto(empty, old)).toEqual({ personal: [a], edited: [] })
  })
  it('adds nothing the second time, even for a recipe that carries a built-in id', () => {
    const old = JSON.stringify({ app: 'brew-guide', version: 1, recipes: [mine('kasuya-46-balanced')] })
    const once = importInto(empty, old)
    expect(once.personal).toHaveLength(1)
    expect(BUILT_IN_IDS.has(once.personal[0]!.id)).toBe(false)
    expect(importInto(once, old)).toEqual(once)
  })
})
