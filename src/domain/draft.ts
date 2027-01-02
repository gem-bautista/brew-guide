import type { ZodType } from 'zod'
import { POUR_KINDS, RecipeSchema, StepSchema, type Brewer, type Recipe, type Step } from './schema'
import { formatClock, parseClock, uid } from './clock'
import type { Background } from './photo'

type Kind = Step['kind']
type Scale = Recipe['grind']['scale']

export interface StepDraft {
  key: string
  kind: Kind
  /** m:ss or seconds, as typed. */
  start: string
  water: string
  instruction: string
}

/** The editor's form state: everything the user types stays a string until it is validated. */
export interface RecipeDraft {
  id: string
  name: string
  brewer: Brewer
  dose: string
  /** Grams of ice in the Server, or '' for a hot recipe. */
  ice: string
  temp: string
  grindScale: Scale
  zp6: string
  zp6Estimated: boolean
  authorText: string
  microns: string
  scalable: boolean
  timingNote: string
  notes: string
  steps: StepDraft[]
  total: string
  /** The recipe's photo as stored on the recipe, or '' for none. */
  photo: string
  /** The colour behind a cut-out photo; undefined when the photo has none to change. */
  background: Background | undefined
  /** Fields the editor does not show but must carry over unchanged. */
  keep: Pick<Recipe, 'family' | 'copiedFromId' | 'source' | 'verification' | 'createdAt' | 'photoAlt'> & Partial<Pick<Recipe, 'author' | 'origin'>>
}

export const carriesWater = (kind: Kind) => (POUR_KINDS as readonly string[]).includes(kind)

export const newStepDraft = (kind: Kind = 'pour'): StepDraft => ({
  key: uid(), kind, start: '', water: carriesWater(kind) ? '50' : '', instruction: '',
})

/** The pre-filled shape a new recipe starts from: a standard 15 g V60. */
export function templateDraft(): RecipeDraft {
  const step = (kind: Kind, start: string, water: string, instruction: string): StepDraft => ({ key: uid(), kind, start, water, instruction })
  return {
    id: uid(), name: '', brewer: 'V60', dose: '15', ice: '', temp: '94', grindScale: 'medium-fine', zp6: '', zp6Estimated: false,
    authorText: '', microns: '', scalable: true, timingNote: '', notes: '',
    steps: [
      step('bloom', '0:00', '45', 'Wet all the grounds.'),
      step('swirl', '0:10', '', 'Swirl gently so no dry pockets remain.'),
      step('pour', '0:40', '105', 'Pour in slow circles.'),
      step('pour', '1:20', '90', 'Pour the rest in slow circles.'),
    ],
    total: '3:00',
    photo: '',
    background: undefined,
    keep: {},
  }
}

export function recipeToDraft(r: Recipe): RecipeDraft {
  return {
    id: r.id, name: r.name, brewer: r.brewer, dose: String(r.doseG), ice: r.iceG?.toString() ?? '', temp: String(r.tempC),
    grindScale: r.grind.scale, zp6: r.grind.zp6Clicks?.toString() ?? '', zp6Estimated: r.grind.zp6Estimated,
    authorText: r.grind.authorText ?? '', microns: r.grind.microns?.toString() ?? '',
    scalable: r.scalable, timingNote: r.timingNote ?? '', notes: r.notes ?? '',
    steps: r.steps.map((s) => ({
      key: uid(), kind: s.kind, start: formatClock(s.startSec), water: s.waterG?.toString() ?? '', instruction: s.instruction,
    })),
    total: formatClock(r.totalSec),
    photo: r.photo ?? '',
    background: r.background,
    keep: {
      family: r.family, copiedFromId: r.copiedFromId, source: r.source, verification: r.verification, createdAt: r.createdAt, photoAlt: r.photoAlt,
      // Changing a built-in keeps its Author, but its numbers are no longer the verified ones.
      ...(r.origin !== 'personal' && { author: r.author, origin: 'edited', verification: 'user-supplied' }),
    },
  }
}

/** A personal copy of any recipe, ready to edit. It is only saved when the user saves it. */
export function duplicateDraft(r: Recipe): RecipeDraft {
  const d = recipeToDraft(r)
  return {
    ...d,
    id: uid(),
    name: `${r.name} (copy)`,
    keep: {
      copiedFromId: r.id,
      source: { label: `Copied from ${r.origin === 'edited' ? 'your edit of ' : ''}${r.name} by ${r.author}`, url: r.source?.url },
      verification: 'user-supplied',
      photoAlt: d.keep.photoAlt,
    },
  }
}

