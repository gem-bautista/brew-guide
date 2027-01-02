import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Recipe } from '../../domain/schema'
import { DEFAULT_QUERY, isFiltered, queryRecipes, type LibraryQuery, type SourceFilter } from '../../domain/library'
import { hrefFor } from '../../router'
import { formatClock } from '../../domain/clock'
import type { ThemeChoice } from '../../storage/theme'
import type { StoredSession } from '../../storage/activeSession'
import { RecipePhoto } from '../../ui/RecipePhoto'
import { Icon, ICON, Rule, Sparkle } from '../../ui/Ornaments'
import { Sheet } from '../../ui/Sheet'
import { FilterSheet, activeFilterCount } from './FilterSheet'
import { SettingsSheet } from './SettingsSheet'

const SOURCES: { value: SourceFilter; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'favorites', label: 'Favorites' }, { value: 'mine', label: 'Mine' },
]

export function Star({ on, className = '' }: { on: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden className={className} fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />
    </svg>
  )
}

/** The wordmark: thin Montserrat with an orange full stop. */
export function Wordmark({ className = 'text-[21px]' }: { className?: string }) {
  return (
    <span className={`font-figure tracking-[-0.03em] ${className}`}>
      Brew Guide<span aria-hidden className="ml-[3px] inline-block h-1.5 w-1.5 rounded-full bg-accent" />
    </span>
  )
}

/** A card's picture and words. The editor shows the same thing, filled from what is being typed. */
export function CardBody({ recipe, dose, total, iced }: {
  recipe: Pick<Recipe, 'name' | 'author' | 'origin' | 'brewer' | 'photo' | 'photoAlt'>
  dose: string
  total: string
  iced: boolean
}) {
  return (
    <>
      {/* Author photos are 4:5 portraits, so the card keeps that shape at every width. */}
      <span className="relative block">
        {/* The orange corner bracket that frames each photo in the reference. */}
        <span aria-hidden className="absolute -bottom-1 -right-1.5 h-16 w-8 rounded-br-2xl border-b-[1.5px] border-r-[1.5px] border-accent" />
        <RecipePhoto recipe={recipe} className="relative aspect-[4/5] w-full rounded-2xl" />
      </span>
      <span className="mt-2.5 block font-heading text-[17px] leading-tight [overflow-wrap:anywhere] [text-wrap:balance] tab:mt-3 tab:text-xl">{recipe.name}</span>
      <span className="mt-0.5 block text-[13px] text-ink-soft tab:text-[15px]">{recipe.author}</span>
      <span className="font-figure mt-1.5 flex items-center gap-2 text-[13px] tab:text-[15px]">
        {dose} g<Rule className="h-3.5" />{total}
        {iced && <><Rule className="h-3.5" />over ice</>}
      </span>
      {recipe.origin === 'edited' && <span className="mt-1 block text-[13px] font-semibold tab:text-[15px]">Edited by you</span>}
    </>
  )
}

const manageId = (id: string) => `manage-${id}`

