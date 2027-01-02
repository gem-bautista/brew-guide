import { describe, expect, it } from 'vitest'
import { draftToRecipe, templateDraft, type RecipeDraft } from './draft'

const ODD = ['', ' ', 'abc', '-1', '0', '0.5', '12.5', '59.9', '60', '100', '100.1', '1e20', '1e999', 'Infinity', '99999999999999999999']
const FIELDS = ['dose', 'ice', 'temp', 'zp6', 'microns', 'total'] as const

/** What the editor can point at: a problem with any other field name highlights nothing. */
const known = (d: RecipeDraft) => new Set<string>(['name', 'steps', ...FIELDS, ...d.steps.flatMap((s) => [`${s.key}:start`, `${s.key}:water`])])

describe('a problem in the editor', () => {
  it.each(FIELDS)('with %s points at that box, whatever is typed', (field) => {
    for (const value of ODD) {
      const r = draftToRecipe({ ...templateDraft(), name: 'Mine', [field]: value }, 0)
      if (!r.ok) expect(r.errors.map((e) => e.field), `${field} = "${value}"`).toEqual([field])
    }
  })
  it.each(['start', 'water'] as const)('with a step’s %s points at that box, whatever is typed', (part) => {
    for (const value of ODD) {
      const d = { ...templateDraft(), name: 'Mine' }
      const last = d.steps[3]!
      last[part] = value
      const r = draftToRecipe(d, 0)
      if (r.ok) continue
      for (const e of r.errors) expect(known(d), `${part} = "${value}"`).toContain(e.field)
      if (part === 'water') expect(r.errors.map((e) => e.field), `water = "${value}"`).toEqual([`${last.key}:water`])
    }
  })
})
