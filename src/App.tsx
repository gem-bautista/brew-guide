import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BUILT_IN_RECIPES } from './data/builtInRecipes'
import { duplicateDraft, recipeToDraft, templateDraft } from './domain/draft'
import { libraryRecipes } from './domain/library'
import type { Recipe } from './domain/schema'
import { exportJson, mergeBackup, parseImport } from './domain/transfer'
import { Editor } from './features/editor/Editor'
import { Library } from './features/library/Library'
import { SessionScreen } from './features/session/SessionScreen'
import { loadEditedRecipes, loadFavorites, loadPersonalRecipes, saveEditedRecipes, saveFavorites, savePersonalRecipes } from './storage/library'
import { applyTheme, loadTheme, type ThemeChoice } from './storage/theme'
import { loadActiveSession } from './storage/activeSession'
import { hrefFor, navigate, useRoute, type Route } from './router'

const BUILT_IN_IDS: ReadonlySet<string> = new Set(BUILT_IN_RECIPES.map((r) => r.id))

function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  URL.revokeObjectURL(url)
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl p-6">
      <p className="font-heading text-3xl">That recipe is not in your library.</p>
      <a className="mt-4 inline-block font-medium underline underline-offset-4" href={hrefFor({ name: 'library' })}>Back to the Library</a>
    </div>
  )
}

const actionClass = 'grid h-12 flex-1 place-items-center rounded-sm border border-ink text-base font-bold tab:h-14 tab:text-lg'

/** A list of recipes kept in storage; `failed` is true while its latest change could not be saved. */
function useSavedRecipes(load: () => Recipe[], save: (recipes: readonly Recipe[]) => boolean) {
  const [recipes, setRecipes] = useState(load)
  const [failed, setFailed] = useState(false)
  // Skip the first run so loading never rewrites storage (an entry that fails validation stays on disk until the user changes something).
  const loaded = useRef(false)
  useEffect(() => {
    if (loaded.current) setFailed(!save(recipes))
    loaded.current = true
  }, [recipes, save])
  return [recipes, setRecipes, failed] as const
}

const withSaved = (list: Recipe[], recipe: Recipe) =>
  list.some((r) => r.id === recipe.id) ? list.map((r) => (r.id === recipe.id ? recipe : r)) : [...list, recipe]

