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

function readList(key: string): unknown[] {
  const raw = read(key)
  return Array.isArray(raw) ? raw : []
}

export function loadFavorites(): Set<string> {
  return new Set(readList(FAVORITES_KEY).filter((id) => typeof id === 'string'))
}

/** Returns false if the favorites could not be saved. */
export function saveFavorites(ids: ReadonlySet<string>): boolean {
  return write(FAVORITES_KEY, [...ids])
}

/** Recipes that fail validation are skipped so one bad entry cannot break the Library. */
function valid(raw: unknown[], origin: Recipe['origin']): Recipe[] {
  return raw.flatMap((r) => {
    const parsed = RecipeSchema.safeParse(r)
    return parsed.success && parsed.data.origin === origin ? [parsed.data] : []
  })
}

/**
 * Entries that could not be read, such as ones from a newer version, stay on disk until a recipe with the
 * same id replaces them. Returns false if the recipes could not be saved; they then last only until the page closes.
 */
function saveList(key: string, origin: Recipe['origin'], recipes: readonly Recipe[]): boolean {
  const replaced = new Set(recipes.map((r) => r.id))
  const unread = readList(key).filter((r) => valid([r], origin).length === 0 && !replaced.has((r as Recipe | null)?.id ?? ''))
  return write(key, [...recipes, ...unread])
}

export const loadPersonalRecipes = (): Recipe[] => valid(readList(PERSONAL_KEY), 'personal')

/** The user's versions of Built-in recipes. One that cannot be read is left out, so its original shows. */
export const loadEditedRecipes = (): Recipe[] => valid(readList(EDITED_KEY), 'edited')

export const savePersonalRecipes = (recipes: readonly Recipe[]): boolean => saveList(PERSONAL_KEY, 'personal', recipes)
export const saveEditedRecipes = (recipes: readonly Recipe[]): boolean => saveList(EDITED_KEY, 'edited', recipes)