function RecipeCard({ recipe, starred, onToggleFavorite, onManage }: {
  recipe: Recipe
  starred: boolean
  onToggleFavorite: () => void
  onManage: () => void
}) {
  return (
    <li className="relative">
      <a href={hrefFor({ name: 'recipe', id: recipe.id })} className="relative block">
        <CardBody recipe={recipe} dose={String(recipe.doseG)} total={formatClock(recipe.totalSec)} iced={recipe.iceG !== undefined} />
      </a>
      <button
        aria-pressed={starred}
        aria-label={starred ? `Remove ${recipe.name} from favorites` : `Add ${recipe.name} to favorites`}
        onClick={onToggleFavorite}
        className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-accent"
      >
        <Star on={starred} />
      </button>
      {/* As tall as the photo, so the dots sit at its foot however long the words below are. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[4/5]">
        <button
          id={manageId(recipe.id)}
          aria-haspopup="dialog"
          aria-label={`Manage ${recipe.name}`}
          onClick={onManage}
          className="pointer-events-auto absolute bottom-2 right-2 grid h-11 w-11 place-items-center rounded-full bg-white/90 text-[#111]"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>
      </div>
    </li>
  )
}

const actionClass = 'flex h-[60px] w-full items-center gap-4 border-t border-line text-left text-lg font-semibold'

/** What can be done with one Recipe: Reset only suits an Edited recipe, Delete only a Personal one. */
function ManageSheet({ recipe, onClose, onReset, onDelete }: {
  recipe: Recipe | undefined
  onClose: () => void
  onReset: (recipe: Recipe) => void
  onDelete: (recipe: Recipe) => void
}) {
  return (
    <Sheet open={!!recipe} title={recipe?.name ?? ''} onClose={onClose}>
      {recipe && (
        <>
          <div className="flex items-center gap-4 pb-4">
            <RecipePhoto recipe={recipe} markSize={28} className="aspect-[4/5] w-20 shrink-0 rounded-xl" />
            <p className="text-ink-soft">
              {recipe.author}
              {recipe.origin === 'edited' && <span className="block font-semibold text-ink">Edited by you</span>}
            </p>
          </div>
          <div className="pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <a className={actionClass} href={hrefFor({ name: 'edit', id: recipe.id })}><Icon d={ICON.edit} />Edit</a>
            <a className={actionClass} href={hrefFor({ name: 'duplicate', id: recipe.id })}><Icon d={ICON.duplicate} />Duplicate</a>
            {recipe.origin === 'edited' && <button className={actionClass} onClick={() => onReset(recipe)}><Icon d={ICON.reset} />Reset</button>}
            {recipe.origin === 'personal' && <button className={actionClass} onClick={() => onDelete(recipe)}><Icon d={ICON.delete} />Delete</button>}
          </div>
        </>
      )}
    </Sheet>
  )
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
      <path d="M12 4v16M4 12h16" />
    </svg>
  )
}

function Empty({ query }: { query: LibraryQuery }) {
  const onlySource = !isFiltered({ ...query, source: 'all' })
  const message =
    query.source === 'favorites' && onlySource
      ? 'No favorites yet. Tap the star on a recipe to keep it here.'
      : query.source === 'mine' && onlySource
        ? 'You have no recipes of your own yet. Edit any recipe, or use New recipe to write one down.'
        : 'No recipes match. Try fewer filters or a different search.'
  return (
    <div className="animate-fade-in grid place-items-center px-6 py-16 text-center">
      <Sparkle size={28} className="text-accent" />
      <p className="mt-4 max-w-[28ch] text-lg text-ink-soft">{message}</p>
    </div>
  )
}

export function Library({ recipes, favorites, onToggleFavorite, onReset, onDelete, returnTo, onExport, onImport, theme, onThemeChange, resumable, storageError }: {
  recipes: readonly Recipe[]
  favorites: ReadonlySet<string>
  onToggleFavorite: (id: string) => void
  /** Both ask first, and may come back with nothing changed. */
  onReset: (recipe: Recipe) => void
  onDelete: (recipe: Recipe) => void
  /** The recipe whose card to show on arrival, when coming back from the editor. */
  returnTo: string | undefined
  onExport: () => void
  /** Receives the chosen file's text and returns a message to show the user. */
  onImport: (text: string) => string
  theme: ThemeChoice
  onThemeChange: (choice: ThemeChoice) => void
  /** A brew left running, so the Library can offer to go back to it. */
  resumable: StoredSession | null
  /** The browser refused to save the personal recipes, most likely because photos filled its storage. */
  storageError: boolean
}) {
  const [query, setQuery] = useState<LibraryQuery>(DEFAULT_QUERY)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const set = (patch: Partial<LibraryQuery>) => setQuery((q) => ({ ...q, ...patch }))
  const shown = useMemo(() => queryRecipes(recipes, query, favorites), [recipes, query, favorites])
  const filterCount = activeFilterCount(query)
  const [managing, setManaging] = useState<string>()
  const closeManage = useCallback(() => setManaging(undefined), [])
  const count = useRef<HTMLParagraphElement>(null)

  // Only on arrival, so a later filter change cannot pull the page back to this card.
  useEffect(() => {
    const dots = returnTo && document.getElementById(manageId(returnTo))
    if (!dots) return
    dots.focus({ preventScroll: true })
    dots.scrollIntoView({ block: 'center' })
  }, [])

  const thenClose = (act: (recipe: Recipe) => void) => (recipe: Recipe) => {
    act(recipe)
    // The sheet hands focus back to the card's dots. If the card is gone, the recipe count keeps it.
    count.current?.focus({ preventScroll: true })
    closeManage()
  }

  return (
    <div className="mx-auto max-w-2xl px-5 pb-32 pt-[18px] tab:max-w-5xl tab:px-10 tab:pb-16 tab:pt-6">
      <header className="flex h-11 items-center justify-between">
        <Wordmark />
        <div className="flex gap-2">
          {/* On an iPad the header has room for it, so it stops floating over the cards. */}
          <a href={hrefFor({ name: 'new' })} className="hidden h-11 items-center gap-2 rounded-sm bg-ink px-4 text-sm font-bold text-bg tab:flex">
            <PlusIcon />
            New recipe
          </a>
          <button
            onClick={() => setFiltersOpen(true)}
            className="flex h-11 items-center gap-2 rounded-sm border border-ink px-3.5 text-sm font-medium"
          >
            Filters
            {filterCount > 0 && (
              <span className="font-figure grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-xs font-medium text-ink">{filterCount}</span>
            )}
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            className="grid h-11 w-11 place-items-center rounded bg-ink text-bg"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="8" cy="17" r="2" />
            </svg>
          </button>
        </div>
      </header>

      <div role="group" aria-label="Show" className="mt-1 flex items-center gap-3">
        {SOURCES.map((s, i) => (
          <Fragment key={s.value}>
            {i > 0 && <span aria-hidden className="text-ink-soft/60">/</span>}
            <button
              aria-pressed={query.source === s.value}
              onClick={() => set({ source: s.value })}
              className={`h-11 ${query.source === s.value ? 'font-bold text-ink' : 'font-medium text-ink-soft'}`}
            >
              {s.label}
            </button>
          </Fragment>
        ))}
      </div>

      {storageError && (
        <p role="alert" className="mt-3 rounded-2xl bg-accent-tint px-4 py-3 text-[15px]">
          Your latest change could not be saved because this browser&rsquo;s storage is full. Remove a photo from one of your recipes, or save a backup from Settings.
        </p>
      )}

      <section className="relative mt-1.5 text-center">
        <Sparkle size={24} className="absolute left-0.5 top-0 text-ink" />
        <h1 className="font-display pt-[30px] text-[clamp(64px,21vw,96px)] leading-none">
          Recipes<sup className="font-figure ml-1 align-[2.6em] text-lg font-normal tracking-normal text-accent-text">{recipes.length}</sup>
        </h1>
      </section>

      {resumable && (
        <a
          href={hrefFor({ name: 'recipe', id: resumable.recipe.id })}
          className="mt-4 flex items-center gap-3 rounded-2xl bg-surface p-2 pr-4"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-ink text-bg">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden><path d="M8 5.5v13l11-6.5z" /></svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-bold">Brew in progress</span>
            <span className="block truncate font-heading text-[17px]">{resumable.recipe.name}</span>
          </span>
          <span aria-hidden className="text-accent">→</span>
        </a>
      )}

      <label className="mt-3.5 flex h-[52px] items-center gap-2.5 rounded-[14px] bg-surface px-2">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-bg">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
        </span>
        <input
          type="search"
          aria-label="Search recipes"
          placeholder="Search by recipe, author or note"
          value={query.search}
          onChange={(e) => set({ search: e.target.value })}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-soft"
        />
      </label>

      <p ref={count} tabIndex={-1} className="mt-4 text-sm text-ink-soft" aria-live="polite">
        {shown.length} {shown.length === 1 ? 'recipe' : 'recipes'}
        {isFiltered(query) && (
          <button className="ml-3 h-11 font-medium text-ink underline underline-offset-4" onClick={() => setQuery((q) => ({ ...DEFAULT_QUERY, sort: q.sort }))}>
            Clear filters
          </button>
        )}
      </p>

      {/* Reserving the height keeps a shorter filtered list from shifting the page. */}
      <div className="mt-2 min-h-[60vh]">
        {shown.length === 0 ? (
          <Empty query={query} />
        ) : (
          <ul key={`${query.source}-${filterCount}`} className="animate-fade-in grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 tab:gap-x-6 tab:gap-y-9 land:grid-cols-4">
            {shown.map((r) => (
              <RecipeCard
                key={r.id}
                recipe={r}
                starred={favorites.has(r.id)}
                onToggleFavorite={() => onToggleFavorite(r.id)}
                onManage={() => setManaging(r.id)}
              />
            ))}
          </ul>
        )}
      </div>

      <a
        href={hrefFor({ name: 'new' })}
        className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-5 flex h-[54px] items-center gap-2.5 rounded-sm bg-ink px-6 text-base font-bold text-bg shadow-[0_12px_30px_rgb(0_0_0/0.22)] tab:hidden"
      >
        <PlusIcon />
        New recipe
      </a>

      <ManageSheet recipe={recipes.find((r) => r.id === managing)} onClose={closeManage} onReset={thenClose(onReset)} onDelete={thenClose(onDelete)} />
      <FilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        query={query}
        onChange={set}
        recipes={recipes}
        shownCount={shown.length}
      />
      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onThemeChange={onThemeChange}
        onExport={onExport}
        onImport={onImport}
      />
    </div>
  )
}
