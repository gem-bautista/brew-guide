import { describe, expect, it } from 'vitest'
import { BUILT_IN_RECIPES } from '../data/builtInRecipes'
import { draftToRecipe, duplicateDraft, recipeToDraft, templateDraft } from './draft'
import { coverCrop } from './photo'
import { RecipeSchema } from './schema'

// Lists the bundled photos without loading them.
const BUNDLED = new Set(Object.keys(import.meta.glob('../../public/photos/recipes/*.webp')).map((k) => k.replace('../../public/', '')))

describe('coverCrop', () => {
  it('takes a centred 4:5 slice from a landscape video still', () => {
    expect(coverCrop(1280, 720)).toEqual({ x: 352, y: 0, w: 576, h: 720 })
  })
  it('trims top and bottom off a tall phone photo', () => {
    const c = coverCrop(3000, 4000)
    expect(c.w).toBe(3000)
    expect(c.h).toBeCloseTo(3750)
    expect(c.y).toBeCloseTo(125)
  })
})

describe('recipe photos', () => {
  it('gives every built-in a bundled photo that exists, with a description', () => {
    for (const r of BUILT_IN_RECIPES) {
      expect(r.photo, r.id).toBe(`photos/recipes/${r.id}.webp`)
      expect(BUNDLED.has(r.photo!), r.photo).toBe(true)
      expect(r.photoAlt, r.id).toBeTruthy()
    }
  })

  it('accepts a stored JPEG but never an image from another site', () => {
    const base = BUILT_IN_RECIPES[0]!
    expect(RecipeSchema.safeParse({ ...base, photo: 'data:image/jpeg;base64,/9j/4AAQ' }).success).toBe(true)
    expect(RecipeSchema.safeParse({ ...base, photo: 'https://example.com/track.gif' }).success).toBe(false)
    expect(RecipeSchema.safeParse({ ...base, photo: 'photos/../secret.jpg' }).success).toBe(false)
    expect(RecipeSchema.safeParse({ ...base, photo: 'stored:https://example.com/track.gif' }).success).toBe(false)
  })

  it('keeps a photo through the editor, and a new recipe starts without one', () => {
    expect(templateDraft().photo).toBe('')
    const draft = { ...templateDraft(), name: 'Mine', photo: 'data:image/jpeg;base64,/9j/4AAQ' }
    const saved = draftToRecipe(draft, 0)
    expect(saved.ok && saved.recipe.photo).toBe(draft.photo)

    const built = BUILT_IN_RECIPES[0]!
    const again = draftToRecipe(recipeToDraft(built), 0)
    expect(again.ok && again.recipe.photo).toBe(built.photo)
    expect(again.ok && again.recipe.photoAlt).toBe(built.photoAlt)
  })

  it('keeps a chosen background through editing and duplicating, and accepts only colours from the set', () => {
    const built = BUILT_IN_RECIPES[0]!
    const edited = draftToRecipe({ ...recipeToDraft(built), background: 'teal' }, 0)
    expect(edited.ok && edited.recipe).toMatchObject({ photo: built.photo, background: 'teal' })
    const copy = edited.ok && draftToRecipe(duplicateDraft(edited.recipe), 0)
    expect(copy && copy.ok && copy.recipe.background).toBe('teal')
    expect(RecipeSchema.safeParse({ ...built, background: '#123456' }).success).toBe(false)
  })

  it('reads a bundled photo saved before the cut-outs as the same picture on the same colour', () => {
    for (const { background, ...r } of BUILT_IN_RECIPES) {
      const before = { ...r, photo: `photos/recipes/${r.id}.jpg` }
      expect(RecipeSchema.parse(before)).toMatchObject({ photo: r.photo, background })
      // Read again after saving, it must still be the same text, or importing an old backup would add it twice.
      expect(JSON.stringify(RecipeSchema.parse(RecipeSchema.parse(before)))).toBe(JSON.stringify(RecipeSchema.parse(before)))
    }
  })

  it('leaves a flat photo the user added as it was, with no background to change', () => {
    const flat = RecipeSchema.parse({ ...BUILT_IN_RECIPES[0]!, background: undefined, photo: 'data:image/jpeg;base64,/9j/4AAQ' })
    expect(flat.photo).toBe('data:image/jpeg;base64,/9j/4AAQ')
    expect(recipeToDraft(flat).background).toBeUndefined()
  })
})
