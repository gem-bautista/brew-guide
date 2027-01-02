# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Brew Guide: manual-brewing recipes with a live step-by-step timer. Client-only installable PWA (React, TypeScript, Vite, Tailwind CSS 4, Zod). No backend, no accounts; all data is in the browser: localStorage, and IndexedDB for added photos.

## Before calling work done

Run `npm run check` and make it pass. It runs lint and format, the lint rules' own tests, types, unit tests, the build and the browser tests, in about half a minute. CI runs the same command on every push and pull request, and a deploy needs it.

If a check fails, fix the code, not the check. Never weaken a test, loosen a type or switch off a rule to get through: if a rule is wrong, say so and ask. For a bug, first add a test that fails on it, then fix it. If it is a kind of mistake a linter can see, add a rule to `lint/house.js` with a bad and a good example in `lint/rules.test.mjs`.

## Commands

```bash
npm run check                                   # everything; run before calling work done
npm run format                                  # fix what lint can fix by itself
npm run dev                                     # dev server
npm test                                        # all tests once
npm run test:watch
npx vitest run src/domain/library.test.ts       # one file
npx vitest run src/domain/library.test.ts -t "sorts by name"   # one test
npm run test:browser -- "storage"               # browser tests whose name contains "storage" (needs dist/)
npm run build                                   # tsc -b, then vite build into dist/
npx tsc -b                                      # type-check only
npm run preview                                 # serve dist/ at /brew-guide/
```

Unit tests run in Node with no DOM, and only `src/**/*.test.ts` is picked up (not `.tsx`), so logic worth testing belongs outside components. Focus, storage and whole flows are tested in `scripts/browser-test.mjs`, which drives an installed Chrome or Edge (`CHROME_PATH` overrides which). With `SHOTS=folder` it saves screenshots.

`main` only accepts commits whose `check` job has passed on GitHub, admins included: push a branch, wait for it to pass, then merge. Reaching `main` deploys to GitHub Pages.

## Read first

- `GLOSSARY.md`: the exact terms for code, UI text and docs, with synonyms to avoid (Session, not "brew" or "timer"; Scale target, not "cumulative weight").
- `docs/adr/`: decisions that constrain the data model. Check before changing recipes, storage, photos or backups.
- `PRODUCT.md`: audience and principles. Designed iPad-first for one user at a counter; phone and laptop must still work.

## Architecture

Dependencies point inward: `domain/` (logic), `storage/` (localStorage and IndexedDB), `ui/` (shared components), `features/` (the screens). `App.tsx` owns the recipe lists, favourites and theme, and passes callbacks down. What it keeps goes through `useSaved`, which saves as part of the change and reports a full storage. Routing is a small hash router in `router.ts`.

**Recipe data.** `RecipeSchema` (`domain/schema.ts`) is the source of truth for types and validation; built-ins, localStorage and imported backups all pass through it. Reads skip invalid entries rather than throwing, so tightening the schema can hide recipes users already saved.

- Steps store a start time and per-pour water. Scale targets come from `cumulativeWater`; never store them (ADR 0002).
- Instructions carry technique only, never grams or times the fields already hold (ADR 0004).
- `origin` is `built-in`, `personal` or `edited`. An Edited recipe is a whole copy under the built-in's id, kept in its own list; `libraryRecipes()` shows it in the original's place, and Reset deletes the copy (ADR 0005).
- The Editor works on a `RecipeDraft` of raw strings (`domain/draft.ts`). `draftToRecipe` validates it. Fields the form doesn't show must be carried in `keep`, or saving drops them.
- A new recipe field usually touches `schema.ts`, `draft.ts` in both directions, and the Editor.

**Added photos.** In memory and in backups a recipe carries its photo as a data URL. On disk `storage/photos.ts` swaps it for a `stored:` id and keeps the photo in IndexedDB (ADR 0007). Save recipe lists with `savePersonalWithPhotos` and `saveEditedWithPhotos`; the plain pair in `storage/library.ts` would put the photos back into localStorage.

**Session.** `domain/session.ts` derives the brew position from wall-clock timestamps, so reloads and sleep cannot drift it; do not count ticks. The Count-in is a start time in the future. `useBrewSession` adds sound, vibration, wake lock and resume storage around that pure logic, and works from a snapshot of the scaled recipe.

**Brewing scene.** Two renderers, both decorative:

- V60, hot and iced: `PosterScene` runs `posterPainter.ts` and `posterIce.ts` on a canvas, driven by the simulation in `domain/v60Flow.ts`. Each frame is a function of the brew clock, so keep it free of accumulated state.
- Every other Brewer, and the fallback if the poster pictures fail to load: the SVG `BrewScene`, driven by `domain/scene.ts`.

`public/poster/` and `ui/posterArt.json` are generated by scripts in `art/`, which is currently untracked. The light and dark pictures are separate sets.

**Updates.** `appUpdate.ts` holds a new app version back while a brew is on screen, through `setBrewing`.

## Gotchas

- The built app is served from `/brew-guide/`, dev from `/`. Build asset URLs in code from `import.meta.env.BASE_URL`. Recipe photo paths stay relative (`photos/recipes/<id>.webp`).
- New kinds of static asset must match `globPatterns` in `vite.config.ts`, or they are missing offline.
- In `index.css` the dark tokens are written twice on purpose (device setting and saved choice); change both. The inline script in `index.html` mirrors `applyTheme()`.
- Responsive layout uses the custom variants `tab`, `wide` and `land` from `index.css`, which also check height or orientation.

## Built-in recipes

Adding or changing one in `data/builtInRecipes.ts` also means:

- a 4:5 see-through cut-out in `public/photos/recipes/<id>.webp`, and its colour in `BUILT_IN_BACKGROUNDS` (`domain/photo.ts`), which no other built-in uses. All ten colours are taken, so an eleventh recipe needs a new one in `BACKGROUNDS`
- sources in `docs/research/builtin-recipes.md`, and the table in `README.md`

The checks ask for the rest: the photo file, its credit, the water total and the ZP6 estimate label. Never invent numbers, and set `verification` honestly.

## Style

Comments say why, in plain words. Lines are not wrapped to a fixed width.
