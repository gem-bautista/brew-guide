import { describe, expect, it } from 'vitest'
import { BUILT_IN_RECIPES } from '../data/builtInRecipes'
import { v60Flow } from './v60Flow'

const recipes = BUILT_IN_RECIPES.filter((r) => r.brewer === 'V60')

describe.each(recipes.map((r) => [r.name, r] as const))('v60Flow: %s', (_, recipe) => {
  const flow = v60Flow(recipe)
  const samples = Array.from({ length: recipe.totalSec + 1 }, (_, t) => flow.at(t))

  it('starts dry and ends with the cone empty and the Server full', () => {
    expect(flow.at(-3)).toMatchObject({ cone: 0, top: 0, server: 0, drops: 0 })
    const end = flow.at(recipe.totalSec)
    expect(end.cone).toBeLessThan(0.02)
    expect(end.server).toBeCloseTo(1)
  })
  it('never overfills the cone or takes coffee back out of the Server', () => {
    samples.forEach((s, t) => {
      expect(s.cone).toBeLessThanOrEqual(1)
      expect(s.server).toBeGreaterThanOrEqual(samples[t - 1]?.server ?? 0)
    })
  })
  it('swirls for 5 seconds at most', () => {
    for (const { on, off } of flow.swirls) expect(off - on).toBeLessThanOrEqual(5)
  })
  it('drips from the bloom on, and is still draining after the last Pour', () => {
    expect(flow.at(flow.pours[0]!.off + 2).server).toBeGreaterThan(0)
    expect(flow.at(flow.pours.at(-1)!.off + 2).flow).toBeGreaterThan(0)
  })
})

it('copes with a Pour that runs to the very end, and with no Pours at all', () => {
  const steps = [{ id: 'a', kind: 'pour' as const, startSec: 0, waterG: 100, instruction: '' }]
  expect(v60Flow({ steps, totalSec: 5, doseG: 15 }).at(5).cone).toBeGreaterThan(0)
  expect(v60Flow({ steps: [], totalSec: 30, doseG: 15 }).at(10).server).toBe(0)
})