export function App() {
  const route = useRoute()
  const [favorites, setFavorites] = useState(loadFavorites)
  const [personal, setPersonal, personalFailed] = useSavedRecipes(loadPersonalRecipes, savePersonalRecipes)
  const [edited, setEdited, editedFailed] = useSavedRecipes(loadEditedRecipes, saveEditedRecipes)
  const [theme, setTheme] = useState(loadTheme)
  const recipes = useMemo(() => libraryRecipes(BUILT_IN_RECIPES, edited, personal), [edited, personal])

  // Read on each visit to the Library, so the banner reflects a brew that was
  // started, finished or discarded on another screen.
  const resumable = route.name === 'library' ? loadActiveSession() : null

  // The editor goes back to the screen it was opened from; in the Library, to the card it was about.
  // The Library reads the card's id while rendering, before this effect clears it, so it is used once.
  const openedFrom = useRef<Route>({ name: 'library' })
  const editing = useRef<string>(undefined)
  useEffect(() => {
    if (route.name === 'library' || route.name === 'recipe') {
      openedFrom.current = route
      editing.current = undefined
    } else {
      editing.current = route.name === 'new' ? undefined : route.id
    }
  }, [route])

  const changeTheme = useCallback((choice: ThemeChoice) => {
    applyTheme(choice)
    setTheme(choice)
  }, [])

  const updateFavorites = useCallback((next: Set<string>) => {
    saveFavorites(next)
    setFavorites(next)
  }, [])

  const toggleFavorite = useCallback((id: string) => {
    const next = new Set(favorites)
    if (!next.delete(id)) next.add(id)
    updateFavorites(next)
  }, [favorites, updateFavorites])

  const saveRecipe = useCallback((recipe: Recipe) => {
    const setList = recipe.origin === 'edited' ? setEdited : setPersonal
    setList((prev) => withSaved(prev, recipe))
    editing.current = recipe.id
    navigate(openedFrom.current.name === 'library' ? { name: 'library' } : { name: 'recipe', id: recipe.id })
  }, [setEdited, setPersonal])

  const resetEdited = useCallback((recipe: Recipe) => {
    if (!window.confirm(`Reset "${recipe.name}"? Your changes are removed and the original comes back. This cannot be undone.`)) return
    setEdited((prev) => prev.filter((r) => r.id !== recipe.id))
  }, [setEdited])

  const deletePersonal = useCallback((recipe: Recipe) => {
    if (!window.confirm(`Delete "${recipe.name}"? This cannot be undone.`)) return
    setPersonal((prev) => prev.filter((r) => r.id !== recipe.id))
    if (favorites.has(recipe.id)) {
      const next = new Set(favorites)
      next.delete(recipe.id)
      updateFavorites(next)
    }
    if (route.name !== 'library') navigate({ name: 'library' })
  }, [favorites, route.name, setPersonal, updateFavorites])

  const exportBackup = useCallback(() => {
    downloadText('brew-guide-backup.json', exportJson({ personal, edited }, favorites))
  }, [personal, edited, favorites])

  const importBackup = useCallback((text: string): string => {
    const result = parseImport(text)
    if (!result.ok) return result.error
    const merged = mergeBackup({ personal, edited }, result, BUILT_IN_IDS)
    setPersonal(merged.personal)
    setEdited(merged.edited)
    updateFavorites(new Set([...favorites, ...result.favorites]))
    const n = result.recipes.length + result.edited.length
    const apart = merged.addedApart ? ` ${merged.addedApart} differed from your own edit, so both are kept: look for "(imported)".` : ''
    const skipped = result.skipped ? ` ${result.skipped} could not be read and were skipped.` : ''
    return `Imported ${n} ${n === 1 ? 'recipe' : 'recipes'}.${apart}${skipped}`
  }, [personal, edited, favorites, setPersonal, setEdited, updateFavorites])

  const library = hrefFor({ name: 'library' })
  const back = hrefFor(openedFrom.current)

  if (route.name === 'new') {
    return <Editor key="new" title="New recipe" tagline="Write down your own" initial={templateDraft()} cancelHref={back} onSave={saveRecipe} />
  }

  if (route.name === 'duplicate' || route.name === 'edit' || route.name === 'recipe') {
    const recipe = recipes.find((r) => r.id === route.id)
    if (!recipe) return <NotFound />
    if (route.name === 'duplicate') {
      return <Editor key={`dup-${recipe.id}`} title="Your copy" tagline={`Copied from ${recipe.name}`} initial={duplicateDraft(recipe)} cancelHref={back} onSave={saveRecipe} />
    }
    if (route.name === 'edit') {
      return <Editor key={`edit-${recipe.id}`} title="Edit recipe" tagline={recipe.origin === 'personal' ? 'Your own recipe' : `Based on ${recipe.author}`} initial={recipeToDraft(recipe)} cancelHref={back} onSave={saveRecipe} />
    }
    return (
      <SessionScreen
        // A Reset swaps the recipe under the same id, so the page starts over with the original's dose.
        key={`${recipe.origin}-${recipe.id}`}
        recipe={recipe}
        backHref={library}
        favorite={{ on: favorites.has(recipe.id), onToggle: () => toggleFavorite(recipe.id) }}
        extra={
          <>
            <a className={actionClass} href={hrefFor({ name: 'edit', id: recipe.id })}>Edit</a>
            {recipe.origin === 'personal'
              ? <button className={actionClass} onClick={() => deletePersonal(recipe)}>Delete</button>
              : <a className={`${actionClass} whitespace-nowrap px-3`} href={hrefFor({ name: 'duplicate', id: recipe.id })}>Duplicate and edit</a>}
            {recipe.origin === 'edited' && <button className={actionClass} onClick={() => resetEdited(recipe)}>Reset</button>}
          </>
        }
      />
    )
  }

  return (
    <Library
      recipes={recipes}
      favorites={favorites}
      onToggleFavorite={toggleFavorite}
      onReset={resetEdited}
      onDelete={deletePersonal}
      returnTo={editing.current}
      onExport={exportBackup}
      onImport={importBackup}
      theme={theme}
      onThemeChange={changeTheme}
      resumable={resumable}
      storageError={personalFailed || editedFailed}
    />
  )
}
