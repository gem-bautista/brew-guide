import { z } from 'zod'
import { RecipeSchema, type Recipe } from './schema'

const FileSchema = z.object({
  app: z.literal('brew-guide'),
  version: z.literal(1),
  recipes: z.array(z.unknown()),
  /** Edited recipes; absent from backups made before they existed. */
  edited: z.array(z.unknown()).default([]),
  favorites: z.array(z.string()).default([]),
})

/** The recipes that live on this device: the user's own, and their edits of built-ins. */
export interface Shelf {
  personal: readonly Recipe[]
  edited: readonly Recipe[]
}

export function exportJson({ personal, edited }: Shelf, favorites: ReadonlySet<string>): string {
  return JSON.stringify({ app: 'brew-guide', version: 1, recipes: personal, edited, favorites: [...favorites] }, null, 2)
}

export type ImportResult =
  | { ok: true; recipes: Recipe[]; edited: Recipe[]; favorites: string[]; skipped: number }
  | { ok: false; error: string }

/** Reads a backup file. Recipes that fail validation are skipped. Everything under `recipes` becomes a personal one. */
export function parseImport(text: string): ImportResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' }
  }
  const file = FileSchema.safeParse(json)
  if (!file.success) return { ok: false, error: 'That file is not a Brew Guide backup.' }
  let skipped = 0
  const readAll = (list: unknown[], origin: Recipe['origin']) => list.flatMap((raw) => {
    const r = RecipeSchema.safeParse(raw)
    if (r.success) return [{ ...r.data, origin }]
    skipped++
    return []
  })
  const recipes = readAll(file.data.recipes, 'personal')
  const edited = readAll(file.data.edited, 'edited')
  return { ok: true, recipes, edited, favorites: file.data.favorites, skipped }
}

/** Adds imported recipes to the existing ones. Same id replaces; an id that belongs to a built-in gets a fresh one. */
export function mergeImported(
  existing: readonly Recipe[],
  imported: readonly Recipe[],
  reservedIds: ReadonlySet<string>,
  newId: (r: Recipe) => string,
): Recipe[] {
  const out = [...existing]
  for (const r of imported) {
    const recipe = reservedIds.has(r.id) ? { ...r, id: newId(r) } : r
    const at = out.findIndex((e) => e.id === recipe.id)
    if (at >= 0) out[at] = recipe
    else out.push(recipe)
  }
  return out
}

/** The same recipe always gets the same id, so importing one backup twice adds nothing. */
function importedId(r: Recipe): string {
  let hash = 0x811c9dc5 // FNV-1a
  for (const c of JSON.stringify(r)) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193)
  return `${r.id}-imported-${(hash >>> 0).toString(36)}`
}

/** An imported edit that cannot take its original's place here, kept as a Personal recipe. */
const importedCopy = (r: Recipe): Recipe => ({
  ...r,
  id: importedId(r),
  name: `${r.name} (imported)`,
  author: 'You',
  origin: 'personal',
  copiedFromId: r.id,
  source: { label: `Imported edit of ${r.name} by ${r.author}`, url: r.source?.url },
})

/** Adds a backup to the device. An edit already here stays in place; a different imported one is added beside it (ADR 0005). */
export function mergeBackup(
  here: Shelf,
  file: { recipes: readonly Recipe[]; edited: readonly Recipe[] },
  builtInIds: ReadonlySet<string>,
): { personal: Recipe[]; edited: Recipe[]; addedApart: number } {
  const personal = mergeImported(here.personal, file.recipes, builtInIds, importedId)
  const edited = [...here.edited]
  let addedApart = 0
  for (const r of file.edited) {
    const mine = edited.find((e) => e.id === r.id)
    if (!mine && builtInIds.has(r.id)) edited.push(r)
    else if (!mine || JSON.stringify(mine) !== JSON.stringify(r)) {
      const copy = importedCopy(r)
      if (personal.some((p) => p.id === copy.id)) continue
      personal.push(copy)
      addedApart++
    }
  }
  return { personal, edited, addedApart }
}
