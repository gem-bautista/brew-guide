import { useState } from 'react'
import { flushSync } from 'react-dom'
import { BREWERS, GRIND_SCALE, STEP_KINDS, type Recipe } from '../../domain/schema'
import { formatClock, parseClock } from '../../domain/clock'
import { BACKGROUND_NAMES, BACKGROUNDS, type Background } from '../../domain/photo'
import { carriesWater, draftToRecipe, newStepDraft, type DraftField, type RecipeDraft, type StepDraft } from '../../domain/draft'
import { Icon, ICON } from '../../ui/Ornaments'
import { Select } from '../../ui/Select'
import { photoFromFile } from '../../ui/photoFromFile'
import { CardBody } from '../library/Library'

const KIND_LABEL: Record<(typeof STEP_KINDS)[number], string> = {
  pour: 'Pour', bloom: 'Bloom', stir: 'Stir', swirl: 'Swirl', wait: 'Wait', press: 'Press', drawdown: 'Drain',
}

const invalid = 'aria-invalid:ring-2 aria-invalid:ring-accent'
const input = `h-[50px] w-full rounded-xl bg-surface px-3.5 text-base text-ink placeholder:text-ink-soft/70 ${invalid}`
const figure = `${input} font-figure text-[17px]`
const area = 'w-full resize-none rounded-xl bg-surface px-3.5 py-3 text-base leading-snug text-ink'
const stepInput = `h-[46px] w-full rounded-[10px] bg-bg px-2.5 text-base text-ink ${invalid}`
const page = 'mx-auto max-w-xl px-5 wide:max-w-5xl wide:px-10'

type TextField = { [K in keyof RecipeDraft]: string extends RecipeDraft[K] ? K : never }[Exclude<keyof RecipeDraft, 'id' | 'photo'>]

