import { clamp, DRIP_SEC, ease, FALL_SEC, most, type Span, type V60Flow } from '../domain/v60Flow'
import SCENE from './v60Scene.json'
import ART from './posterArt.json'
import { createIce } from './posterIce'

/*
 * Draws the V60 brewing scene as a retro poster. What stands still is pressed
 * pictures, in layers; the coffee, the water and the spoon are drawn between
 * them. Every frame is a function of the brew clock, so pausing and skipping
 * just work. The pictures in public/poster and the shapes in posterArt.json
 * are made by art/style-prototypes/work-frame-b/live.py, and the dark theme's
 * pictures in public/poster/dark by work-night/dark.py beside it.
 *
 * Positions are in a 1280 x 1600 frame. The canvas covers only VIEW of it: the
 * kettle is a picture of its own on top, so that it can leave the screen.
 */
const W = 1280
const H = 1600
export const VIEW = { x: 560, y: 160, w: 640, h: 1330 }

const INK = '#0A0E12', AMBER = '#E8902A', STAIN = '#9A4A12', GREY = '#A9BAAE', TEAL = '#5C7A7B', WHITE = '#FFFBEA', DRY = '#6B3515'

export type Theme = 'dark' | 'light'
/** The dark theme's inks, by the light one they replace: the lights are out, and only the coffee is lit. */
const DARK: Record<string, string> = {
  [AMBER]: '#FFB054', [STAIN]: '#7A3A10', [WHITE]: '#D9D4BE', '#C9D3C2': '#8FA39A',
  '#170C0A': '#C9601A', '#3A140A': '#7A2E0A', '#3B170B': '#9A3E0E', '#4F2212': '#D9731F', '#5A2410': '#CC621A', '#5A260F': '#D9731F', '#6B2E10': '#F0A04A', '#6E2C12': '#D2691E',
  '#7C3415': '#D2691E', '#8A4216': '#FFC06A', '#A14A1C': '#E07A26', '#A85A1A': '#F09A3E', '#B5661F': '#FFB054', '#D98A2B': '#FFC06A',
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t
type Pic = HTMLImageElement
type P = readonly [number, number]
const NAMES = ['back', 'glass', 'plate', 'mid', 'paper', 'front', 'kettle', 'grain'] as const
type Name = (typeof NAMES)[number]
export type Pics = Record<Name, Pic>

/** The paper grain is the same in both themes. */
export const picUrl = (name: Name, theme: Theme) => `${import.meta.env.BASE_URL}poster/${theme === 'dark' && name !== 'grain' ? 'dark/' : ''}${name}.webp`

export async function loadPics(theme: Theme): Promise<Pics> {
  const all = await Promise.all(NAMES.map((name) => new Promise<Pic>((ok, fail) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => fail(new Error(`Could not load the ${name} picture`))
    img.src = picUrl(name, theme)
  })))
  return Object.fromEntries(NAMES.map((n, i) => [n, all[i]])) as Pics
}

const TIP = { x: SCENE.tip[0]! * W, y: SCENE.tip[1]! * H }
const [KX, KY, KW, KH] = ART.box.kettle as [number, number, number, number]
/** The kettle picture's place in the frame, and its spout tip, which it turns around. */
export const KETTLE = { x: KX, y: KY, w: KW, h: KH, tip: { x: TIP.x - KX, y: TIP.y - KY } }
/** One model unit to the right, and one away from the viewer, on the page. */
const RIGHT = SCENE.right * W
const BACK = SCENE.back * H
/** The falling water: height on the page, and seconds since it left the spout. */
const JET = SCENE.jet.map(([y, s]) => [y! * H, s!] as const)
/** Coffee leaves the cone at NECK, hidden by the collar, and comes into sight at FOOT. */
const NECK = 998
const FOOT = SCENE.foot * H

/** The Server's first `FILM` of coffee spreads over the empty floor; then the level rises to `FULL`. */
const FILM = 0.06
const FULL = 0.78
/** The middle of the floor, which bulges down below level 0, and how much lower the near side of the bulge is. */
const FLOOR = 1400
const BULGE = 45

const CIRCLE = 0.2 // radius of the pour, about half the width of the coffee
const LAP_SEC = 2.5
/** How far the kettle leans back from its pouring angle while it is carried. */
const CARRY_DEG = 27

