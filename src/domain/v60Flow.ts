import type { Recipe } from './schema'
import { totalWater } from './cumulative'
import { POUR_SEC } from './fill'
import { ACTION_SEC } from './scene'

/** Seconds water takes to fall from the spout to the coffee. */
export const FALL_SEC = 0.22
/** Seconds coffee takes to fall from the V60 to the Server. */
export const DRIP_SEC = 0.24

/** A whole Swirl, from lifting the V60 to setting it down. */
const SWIRL_SEC = 5
/** How far a Swirl throws the coffee up the paper, as a share of the full cone's depth, and how near the rim it may get. */
const CLIMB = 0.42
const CLIMB_TOP = 1.05

const STEP = 1 / 60
/** Grams standing in the cone when it is drawn full, unless a recipe needs more. */
const CONE_G = 250
/** Height of the drained bed, as a share of the full cone's depth. */
const BED = 0.575

export const clamp = (n: number) => Math.min(1, Math.max(0, n))
export const ease = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n))

export interface Span { on: number; off: number }
export const most = (spans: readonly Span[], f: (s: Span) => number) => spans.reduce((m, s) => Math.max(m, f(s)), 0)

/** The cone and the Server at one moment. */
export interface FlowSample {
  /** Water standing in the cone, from drained (0) to full (1). */
  cone: number
  /** How much higher a Swirl throws it up the paper. */
  climb: number
  /** The highest the coffee has been: paper above it is still clean. */
  top: number
  /** Coffee that has landed in the Server, as a share of the finished brew. */
  server: number
  /** Grams per second leaving the cone. */
  flow: number
  /** Drops that have left the cone so far. */
  drops: number
}

export interface V60Flow {
  pours: Span[]
  swirls: Span[]
  stirs: Span[]
  at: (t: number) => FlowSample
  /** When drop `n` left the cone. */
  dropTime: (n: number) => number
}

type Brew = Pick<Recipe, 'steps' | 'totalSec' | 'doseG'>

/**
 * How water moves through a V60 over a whole recipe: in with each Pour, held
 * back by the grounds at first, and out through the paper from the bloom on,
 * faster the deeper it stands. The drain is tuned so the cone runs dry just
 * before the brew ends. A Swirl holds the coffee against the paper, so nothing
 * leaves the cone until the V60 is set down. It is for looks only: the real
 * speed is never measured.
 */
export function v60Flow({ steps, totalSec, doseG }: Brew): V60Flow {
  const spans = (kind: (s: Brew['steps'][number]) => boolean, longest: number) =>
    steps.flatMap((s, i) => {
      const length = Math.min(longest, (steps[i + 1]?.startSec ?? totalSec) - s.startSec)
      return kind(s) && length > 0 ? [{ on: s.startSec, off: s.startSec + length, waterG: s.waterG ?? 0 }] : []
    })
  const pours = spans((s) => s.waterG !== undefined, POUR_SEC)
  const swirls = spans((s) => s.kind === 'swirl', SWIRL_SEC)
  const first = pours[0]?.on ?? 0
  const lastOff = pours.at(-1)?.off ?? 0
  const soaks = Math.min(2 * doseG, totalWater({ steps }) / 2)

  /** One pass over the brew. `k` is the drain in grams per second from a full cone. */
  function run(k: number, full: number, each?: (s: FlowSample) => void) {
    let water = 0, soaked = 0, out = 0, drops = 0, top = 0, peak = 0, wetUntil = 0
    for (let t = 0; t <= totalSec; t += STEP) {
      for (const p of pours) if (t >= p.on + FALL_SEC && t < p.off + FALL_SEC) water += (p.waterG / (p.off - p.on)) * STEP
      const held = Math.min(water, (soaks - soaked) * 0.12 * STEP)
      water -= held
      soaked += held
      const height = Math.cbrt(BED ** 3 + Math.min(1, water / full) * (1 - BED ** 3))
      const cone = clamp((height - BED) / (1 - BED))
      const pinned = most(swirls, ({ on, off }) => ease((t - on) / 0.5) * (1 - ease((t - off) / 0.5)))
      const whirl = most(swirls, ({ on, off }) => ease((t - on - 0.2) / 1.1) * (1 - ease((t - off + 0.7) / 1.4)))
      const climb = whirl * Math.min(CLIMB, CLIMB_TOP - cone)
      const flow = Math.min(water / STEP, k * cone ** 0.55 * ease((t - first - 2.5) / 2)) * (1 - pinned)
      water -= flow * STEP
      out += flow * STEP
      drops += Math.min(7, flow * 7) * STEP
      top = Math.max(top, cone + climb)
      peak = Math.max(peak, water)
      if (water > 0.5) wetUntil = t
      each?.({ cone, climb, top, server: out, flow, drops })
    }
    return { peak, wetUntil, out }
  }
  function drainFor(full: number) {
    const dryAt = lastOff + 0.92 * (totalSec - lastOff)
    let slow = 0.1, fast = 100
    for (let i = 0; i < 16; i++) {
      const k = Math.sqrt(slow * fast)
      if (run(k, full).wetUntil > dryAt) slow = k
      else fast = k
    }
    return fast
  }

  let k = drainFor(CONE_G)
  const full = Math.max(CONE_G, run(k, CONE_G).peak)
  if (full > CONE_G) k = drainFor(full)

  const rows: FlowSample[] = []
  const dropTimes: number[] = []
  run(k, full, (s) => {
    while (dropTimes.length <= Math.floor(s.drops)) dropTimes.push(rows.length * STEP)
    rows.push(s)
  })
  // Coffee counts as in the Server once it has landed there; the puddle starts from nothing as the first drop does.
  const lag = Math.round(DRIP_SEC / STEP), from = Math.round((dropTimes[1] ?? Infinity) / STEP) + lag
  const landed = rows.map((_, i) => (i < from ? 0 : rows[i - lag]!.server - rows[from - lag]!.server)), all = landed.at(-1) || 1
  rows.forEach((r, i) => { r.server = landed[i]! / all })

  return {
    pours,
    swirls,
    stirs: spans((s) => s.kind === 'stir', ACTION_SEC),
    at: (t) => rows[Math.min(rows.length - 1, Math.max(0, Math.round(t / STEP)))]!,
    dropTime: (n) => dropTimes[n] ?? 0,
  }
}
