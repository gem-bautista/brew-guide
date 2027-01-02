import { useCallback, useMemo, useState } from 'react'
import { BUILT_IN_RECIPES } from './data/builtInRecipes'
import { duplicateDraft, recipeToDraft, templateDraft } from './domain/draft'
import { libraryRecipes } from './domain/library'
import type { Recipe } from './domain/schema'
import { exportJson, mergeBackup, parseImport } from './domain/transfer'
import { Editor } from './features/editor/Editor'
import { Library } from './features/library/Library'
import { SessionScreen } from './features/session/SessionScreen'
import { loadFavorites, saveFavorites } from './storage/library'
import { saveEditedWithPhotos, savePersonalWithPhotos, withPhotos } from './storage/photos'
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

/** A value kept in storage. Changing it saves it, and nothing else does; `failed` is true while its latest change could not be saved. */
function useSaved<T>(load: () => T, save: (value: T) => boolean | Promise<boolean>) {
  const [value, setValue] = useState(load)
  const [failed, setFailed] = useState(false)
  /** False if the change could not be saved: it then lasts only until the page closes. */
  const change = useCallback(async (next: T): Promise<boolean> => {
    setValue(next)
    const saved = await save(next)
    setFailed(!saved)
    return saved
  }, [save])
  return [value, change, failed] as const
}

const withSaved = (list: Recipe[], recipe: Recipe) =>
  list.some((r) => r.id === recipe.id) ? list.map((r) => (r.id === recipe.id ? recipe : r)) : [...list, recipe]

export function App({ saved }: { saved: { personal: Recipe[]; edited: Recipe[] } }) {
  const { route, previous, openedFrom } = useRoute()
  const [favorites, setFavorites, favoritesFailed] = useSaved(loadFavorites, saveFavorites)
  const [personal, setPersonal, personalFailed] = useSaved(() => saved.personal, savePersonalWithPhotos)
  const [edited, setEdited, editedFailed] = useSaved(() => saved.edited, saveEditedWithPhotos)
  const storageError = favoritesFailed || personalFailed || editedFailed
  const [theme, setTheme] = useState(loadTheme)
  const recipes = useMemo(() => libraryRecipes(BUILT_IN_RECIPES, edited, personal), [edited, personal])

  // Read on each visit to the Library, so the banner reflects a brew that was
  // started, finished or discarded on another screen.
  const stored = route.name === 'library' ? loadActiveSession() : null
  // A brew whose recipe was deleted has no page to go back to.
  const resumable = stored && recipes.some((r) => r.id === stored.recipe.id) ? stored : null

  // Coming back from the editor, the Library shows the card it was about: the recipe just saved there, or the one it opened with.
  const [lastSave, setLastSave] = useState<{ editor: Route; id: string }>()
  const editor = previous && previous.name !== 'library' && previous.name !== 'recipe' ? previous : undefined
  const openedWith = editor && editor.name !== 'new' ? editor.id : undefined
  const returnTo = editor && lastSave?.editor === editor ? lastSave.id : openedWith

  const changeTheme = useCallback((choice: ThemeChoice) => {
    applyTheme(choice)
    setTheme(choice)
  }, [])

  const toggleFavorite = useCallback((id: string) => {
    const next = new Set(favorites)
    if (!next.delete(id)) next.add(id)
    setFavorites(next)
  }, [favorites, setFavorites])

  const saveRecipe = useCallback(async (recipe: Recipe) => {
    // Waits, so a save that failed is already reported on the page this leads to.
    if (recipe.origin === 'edited') await setEdited(withSaved(edited, recipe))
    else await setPersonal(withSaved(personal, recipe))
    setLastSave({ editor: route, id: recipe.id })
    navigate(openedFrom.name === 'library' ? { name: 'library' } : { name: 'recipe', id: recipe.id })
  }, [edited, personal, route, openedFrom, setEdited, setPersonal])

  const resetEdited = useCallback((recipe: Recipe) => {
    if (!window.confirm(`Reset "${recipe.name}"? Your changes are removed and the original comes back. This cannot be undone.`)) return
    setEdited(edited.filter((r) => r.id !== recipe.id))
  }, [edited, setEdited])

  const deletePersonal = useCallback((recipe: Recipe) => {
    if (!window.confirm(`Delete "${recipe.name}"? This cannot be undone.`)) return
    setPersonal(personal.filter((r) => r.id !== recipe.id))
    if (favorites.has(recipe.id)) {
      const next = new Set(favorites)
      next.delete(recipe.id)
      setFavorites(next)
    }
    if (route.name !== 'library') navigate({ name: 'library' })
  }, [favorites, personal, route.name, setFavorites, setPersonal])

  const exportBackup = useCallback(async () => {
    // Photos that could not be read when the app opened get a second chance here.
    downloadText('brew-guide-backup.json', exportJson({ personal: await withPhotos(personal), edited: await withPhotos(edited) }, favorites))
  }, [personal, edited, favorites])

  const importBackup = useCallback(async (text: string): Promise<string> => {
    const result = parseImport(text)
    if (!result.ok) return result.error
    const merged = mergeBackup({ personal, edited }, result, BUILT_IN_IDS)
    const saved = await Promise.all([setPersonal(merged.personal), setEdited(merged.edited), setFavorites(new Set([...favorites, ...result.favorites]))])
    const n = result.recipes.length + result.edited.length
    const apart = merged.addedApart ? ` ${merged.addedApart} differed from your own edit, so both are kept: look for "(imported)".` : ''
    const skipped = result.skipped ? ` ${result.skipped} could not be read and were skipped.` : ''
    const count = `${n} ${n === 1 ? 'recipe' : 'recipes'}`
    return saved.every(Boolean)
      ? `Imported ${count}.${apart}${skipped}`
      : `Read ${count}, but this browser’s storage is full, so they could not all be saved. What is missing lasts only until you close this page.${apart}${skipped}`
  }, [personal, edited, favorites, setPersonal, setEdited, setFavorites])

  const library = hrefFor({ name: 'library' })
  const back = hrefFor(openedFrom)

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
        storageError={storageError}
        favorite={{ on: favorites.has(recipe.id), onToggle: () => toggleFavorite(recipe.id) }}
        extra={
          <>
            <a className={actionClass} href={hrefFor({ name: 'edit', id: recipe.id })}>Edit</a>
            <a className={`${actionClass} whitespace-nowrap px-3`} href={hrefFor({ name: 'duplicate', id: recipe.id })}>Duplicate and edit</a>
            {recipe.origin === 'personal' && <button className={actionClass} onClick={() => deletePersonal(recipe)}>Delete</button>}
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
      returnTo={returnTo}
      onExport={exportBackup}
      onImport={importBackup}
      theme={theme}
      onThemeChange={changeTheme}
      resumable={resumable}
      storageError={storageError}
    />
  )
}