function Field({ label, hint, optional, error, children }: { label: string; hint?: string; optional?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold">
        {label}{optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </span>
      {children}
      {error
        ? <span className="mt-1.5 block text-[13px] font-semibold leading-snug">{error}</span>
        : hint && <span className="mt-1.5 block text-[13px] leading-snug text-ink-soft">{hint}</span>}
    </label>
  )
}

/** A number box with its unit drawn inside, at the right edge. */
function Unit({ unit, children }: { unit: string; children: React.ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <span aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-soft">{unit}</span>
    </span>
  )
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" className="h-6 w-6 shrink-0 accent-[var(--accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function PhotoButtons({ photo, onChange }: { photo: string; onChange: (photo: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      onChange(await photoFromFile(file))
    } catch {
      setError('That file could not be read as a photo. Try a JPEG or PNG.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-x-2">
        <label className="grid h-11 flex-1 cursor-pointer place-items-center whitespace-nowrap rounded-sm border border-ink px-3 text-[15px] font-bold focus-within:outline focus-within:outline-[3px] focus-within:outline-accent">
          {busy ? 'Resizing…' : photo ? 'Change photo' : 'Add a photo'}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {photo && (
          <button type="button" aria-label="Remove photo" className="h-11 px-2 text-[15px] font-medium text-ink-soft underline underline-offset-4" onClick={() => onChange('')}>Remove</button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
    </div>
  )
}

/** The colour behind a cut-out photo, as round swatches. Each is a radio button, so the arrow keys work too. */
function BackgroundPicker({ value, onChange }: { value: Background; onChange: (background: Background) => void }) {
  return (
    <fieldset className="mx-auto mt-4 max-w-[264px]">
      <legend className="mb-1.5 text-[13px] font-semibold">Background <span aria-hidden className="font-normal capitalize text-ink-soft">{value}</span></legend>
      <div className="grid grid-cols-5 gap-1">
        {BACKGROUND_NAMES.map((name) => (
          <label key={name} className="relative block aspect-square cursor-pointer rounded-full border-2 border-transparent p-1 focus-within:outline focus-within:outline-[3px] focus-within:outline-accent has-checked:border-ink">
            <input type="radio" name="background" aria-label={name} className="sr-only" checked={name === value} onChange={() => onChange(name)} />
            <span className="block size-full rounded-full border border-ink/15" style={{ backgroundColor: BACKGROUNDS[name] }} />
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** A part of the recipe folded to one line, which opens in place. */
function Fold({ open, onToggle, bad, summary, children }: {
  open: boolean
  onToggle: () => void
  /** Something inside needs fixing before the recipe can be saved. */
  bad: boolean
  summary: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className={`rounded-[14px] ${open ? 'bg-surface' : ''} ${bad ? 'ring-2 ring-accent' : ''}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[54px] w-full items-center gap-3 px-3 text-left">
        {summary}
        {bad && <span className="sr-only">Needs fixing</span>}
        <span className={`shrink-0 text-accent transition-transform duration-200 ${open ? 'rotate-180' : ''}`}><Icon d={ICON.down} size={18} /></span>
      </button>
      {open && <div className="px-3 pb-3.5 [&_.bg-surface]:bg-bg">{children}</div>}
    </div>
  )
}

function FoldName({ name, value }: { name: string; value: string }) {
  return (
    <>
      <span className="w-[76px] shrink-0 font-heading text-[19px]">{name}</span>
      <span className="min-w-0 flex-1 truncate text-ink-soft">{value}</span>
    </>
  )
}

function Title({ title, tagline }: { title: string; tagline: string }) {
  return (
    <>
      <p className="text-[19px] font-bold leading-snug text-accent-text [overflow-wrap:anywhere]">{tagline}</p>
      <h1 className="font-display text-[clamp(44px,13vw,64px)] leading-[1.05]">{title}</h1>
    </>
  )
}

export function Editor({ initial, title, tagline, cancelHref, onSave }: {
  initial: RecipeDraft
  title: string
  tagline: string
  cancelHref: string
  onSave: (recipe: Recipe) => void
}) {
  const [d, setD] = useState(initial)
  // Problems show only after the first try at saving; from then on they clear as they are fixed.
  const [tried, setTried] = useState(false)
  // The one open row: 'grind', 'notes' or a step's key.
  const [open, setOpen] = useState('')
  const checked = tried ? draftToRecipe(d, 0) : undefined
  const errors = checked && !checked.ok ? checked.errors : []

  const set = (patch: Partial<RecipeDraft>) => setD((prev) => ({ ...prev, ...patch }))
  const setStep = (key: string, patch: Partial<StepDraft>) =>
    setD((prev) => ({ ...prev, steps: prev.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }))
  const toggle = (row: string) => setOpen((now) => (now === row ? '' : row))

  const errorFor = (field: DraftField) => errors.find((e) => e.field === field)?.text
  const mark = (field: DraftField) => ({ id: `f-${field}`, 'aria-invalid': !!errorFor(field) || undefined })
  /** Everything a text box for one field of the draft needs. */
  const text = (field: TextField) => ({
    ...mark(field), value: d[field], onChange: (e: { target: { value: string } }) => set({ [field]: e.target.value }),
  })
  const stepText = (s: StepDraft, field: 'start' | 'water' | 'instruction') => ({
    ...(field !== 'instruction' && mark(`${s.key}:${field}`)), value: s[field], onChange: (e: { target: { value: string } }) => setStep(s.key, { [field]: e.target.value }),
  })

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const result = draftToRecipe(d, Date.now())
    if (result.ok) onSave(result.recipe)
    else setTried(true)
  }

  const goTo = (field: DraftField) => {
    const row = field === 'zp6' || field === 'microns' ? 'grind' : d.steps.find((s) => field.startsWith(`${s.key}:`))?.key
    // The field only exists once its row is open.
    if (row) flushSync(() => setOpen(row))
    const target = document.getElementById(`f-${field}`)
    target?.scrollIntoView({ block: 'center' })
    target?.focus({ preventScroll: true })
  }

  const addStep = () => {
    const step = newStepDraft()
    setD((prev) => ({ ...prev, steps: [...prev.steps, step] }))
    setOpen(step.key)
  }

  const removeStep = (key: string) => {
    setD((prev) => ({ ...prev, steps: prev.steps.filter((s) => s.key !== key) }))
    // The button just pressed goes away with its step.
    document.getElementById('f-steps')?.focus({ preventScroll: true })
  }

  const total = parseClock(d.total)
  const heading = <Title title={title} tagline={tagline} />

  return (
    <form onSubmit={save} className="pb-44 wide:pb-32" noValidate>
      <div className={`${page} pt-[18px] wide:grid wide:grid-cols-[232px_minmax(0,1fr)] wide:items-start wide:gap-10 wide:pt-6 land:grid-cols-[264px_minmax(0,1fr)] land:gap-14`}>
        <div className="wide:sticky wide:top-6">
          <div className="mb-4 wide:hidden">{heading}</div>
          <div role="group" aria-label="Card preview" className="mx-auto w-[168px] wide:w-full">
            <CardBody
              recipe={{ name: d.name.trim() || 'Name your recipe', author: d.keep.author ?? 'You', origin: d.keep.origin ?? 'personal', brewer: d.brewer, photo: d.photo || undefined, photoAlt: d.keep.photoAlt, background: d.background }}
              dose={d.dose.trim() || '?'}
              total={total === undefined ? '?' : formatClock(total)}
              iced={d.ice.trim() !== ''}
            />
          </div>
          <div className="mt-4">
            <PhotoButtons
              photo={d.photo}
              // A new photo is the user's own, so a built-in's description no longer fits it, and it is flat: it has no background.
              onChange={(photo) => setD((prev) => ({ ...prev, photo, background: undefined, keep: { ...prev.keep, photoAlt: undefined } }))}
            />
            {d.background && <BackgroundPicker value={d.background} onChange={(background) => set({ background })} />}
          </div>
        </div>

        <div className="mt-8 wide:mt-0">
          <div className="mb-6 hidden wide:block">{heading}</div>

          <div className="space-y-3.5">
            <Field label="Name" error={errorFor('name')}><input className={input} placeholder="Name your recipe" {...text('name')} /></Field>
            <div className="grid grid-cols-2 items-start gap-x-3 gap-y-3.5 land:grid-cols-3">
              <Field label="Brewer">
                <Select className={input} value={d.brewer} onChange={(e) => set({ brewer: e.target.value as RecipeDraft['brewer'] })}>
                  {BREWERS.map((b) => <option key={b}>{b}</option>)}
                </Select>
              </Field>
              <Field label="Coffee" error={errorFor('dose')}>
                <Unit unit="g"><input className={`${figure} pr-9`} inputMode="decimal" {...text('dose')} /></Unit>
              </Field>
              <Field label="Water temperature" error={errorFor('temp')}>
                <Unit unit="°C"><input className={`${figure} pr-11`} inputMode="numeric" {...text('temp')} /></Unit>
              </Field>
              <Field label="Total brew time" hint="Like 3:30" error={errorFor('total')}>
                <input className={figure} {...text('total')} />
              </Field>
              <Field label="Ice in the server" optional hint="For iced coffee. Leave empty for hot." error={errorFor('ice')}>
                <Unit unit="g"><input className={`${figure} pr-9`} inputMode="numeric" {...text('ice')} /></Unit>
              </Field>
            </div>
          </div>

          <div className="-mx-3 mt-5 border-t border-line pt-2">
            <Fold
              open={open === 'grind'} onToggle={() => toggle('grind')} bad={!!(errorFor('zp6') || errorFor('microns'))}
              summary={<FoldName name="Grind" value={`${d.grindScale}${d.zp6 ? `, ZP6 ${d.zp6}${d.zp6Estimated ? ' (estimate)' : ''}` : ''}`} />}
            >
              <div className="space-y-3.5">
                <div className="grid items-start gap-x-3 gap-y-3.5 land:grid-cols-2">
                  <Field label="Grind size">
                    <Select className={input} value={d.grindScale} onChange={(e) => set({ grindScale: e.target.value as RecipeDraft['grindScale'] })}>
                      {GRIND_SCALE.map((g) => <option key={g}>{g}</option>)}
                    </Select>
                  </Field>
                  <Field label="ZP6 Special setting" hint="Number and clicks, so 4.7 is number 4, click 7. Leave empty if you don't know." error={errorFor('zp6')}>
                    <input className={figure} inputMode="decimal" placeholder="4.7" {...text('zp6')} />
                  </Field>
                </div>
                <Check checked={d.zp6Estimated} onChange={(on) => set({ zp6Estimated: on })}>This setting is a guess, not dialed in</Check>
                <Field label="Author's grind wording or grinder setting"><input className={input} {...text('authorText')} /></Field>
                <Field label="Microns" optional error={errorFor('microns')}><input className={figure} inputMode="numeric" {...text('microns')} /></Field>
              </div>
            </Fold>
            <Fold
              open={open === 'notes'} onToggle={() => toggle('notes')} bad={false}
              summary={<FoldName name="Notes" value={d.notes || d.timingNote || 'None'} />}
            >
              <div className="space-y-3.5">
                <Field label="Temperature or timing note" optional><textarea className={area} rows={2} {...text('timingNote')} /></Field>
                <Field label="Notes" optional><textarea className={area} rows={4} {...text('notes')} /></Field>
                <Check checked={d.scalable} onChange={(on) => set({ scalable: on })}>Water amounts scale with the coffee dose</Check>
              </div>
            </Fold>
          </div>

          <h2 className="mt-6 font-heading text-2xl">Steps</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">Start times count from the beginning of the brew. Steps are saved in time order.</p>
          <ol className="-mx-3 mt-1 divide-y divide-line">
            {d.steps.map((s, i) => (
              <li key={s.key}>
                <Fold
                  open={open === s.key} onToggle={() => toggle(s.key)} bad={!!(errorFor(`${s.key}:start`) || errorFor(`${s.key}:water`))}
                  summary={
                    <>
                      <span className="font-figure w-11 shrink-0 text-[17px]">{s.start || '?'}</span>
                      <span className="shrink-0 font-heading text-[19px]">{KIND_LABEL[s.kind]}</span>
                      {carriesWater(s.kind) && <span className="font-figure shrink-0 text-[15px] font-medium">{s.water || '?'} g</span>}
                      <span className="min-w-0 flex-1 truncate text-[15px] text-ink-soft">{s.instruction}</span>
                    </>
                  }
                >
                  <div className="grid grid-cols-[1.35fr_1fr_1fr] items-start gap-2">
                    <Field label="Type">
                      <Select className={stepInput} value={s.kind}
                        onChange={(e) => {
                          const kind = e.target.value as StepDraft['kind']
                          setStep(s.key, { kind, water: carriesWater(kind) ? s.water || '50' : '' })
                        }}>
                        {STEP_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </Select>
                    </Field>
                    <Field label="Starts at" error={errorFor(`${s.key}:start`)}><input className={`${stepInput} font-figure`} placeholder="0:45" {...stepText(s, 'start')} /></Field>
                    {carriesWater(s.kind) && (
                      <Field label="Water" error={errorFor(`${s.key}:water`)}>
                        <Unit unit="g"><input className={`${stepInput} font-figure pr-7`} inputMode="numeric" {...stepText(s, 'water')} /></Unit>
                      </Field>
                    )}
                  </div>
                  <div className="mt-2.5">
                    <Field label="Technique" optional>
                      <textarea className="w-full resize-none rounded-[10px] bg-bg px-2.5 py-2.5 text-base leading-snug text-ink" rows={2}
                        placeholder="Slow circles from the centre out. Grams and times are shown for you." {...stepText(s, 'instruction')} />
                    </Field>
                  </div>
                  <button type="button" aria-label={`Remove step ${i + 1}`} className="mt-1 flex h-11 items-center gap-2 font-medium text-ink-soft"
                    onClick={() => removeStep(s.key)}>
                    <Icon d={ICON.delete} size={18} />
                    Remove step
                  </button>
                </Fold>
              </li>
            ))}
          </ol>
          <button type="button" id="f-steps" className="mt-3.5 flex h-[54px] w-full items-center justify-center gap-2 rounded-sm border border-ink text-base font-bold" onClick={addStep}>
            <Icon d={ICON.plus} size={16} />
            Add step
          </button>
        </div>
      </div>

      {/* Always in reach: the way out, what is still wrong, and Save. */}
      <div className="save-bar fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)]">
        <div className={`${page} flex min-h-[72px] items-center gap-3`}>
          <a href={cancelHref} className="-ml-1 flex h-11 items-center gap-1.5 pr-2 font-medium"><Icon d={ICON.close} size={18} />Cancel</a>
          <div role="alert" className="min-w-0 flex-1 text-right text-[15px] leading-snug">
            {errors[0] && (
              <button type="button" className="min-h-11 text-right font-semibold underline underline-offset-4" onClick={() => goTo(errors[0]!.field)}>
                {errors[0].text}{errors.length > 1 && ` And ${errors.length - 1} more.`}
              </button>
            )}
          </div>
          <button type="submit" className="h-12 shrink-0 rounded-sm bg-ink px-4 text-base font-bold text-bg wide:px-6">Save<span className="sr-only wide:not-sr-only"> recipe</span></button>
        </div>
      </div>
    </form>
  )
}