/** The box a message is about: a draft field's name, or `<step key>:start` or `:water` for one inside a step. */
export type DraftField = keyof RecipeDraft | `${string}:start` | `${string}:water`
export interface DraftError { field: DraftField; text: string }
export type DraftResult = { ok: true; recipe: Recipe } | { ok: false; errors: DraftError[] }

/** NaN for anything that is not a finite number, so every range check below turns it down. */
const toNum = (s: string) => (s.trim() === '' ? undefined : Number.isFinite(Number(s)) ? Number(s) : NaN)

/** The schema decides what is allowed, so the editor can never accept a number that saving then refuses. */
const allows = (rule: ZodType, value: unknown) => rule.safeParse(value).success
const { doseG, iceG, tempC, grind, totalSec } = RecipeSchema.shape

export function draftToRecipe(d: RecipeDraft, nowMs: number): DraftResult {
  const errors: DraftError[] = []
  const fail = (field: DraftField, text: string) => errors.push({ field, text })
  if (!d.name.trim()) fail('name', 'Give the recipe a name.')
  const dose = toNum(d.dose)
  if (!allows(doseG, dose)) fail('dose', 'Coffee dose must be a number above 0.')
  const ice = toNum(d.ice)
  if (!allows(iceG, ice)) fail('ice', 'Ice must be a whole number of grams above 0, or empty.')
  const temp = toNum(d.temp)
  if (!allows(tempC, temp)) fail('temp', `Water temperature must be between ${tempC.minValue} and ${tempC.maxValue} °C.`)
  const zp6 = toNum(d.zp6)
  if (!allows(grind.shape.zp6Clicks, zp6)) fail('zp6', 'ZP6 clicks must be between 0 and 10, such as 4.7.')
  const microns = toNum(d.microns)
  if (!allows(grind.shape.microns, microns)) fail('microns', 'Microns must be a number above 0.')
  const total = parseClock(d.total)
  if (!allows(totalSec, total)) fail('total', 'Total brew time must look like 3:30.')
  if (d.steps.length === 0) fail('steps', 'Add at least one step.')

  const steps = d.steps.map((s, i) => {
    const label = `Step ${i + 1}`
    const startSec = parseClock(s.start)
    if (!allows(StepSchema.shape.startSec, startSec)) fail(`${s.key}:start`, `${label}: start time must look like 0:45.`)
    let waterG: number | undefined
    if (carriesWater(s.kind)) {
      waterG = toNum(s.water)
      if (waterG === undefined || !allows(StepSchema.shape.waterG, waterG)) fail(`${s.key}:water`, `${label}: water must be a whole number of grams above 0.`)
    }
    return { id: s.key, kind: s.kind, startSec: startSec ?? 0, waterG, instruction: s.instruction.trim() }
  })
  if (errors.length) return { ok: false, errors }

  // Steps are saved in time order, so the user can add them in any order.
  steps.sort((a, b) => a.startSec - b.startSec)
  const parsed = RecipeSchema.safeParse({
    id: d.id,
    name: d.name.trim(),
    author: 'You',
    origin: 'personal',
    ...d.keep,
    createdAt: d.keep.createdAt ?? nowMs,
    brewer: d.brewer,
    photo: d.photo || undefined,
    background: d.background,
    doseG: dose,
    iceG: ice,
    tempC: temp,
    grind: {
      scale: d.grindScale,
      zp6Clicks: zp6,
      zp6Estimated: zp6 !== undefined && d.zp6Estimated,
      authorText: d.authorText.trim() || undefined,
      microns,
    },
    scalable: d.scalable,
    timingNote: d.timingNote.trim() || undefined,
    notes: d.notes.trim() || undefined,
    steps,
    totalSec: total,
  })
  if (parsed.success) return { ok: true, recipe: parsed.data }
  return {
    ok: false,
    errors: parsed.error.issues.map((i) =>
      i.path[0] === 'steps' && typeof i.path[1] === 'number'
        ? { field: `${steps[i.path[1]]!.id}:start`, text: `Step ${i.path[1] + 1} (in time order): ${i.message}.` }
        : { field: i.path[0] === 'totalSec' ? 'total' : 'name', text: `${i.message}.` },
    ),
  }
}