/** The kettle hand: starts in the middle, spirals out, keeps circling, and comes back in to finish. */
function hand(pours: readonly Span[], t: number) {
  let x = 0, y = 0
  for (const { on, off } of pours) {
    const r = CIRCLE * ease((t - on - 0.2) / 2) * (1 - ease((t - off + 1.1) / 1.2))
    const a = (2 * Math.PI * (t - on)) / LAP_SEC
    x += r * Math.cos(a)
    y += r * Math.sin(a)
  }
  return { x, y }
}
const during = (spans: readonly Span[], t: number) => most(spans, ({ on, off }) => ease((t - on) / 0.6) * (1 - ease((t - off + 0.6) / 0.6)))

/** In a Swirl the V60 alone is lifted just off the Server and moved in small circles; the Server stands still. */
function swirling(swirls: readonly Span[], t: number) {
  const s = during(swirls, t), turn = t * 7
  return { x: s * 19 * Math.cos(turn), y: s * (7 * Math.sin(turn) - 42), lean: s * 0.035 * Math.cos(turn + 0.6) }
}

/** An ellipse of the liquid at level `f`: centre and radii. */
function surface(which: 'cone' | 'carafe', f: number) {
  const k = clamp(f) * (SCENE.n - 1), i = Math.min(SCENE.n - 2, Math.floor(k))
  const a = SCENE.levels[i]![which], b = SCENE.levels[i + 1]![which]
  const at = (j: number) => mix(a[j]!, b[j]!, k - i)
  return { x: at(0) * W, y: at(1) * H, rx: at(2) * W, ry: at(3) * H }
}
type Ellipse = ReturnType<typeof surface>

/** Seconds since the water at this height left the spout. */
function fallenFor(y: number) {
  let i = 1
  while (i < JET.length - 1 && JET[i]![0] < y) i++
  const [y0, s0] = JET[i - 1]!, [y1, s1] = JET[i]!
  return y1 > y0 ? Math.max(0, mix(s0, s1, (y - y0) / (y1 - y0))) : 0
}

/** An uneven hand: a smooth wander between about -1 and 1 that is the same every time. */
const wander = (n: number, seed = 0) => 0.5 * Math.sin(n + seed) + 0.32 * Math.sin(n * 2.3 + seed * 1.7 + 1) + 0.18 * Math.sin(n * 5.1 + seed * 2.9 + 4)

const shape = (pts: readonly P[]) => {
  const p = new Path2D()
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)))
  p.closePath()
  return p
}
/** The strip between two offsets from a line, as shares of the way across from `l` to `r`. */
const between = (l: readonly P[], r: readonly P[], a: (i: number) => number, b: (i: number) => number) => {
  const at = (i: number, k: number): P => [mix(l[i]![0], r[i]![0], k), l[i]![1]]
  return shape([...l.map((_, i) => at(i, a(i))), ...l.map((_, i) => at(i, b(i))).reverse()])
}
const vectors = (v: string[][]) => v.map(([d, color]) => ({ path: new Path2D(d), color: color! }))
const TOP = vectors(ART.top), EDGE = vectors(ART.edge), GLOW = vectors(ART.glow), SHEEN = vectors(ART.sheen), DRIP = vectors(ART.neck), STAINS = vectors(ART.stain), TIP_COFFEE = vectors(ART.tip)
const INSIDE = new Path2D(ART.inside), PAPER = new Path2D(ART.paper), PLATE = new Path2D(ART.plate)
const [SX, SY, SRX, SRY] = ART.still as [number, number, number, number]
/** Pen strokes running down the wet paper: where, how long, and their slant. */
const STROKES = Array.from({ length: 84 }, (_, i) => {
  const r = (k: number) => (((Math.sin((i + 1) * k) * 43758.5) % 1) + 1) % 1
  return { u: (i + r(12.9)) / 84, long: r(78.2), slant: r(39.4) - 0.5, run: r(51.7) > 0.72 }
})

export interface Pose { x: number; y: number; deg: number; scale: number }

/**
 * `still` is for reduced motion: levels follow the clock, and nothing else moves. `iceG` puts ice in the Server.
 */
