import { z } from 'zod'
import { RecipeSchema, type Recipe } from '../domain/schema'

const FAVORITES_KEY = 'brew-guide:favorites'
const PERSONAL_KEY = 'brew-guide:personal-recipes'
const EDITED_KEY = 'brew-guide:edited-recipes'

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : undefined
  } catch {
    return undefined
  }
}

/** False when the browser refused the write: storage is full (photos fill it fastest) or unavailable. */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function loadFavorites(): Set<string> {
  const parsed = z.array(z.string()).safeParse(read(FAVORITES_KEY))
  return new Set(parsed.success ? parsed.data : [])
}

export function saveFavorites(ids: ReadonlySet<string>): void {
  write(FAVORITES_KEY, [...ids])
}

function readList(key: string): unknown[] {
  const raw = read(key)
  return Array.isArray(raw) ? raw : []
}

/** Recipes that fail validation are skipped so one bad entry cannot break the Library. */
function valid(raw: unknown[], origin: Recipe['origin']): Recipe[] {
  return raw.flatMap((r) => {
    const parsed = RecipeSchema.safeParse(r)
    return parsed.success && parsed.data.origin === origin ? [parsed.data] : []
  })
}

export const loadPersonalRecipes = (): Recipe[] => valid(readList(PERSONAL_KEY), 'personal')

/** The user's versions of Built-in recipes. One that cannot be read is left out, so its original shows. */
export const loadEditedRecipes = (): Recipe[] => valid(readList(EDITED_KEY), 'edited')

/** Returns false if the recipes could not be saved; they then last only until the page closes. */
export function savePersonalRecipes(recipes: readonly Recipe[]): boolean {
  return write(PERSONAL_KEY, recipes)
}

/** Like savePersonalRecipes, but edits that could not be read stay on disk until a new edit of the same recipe replaces them. */
export function saveEditedRecipes(recipes: readonly Recipe[]): boolean {
  const replaced = new Set(recipes.map((r) => r.id))
  const unread = readList(EDITED_KEY).filter((r) => valid([r], 'edited').length === 0 && !replaced.has((r as Recipe | null)?.id ?? ''))
  return write(EDITED_KEY, [...recipes, ...unread])
}
