import { expect, test } from 'vitest'
import { placeIce } from './posterIce'

/** The floor of the Server, in the same units, and the coffee's height once the brew is done. */
const FLOOR_R = 213
const FULL = 129
const brew = (iceG: number, k: number, t = k * 180) => placeIce(iceG, FULL * k, k, t)

test('more ice is more cubes, and there is always at least one', () => {
  expect([1, 40, 80, 120, 400].map((g) => placeIce(g, 0, 0, 0).length)).toEqual([1, 2, 4, 6, 6])
})

test('ice stands on the floor at first, and ends up smaller and afloat', () => {
  const first = brew(80, 0), last = brew(80, 1)
  first.forEach((c) => expect(c.at[2]).toBeGreaterThanOrEqual(c.size / 2))
  last.forEach((c, i) => {
    expect(c.size).toBeLessThan(first[i]!.size * 0.8)
    expect(c.at[2] - c.size / 2).toBeGreaterThan(0)
    expect(c.at[2] - c.size / 2).toBeLessThan(FULL)
    expect(c.at[2] + c.size / 2).toBeGreaterThan(FULL)
  })
})

test('ice stays inside the Server and never jumps', () => {
  for (const iceG of [80, 400]) for (let k = 0, before = brew(iceG, 0); k <= 1; k += 1 / 1800) {
    const now = brew(iceG, k)
    now.forEach((c, i) => {
      expect(Math.hypot(c.at[0], c.at[1]) + c.size * 0.71).toBeLessThan(FLOOR_R)
      expect(Math.hypot(...c.at.map((v, j) => v - before[i]!.at[j]!))).toBeLessThan(2)
    })
    before = now
  }
})