export function createPainter(canvas: HTMLCanvasElement, pics: Pics, flow: V60Flow, still: boolean, theme: Theme, iceG = 0) {
  canvas.width = VIEW.w
  canvas.height = VIEW.h
  const g = canvas.getContext('2d')!
  const grain = g.createPattern(pics.grain, 'repeat')!
  const { pours, swirls, stirs } = flow
  const start = pours[0]?.on ?? Infinity
  const dark = theme === 'dark', coffee = dark ? '#B4490F' : INK
  const ice = iceG > 0 ? createIce(g, iceG, surface('carafe', 0), dark) : null
  const ink = (color: string) => (dark && DARK[color]) || color

  const put = (name: 'back' | 'glass' | 'plate' | 'mid' | 'paper' | 'front') => g.drawImage(pics[name], ART.box[name][0]!, ART.box[name][1]!)
  const paint = (path: Path2D, color: string | CanvasPattern) => { g.fillStyle = typeof color === 'string' ? ink(color) : color; g.fill(path) }
  const paintAll = (v: typeof TOP) => v.forEach(({ path, color }) => paint(path, color === INK ? coffee : color))

  /** How freely water runs: it swells at the start of a Pour and dies away at the end. */
  const running = (t: number) => most(pours, ({ on, off }) => ease((t - on) / 0.45) * (1 - ease((t - off + 0.35) / 0.35)))

  /** Coffee in the Server: a puddle that spreads and deepens in the hollow of the floor, then a level that climbs the glass. */
  function server(s: number) {
    const film = clamp(s / FILM), level = FULL * clamp((s - FILM) / (1 - FILM)), e = surface('carafe', level)
    if (film <= 0) return e
    const spread = film ** 0.4, rx = e.rx * spread, ry = e.ry * spread
    e.y += (FLOOR - e.y) * (1 - film)
    const body = new Path2D()
    body.ellipse(e.x, e.y, rx, ry, 0, Math.PI, 2 * Math.PI)
    if (film < 1) body.ellipse(e.x, e.y, rx, ry + BULGE * film, 0, 0, Math.PI)
    else for (const [dx, y] of [[-280, e.y], [-280, 1500], [280, 1500], [280, e.y]] as const) body.lineTo(e.x + dx, y) // the glass cuts it to shape
    g.save()
    g.clip(INSIDE)
    paint(body, coffee)
    g.save()
    g.clip(body)
    g.globalAlpha = clamp(level / 0.1)
    paintAll(GLOW)
    g.globalAlpha = 1
    paint(body, grain)
    g.restore()
    // The surface was drawn by hand at one level: stretch it to this one.
    g.translate(e.x, e.y)
    g.scale(rx / SRX, ry / SRY)
    g.translate(-SX, -SY)
    g.save()
    g.beginPath()
    g.ellipse(SX, SY, SRX, SRY, 0, 0, 7)
    g.clip()
    paintAll(TOP)
    g.restore()
    EDGE.forEach(({ path, color }, i) => (i < 2 || level > 0) && paint(path, color))
    g.restore()
    return { ...e, rx, ry }
  }

  /** A ring spreading over the coffee: two open pen strokes that thin out. */
  function ripple(e: Ellipse, age: number, strength: number, dx: number) {
    const r = 9 + age * (ice ? 42 : 100), k = e.ry / e.rx
    if (strength <= 0 || r + Math.abs(dx) > e.rx * 0.9) return
    g.strokeStyle = ink(age < 0.3 ? AMBER : age < 0.65 ? '#B5661F' : '#8A4216')
    g.lineCap = 'round'
    g.lineWidth = Math.max(0.1, 3.6 * strength * (1 - age))
    for (const [a, b] of [[0.2, 2.5], [2.9, 6]] as const) {
      g.beginPath()
      g.ellipse(e.x + dx, e.y, r, r * k, 0, a + age, b + age)
      g.stroke()
    }
  }

  /** Coffee falling into the Server: a thread while it runs fast, then single drops. Each bit falls straight down from where the V60 was when it left, and carries the flow of that moment. */
  function falling(t: number, pool: Ellipse, drops: number) {
    const clock = still ? 0 : t, thickAt = (when: number) => clamp((flow.at(when).flow - 0.5) / 1.8), thick = thickAt(t)
    const from = (when: number) => (still ? 0 : swirling(swirls, when).x), top = NECK + (still ? 0 : swirling(swirls, t).y)
    if (drops > 0) {
      // It runs down the neck as the first drop gathers.
      g.save()
      dripper(t)
      g.beginPath()
      g.rect(840, 940, 170, 75 * clamp(drops))
      g.clip()
      g.translate(925, 0)
      g.scale(mix(0.3, 1, thick), 1)
      g.translate(-925, 0)
      paintAll(DRIP)
      g.restore()
    }
    const left: P[] = [], right: P[] = []
    for (let y = top; y <= pool.y; y += 7) {
      const fall = (y - top) / (pool.y - top), when = t - DRIP_SEC * Math.sqrt(fall), here = still ? thick : thickAt(when)
      if (here <= 0) continue
      const x = pool.x + from(when) + 1.8 * fall * wander(y * 0.021 - clock * 4, 2)
      const half = (mix(6.4, 3.6, fall) + 1.3 * wander(y * 0.034 - clock * 9, 5)) * mix(0.45, 1, here) * clamp(here * 12)
      left.push([x - half, y])
      right.push([x + half, y])
    }
    if (left.length > 1) {
      const body = shape([...left, ...right.reverse()])
      right.reverse()
      paint(body, '#3B170B')
      paint(between(left, right, () => 0.16, (i) => 0.46 + 0.14 * wander(i * 0.3 - clock * 9, 1)), AMBER)
      g.strokeStyle = INK
      g.lineWidth = 2
      g.stroke(body)
    }
    if (still) return
    for (let i = 0; i < 3; i++) {
      const age = (t / 1.1 + i / 3) % 1, when = t - DRIP_SEC - age * 1.1
      ripple(pool, age, clamp(thickAt(when) * 3), from(when))
    }
    for (let i = 0, n = Math.floor(drops); i < 10 && n - i > 0; i++) {
      const left = flow.dropTime(n - i), age = t - left, x = pool.x + from(left), solo = clamp(1 - thickAt(left) * 5)
      if (solo <= 0) continue
      if (age >= DRIP_SEC) {
        if (age < DRIP_SEC + 1) ripple(pool, age - DRIP_SEC, solo, from(left))
        continue
      }
      const q = Math.max(0, age / DRIP_SEC), y = mix(FOOT, pool.y, q * q), r = 6 * solo
      const drop = new Path2D()
      drop.moveTo(x, y - r * (1.6 + 1.4 * q))
      drop.bezierCurveTo(x + r * 0.5, y - r, x + r, y - r * 0.4, x + r, y)
      drop.arc(x, y, r, 0, Math.PI)
      drop.bezierCurveTo(x - r, y - r * 0.4, x - r * 0.5, y - r, x, y - r * (1.6 + 1.4 * q))
      paint(drop, dark ? '#E8802A' : INK)
      g.fillStyle = ink(AMBER)
      g.beginPath()
      g.ellipse(x - 2.2 * solo, y, 1.5 * solo, 3.4 * solo, 0, 0, 7)
      g.fill()
    }
  }

  /** The near edge of the cone's coffee at a level, seen through the paper, and everything below it. */
  function below(e: Ellipse, offset: (x: number) => number) {
    const line: P[] = []
    for (let x = e.x - e.rx - 60; x <= e.x + e.rx + 60; x += 5) {
      const u = (x - e.x) / e.rx
      line.push([x, e.y + (Math.abs(u) < 1 ? e.ry * Math.sqrt(1 - u * u) : 0) + offset(x)])
    }
    return { line, area: shape([...line, [1130, 980], [730, 980]]) }
  }

  /** Coffee in the cone, and the stain it leaves on the paper above. `whirl`, from 0 to 1, is how hard it goes round: it stands highest against the paper on the side the V60 is swinging to. */
  function cone(t: number, level: number, top: number, whirl: number, drops: number) {
    const wet = ease((t - start - FALL_SEC) / 1.4), turn = t * 7 - 0.8, now = surface('cone', level), high = surface('cone', top)
    const stir = still ? 0 : Math.max(running(t - FALL_SEC), during(stirs, t))
    g.save()
    g.clip(PAPER)
    if (wet > 0) {
      const edge = (x: number) => wet * (-30 + 8 * wander(x * 0.034, 3) + 3 * wander(x * 0.13, 7))
      const stain = below(high, edge)
      paint(stain.area, STAIN)
      // Short strokes hang from the wet edge; a few run down to the coffee.
      const drained = Math.max(0, now.y + now.ry - high.y - high.ry)
      g.fillStyle = '#4A1C0A'
      g.beginPath()
      for (const { u, long, slant, run } of STROKES) {
        const [x, y] = stain.line[Math.floor(u * (stain.line.length - 1))]!, len = wet * (12 + 22 * long) + (run ? drained * (0.35 + 0.65 * long) : 0)
        g.moveTo(x - 1.3, y)
        g.lineTo(x + 1.3, y)
        // Everything runs to the tip of the cone.
        g.lineTo(x + ((e) => e * (len / 300))(now.x - x) + 3 * slant, y + len)
      }
      g.fill()
      g.strokeStyle = '#5A260C'
      g.lineWidth = 2
      g.stroke(shape([...stain.line, ...[...stain.line].reverse()]))
    }
    const chop = (x: number) => 1.8 * wander(x * 0.05, 8) - whirl * 19 * Math.cos(Math.acos(Math.min(1, Math.max(-1, (x - now.x) / now.rx))) - turn) + stir * (2.4 * Math.sin(x * 0.06 - t * 9) + 1.6 * Math.sin(x * 0.11 + t * 13))
    const pool = below(now, chop).area
    paint(pool, coffee)
    g.clip(pool)
    paintAll(SHEEN)
    paint(pool, grain)
    // Streaks carried round with the coffee, in view while they pass the near side.
    for (let i = 0; whirl > 0 && i < 7; i++) {
      const a0 = (((turn * 0.8 + i * 2.4) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), down = 12 + 11 * i, streak: P[] = []
      for (let a = a0; a > a0 - 0.9; a -= 0.06) {
        const x = now.x + (now.rx - down * 0.5) * Math.cos(a)
        if (Math.sin(a) > 0) streak.push([x, now.y + now.ry * Math.sin(a) + chop(x) + down])
      }
      if (streak.length < 2) continue
      g.strokeStyle = ink(i % 2 ? '#B5661F' : '#8A4216')
      g.lineCap = 'round'
      g.lineWidth = 3.2 * whirl
      g.beginPath()
      streak.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y)))
      g.stroke()
    }
    if (wet < 1) paint(below(now, (x) => chop(x) + wet * 130).area, DRY)
    g.restore()
    g.globalAlpha = clamp(drops)
    paintAll(TIP_COFFEE)
    g.globalAlpha = 1
  }

  /**
   * The jet. Each bit of it left the spout a moment ago, where the kettle was then, so the
   * water trails the spout's circle; and it carries the flow of that moment.
   */
  function water(t: number, gate: number) {
    const left: P[] = [], right: P[] = [], now = hand(pours, t), { y: y0, step, x: rows } = ART.jet
    for (let y = 500; y < 716; y += 4) {
      const ago = still ? 0 : fallenFor(y - now.y * BACK), then = still ? { x: 0, y: 0 } : hand(pours, t - ago)
      const strength = running(t - ago) * gate, row = Math.round((y - then.y * BACK - y0) / step)
      if (strength <= 0.03 || row < 0 || row >= rows.length) continue
      const [a, b] = rows[row]!, k = mix(0.35, 1, strength) // a weak jet falls closer to the spout, and is thinner
      const clock = still ? 0 : t, fall = clamp((y - 530) / 120)
      const mid = (a! + b!) / 2 - TIP.x + 2.2 * fall * wander(y * 0.03 - clock * 16, 1)
      const half = ((b! - a!) / 2) * mix(0.3, 1, clamp(strength * 1.6)) * (1 + 0.24 * fall * wander(y * 0.052 - clock * 27, 4))
      const mouth = TIP.x + then.x * RIGHT, round = Math.sqrt(1 - (1 - clamp((row * step) / 34)) ** 2) // it bends over as it leaves the spout
      left.push([mouth + Math.max(clamp((y - 528) / 12) * 2, mid * k - half), y])
      right.push([mouth + (mid * k + half) * round, y])
    }
    if (left.length < 3) return
    const clock = still ? 0 : t, n = (i: number, seed: number) => wander(i * 0.21 - clock * 27, seed)
    paint(between(left, right, () => 0, () => 1), '#C9D3C2')
    paint(between(left, right, (i) => 0.72 - 0.12 * n(i, 2), () => 1), TEAL)
    paint(between(left, right, (i) => 0.22 + 0.06 * n(i, 6), (i) => 0.5 + 0.12 * n(i, 3)), WHITE)
    // Pen lines: thin in the light, heavy in the shade.
    const line = (p: readonly P[], from: number, width: number, seed: number) =>
      paint(shape([...p, ...p.map(([x, y], i): P => [x + from * (width + n(i, seed)), y]).reverse()]), INK)
    line(left, -1, 2.4, 9)
    line(right, 1, 3.8, 11)
    if (right[0]![1] > 530) return
    g.strokeStyle = INK
    g.lineWidth = 3.4
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(...left[0]!)
    for (const [x, y] of right.slice(0, 9)) g.lineTo(x + 1, y)
    g.stroke()
  }

  /** Moves the page with the V60. */
  function dripper(t: number) {
    if (still) return
    const { x, y, lean } = swirling(swirls, t)
    g.translate(925 + x, 940 + y)
    g.rotate(lean)
    g.translate(-925, -940)
  }

  function spoon(t: number, here: number) {
    const a = still ? 0 : t * 5, lift = (1 - here) * 260
    const x0 = 925 + 55 * Math.cos(a), y0 = 775 + 12 * Math.sin(a) - lift, x1 = 1034 + 18 * Math.cos(a), y1 = 450 + 5 * Math.sin(a) - lift
    g.save()
    g.globalAlpha = clamp(here * 3)
    g.lineCap = 'round'
    for (const [color, width, dx] of [[INK, 19, 0], [GREY, 11, 0], [WHITE, 2, -3]] as const) {
      g.strokeStyle = ink(color)
      g.lineWidth = width
      g.beginPath()
      g.moveTo(x0 + dx, y0)
      g.lineTo(x1 + dx, y1)
      g.stroke()
      // The handle widens at its end.
      g.lineWidth = width + 9
      g.beginPath()
      g.moveTo(mix(x1, x0, 0.13) + dx, mix(y1, y0, 0.13))
      g.lineTo(x1 + dx, y1)
      g.stroke()
    }
    g.restore()
  }

  /** `gate` holds the water back, from 0 to 1, while the kettle is still on its way after a skip. */
  function draw(t: number, gate = 1) {
    const s = flow.at(t)
    g.setTransform(1, 0, 0, 1, -VIEW.x, -VIEW.y)
    g.clearRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h)
    put('back')
    const pool = server(s.server)
    if (ice) {
      g.save()
      g.clip(INSIDE)
      ice(pool.y, s.server, still ? 0 : t)
      g.restore()
    }
    put('glass')
    g.save()
    dripper(t)
    put('plate')
    // Coffee showing in the glass of the plate, once it runs.
    g.clip(PLATE, 'evenodd')
    g.globalAlpha = ease(s.drops / 6)
    STAINS.forEach(({ path, color }) => paint(path, color))
    g.restore()
    falling(t, pool, s.drops)
    dripper(t)
    put('mid')
    const stir = during(stirs, t)
    if (stir > 0) spoon(t, stir)
    if (running(t) > 0 || running(t - FALL_SEC) > 0) water(t, gate)
    put('paper')
    cone(t, s.cone + s.climb, s.top, still ? 0 : ease(s.climb / 0.15), s.drops)
    put('front')
  }

  /** The kettle glides in from off the screen, `away` to the left, tips to pour, circles, then tips back and leaves. */
  function kettle(t: number, away: number): Pose {
    const here = still
      ? most(pours, ({ on, off }) => (t >= on && t < off ? 1 : 0))
      : most(pours, ({ on, off }) => ease((t - on + 2.5) / 1.9) * (1 - ease((t - off - 0.5) / 1.7)))
    const tipped = still ? 1 : most(pours, ({ on, off }) => ease((t - on + 1.25) / 1.25) * (1 - ease((t - off + 0.05) / 1)))
    const at = still ? { x: 0, y: 0 } : hand(pours, t), up = 1 - tipped
    return {
      x: at.x * RIGHT - (1 - here) * away - up * 70,
      y: at.y * BACK - up * 95 - Math.sin(Math.PI * here) * 40,
      deg: 5 * at.x - CARRY_DEG * up,
      scale: 1 - at.y / 12.3, // a touch larger when it swings towards you
    }
  }

  return { draw, kettle }
}
