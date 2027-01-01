import { clamp, ease, FALL_SEC, type Span, type V60Flow } from '../domain/v60Flow'
import SCENE from './v60Scene.json'

/*
 * Draws the V60 brewing scene from pictures rendered in Blender. The models,
 * the render script and a standalone test page are in art/brew-scene. Every
 * frame is a function of the brew clock, so pausing and skipping just work.
 *
 * Positions are in a 1280 x 1600 frame; SCALE is the size the pictures and the
 * canvas are stored at, and it keeps every picture on whole pixels.
 */
const W = 1280
const H = 1600
const SCALE = 0.7
/** Extra room left and above the frame, for the kettle's swing. */
const BLEED = { x: 160, y: 80 }

const mix = (a: number, b: number, t: number) => a + (b - a) * t

interface Box { x: number; y: number; w: number; h: number }
type Pic = HTMLImageElement
export interface Pics { empty: Pic; clean: Pic; kettle: Pic; rim: Pic; brewer: Pic[]; pour: Pic[]; thread: Pic[] }

export function loadPics(theme: 'dark' | 'light'): Promise<Pics> {
  const one = (name: string) => new Promise<Pic>((ok, fail) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => fail(new Error(`Could not load the ${name} picture`))
    img.src = `${import.meta.env.BASE_URL}brew-scene/${theme}/${name}.webp`
  })
  const many = (name: string, n: number) => Promise.all(Array.from({ length: n }, (_, k) => one(`${name}-${String(k).padStart(2, '0')}`)))
  return Promise.all([one('empty'), one('clean'), one('kettle'), one('rim'), many('brewer', SCENE.n), many('pour', 16), many('thread', 12)])
    .then(([empty, clean, kettle, rim, brewer, pour, thread]) => ({ empty, clean, kettle, rim, brewer, pour, thread }))
}

const box = ([l, t, r, b]: number[]): Box => ({ x: l! * W, y: t! * H, w: (r! - l!) * W, h: (b! - t!) * H })
const BREWER = box(SCENE.box.brewer)
const KETTLE = box(SCENE.box.kettle)
const POUR = box(SCENE.box.pour)
const RIM = box(SCENE.box.rim)
const THREAD = box(SCENE.box.thread)
/** Where the moving jet, and the stirring spoon, can reach. */
const JET_BOX = { x: POUR.x - 90, y: POUR.y - 30, w: POUR.w + 180, h: POUR.h + 30 }
const SPOON_BOX = { x: 740, y: 140, w: 440, h: 680 }
/** The cone's neck, from the top of BREWER: above it the cone's level shows, below it the Server's. */
const NECK = Math.round((SCENE.neck * H - BREWER.y) * SCALE) / SCALE
const FOOT = SCENE.foot * H
const TIP = { x: SCENE.tip[0]! * W, y: SCENE.tip[1]! * H }
/** One model unit to the right, and one away from the viewer, on the page. */
const RIGHT = SCENE.right * W
const BACK = SCENE.back * H
/** The falling water: height on the page, and seconds since it left the spout. */
const JET = SCENE.jet.map(([y, s]) => [y! * H, s!] as const)

/** The Server's first `FILM` of coffee fades in over the empty one; then the level rises to `FULL`. */
const FILM = 0.06
const FULL = 0.78

const CIRCLE = 0.2 // radius of the pour, about half the width of the coffee
const LAP_SEC = 2.5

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
const most = (spans: readonly Span[], f: (s: Span) => number) => spans.reduce((m, s) => Math.max(m, f(s)), 0)
const during = (spans: readonly Span[], t: number) => most(spans, ({ on, off }) => ease((t - on) / 0.6) * (1 - ease((t - off + 0.6) / 0.6)))

function layer(b: Box) {
  const c = document.createElement('canvas')
  c.width = Math.round(b.w * SCALE)
  c.height = Math.round(b.h * SCALE)
  const ctx = c.getContext('2d')!
  ctx.scale(SCALE, SCALE)
  return ctx
}

/** An ellipse of the liquid at level `f`: centre and radii. */
function surface(which: 'cone' | 'carafe', f: number) {
  const k = clamp(f) * (SCENE.n - 1), i = Math.min(SCENE.n - 2, Math.floor(k))
  const a = SCENE.levels[i]![which], b = SCENE.levels[i + 1]![which]
  const at = (j: number) => mix(a[j]!, b[j]!, k - i)
  return { x: at(0) * W, y: at(1) * H, rx: at(2) * W, ry: at(3) * H }
}

/** Seconds since the water at this height left the spout. */
function fallenFor(y: number) {
  let i = 1
  while (i < JET.length - 1 && JET[i]![0] < y) i++
  const [y0, s0] = JET[i - 1]!, [y1, s1] = JET[i]!
  return y1 > y0 ? Math.max(0, mix(s0, s1, (y - y0) / (y1 - y0))) : 0
}

/**
 * `still` is for reduced motion: levels follow the clock, and nothing else moves.
 */
export function createPainter(canvas: HTMLCanvasElement, pics: Pics, flow: V60Flow, still: boolean) {
  canvas.width = (W + BLEED.x) * SCALE
  canvas.height = (H + BLEED.y) * SCALE
  const g = canvas.getContext('2d')!
  const brewer = layer(BREWER), paper = layer(BREWER), mask = layer(BREWER), jet = layer(JET_BOX), spoonLayer = layer(SPOON_BOX)
  const { pours, swirls, stirs } = flow
  const start = pours[0]?.on ?? Infinity

  /** How freely water runs: it swells at the start of a Pour and dies away at the end. */
  const running = (t: number) => most(pours, ({ on, off }) => ease((t - on) / 0.45) * (1 - ease((t - off + 0.35) / 0.35)))

  /** Adds part of a picture at `alpha`. Adding makes an exact cross-fade, even through glass. */
  function add(pic: Pic, alpha: number, y: number, h: number) {
    if (alpha <= 0) return
    const s = pic.height / BREWER.h
    brewer.globalCompositeOperation = 'lighter'
    brewer.globalAlpha = alpha
    brewer.drawImage(pic, 0, y * s, pic.width, h * s, 0, y, BREWER.w, h)
    brewer.globalAlpha = 1
    brewer.globalCompositeOperation = 'source-over'
  }
  function addLevel(f: number, alpha: number, y: number, h: number) {
    const k = clamp(f) * (SCENE.n - 1), i = Math.min(SCENE.n - 2, Math.floor(k))
    add(pics.brewer[i]!, alpha * (1 - k + i), y, h)
    add(pics.brewer[i + 1]!, alpha * (k - i), y, h)
  }

  /**
   * Clean paper above the highest point the water has reached, feathered along the waterline, and a mask of
   * the same shape. Redrawn only when that point moves, since the feather is the slowest thing here.
   */
  let drawnTop = -1
  function cleanPaper(top: number) {
    if (Math.abs(drawnTop - top) < 0.001) return
    drawnTop = top
    const e = surface('cone', top), FEATHER = 26
    for (const c of [paper, mask]) {
      c.globalCompositeOperation = 'copy'
      if (c === paper) c.drawImage(pics.clean, 0, 0, BREWER.w, BREWER.h)
      else {
        c.fillStyle = '#000'
        c.fillRect(0, 0, BREWER.w, BREWER.h)
      }
      c.globalCompositeOperation = 'destination-out'
      const strip = 2 / SCALE
      for (let x = 0; x < BREWER.w; x += strip) {
        const u = Math.max(-1, Math.min(1, (x + BREWER.x - e.x) / e.rx))
        const y = e.y - BREWER.y + e.ry * Math.sqrt(1 - u * u) - 4
        const fade = c.createLinearGradient(0, y - FEATHER, 0, y)
        fade.addColorStop(0, 'rgb(0 0 0 / 0)')
        fade.addColorStop(1, '#000')
        c.fillStyle = fade
        c.fillRect(x, y - FEATHER, strip, BREWER.h)
      }
    }
  }

  /** Hides what is behind the near side of the paper. */
  function behindRim(c: CanvasRenderingContext2D, b: Box) {
    c.globalCompositeOperation = 'destination-out'
    c.drawImage(pics.rim, RIM.x - b.x, RIM.y - b.y, RIM.w, RIM.h)
    c.globalCompositeOperation = 'source-over'
  }

  /**
   * The jet, strip by strip. Each strip left the spout a moment ago, where the kettle was then, so the
   * water trails the spout's circle; and it carries the flow of that moment.
   */
  function water(t: number) {
    const pic = pics.pour[Math.floor(t * 50) % pics.pour.length]!, s = pic.height / POUR.h, ROW = 3 / SCALE
    jet.clearRect(0, 0, JET_BOX.w, JET_BOX.h)
    for (let y = JET_BOX.y; y < JET_BOX.y + JET_BOX.h; y += ROW) {
      const s0 = still ? 0 : fallenFor(y - hand(pours, t).y * BACK)
      const then = still ? { x: 0, y: 0 } : hand(pours, t - s0)
      const from = y - then.y * BACK, strength = running(t - s0)
      if (strength <= 0.02 || from < POUR.y || from + ROW > POUR.y + POUR.h) continue
      const k = mix(0.35, 1, strength) // a weak jet falls closer to the spout, and is thinner
      jet.globalAlpha = clamp(strength * 3)
      jet.drawImage(pic, 0, (from - POUR.y) * s, pic.width, ROW * s,
        TIP.x + then.x * RIGHT + (POUR.x - TIP.x) * k - JET_BOX.x, y - JET_BOX.y, POUR.w * k, ROW)
    }
    jet.globalAlpha = 1
    behindRim(jet, JET_BOX)
    g.drawImage(jet.canvas, JET_BOX.x, JET_BOX.y, JET_BOX.w, JET_BOX.h)
  }

  function spoon(t: number, here: number) {
    const a = still ? 0 : t * 5, c = spoonLayer
    const x0 = 925 + 55 * Math.cos(a) - SPOON_BOX.x, y0 = 775 + 12 * Math.sin(a) - SPOON_BOX.y
    const x1 = 1045 + 18 * Math.cos(a) - SPOON_BOX.x, y1 = 330 + 5 * Math.sin(a) - SPOON_BOX.y
    c.clearRect(0, 0, SPOON_BOX.w, SPOON_BOX.h)
    // Shaded across its width.
    const long = Math.hypot(x1 - x0, y1 - y0), nx = (7 * (y0 - y1)) / long, ny = (7 * (x1 - x0)) / long
    const metal = c.createLinearGradient(x0 - nx, y0 - ny, x0 + nx, y0 + ny)
    for (const [at, color] of [[0, '#55585c'], [0.35, '#e9ebed'], [0.55, '#a4a8ac'], [1, '#3b3d40']] as const) metal.addColorStop(at, color)
    c.strokeStyle = metal
    c.lineCap = 'round'
    c.lineWidth = 13
    c.beginPath()
    c.moveTo(x0, y0)
    c.lineTo(x1, y1)
    c.stroke()
    behindRim(c, SPOON_BOX)
    g.globalAlpha = here
    g.drawImage(c.canvas, SPOON_BOX.x, SPOON_BOX.y - (1 - here) * 60, SPOON_BOX.w, SPOON_BOX.h)
    g.globalAlpha = 1
  }

  function ripple(e: ReturnType<typeof surface>, age: number, strength: number) {
    const r = 10 + age * 105
    g.globalAlpha = strength * (1 - age) ** 2
    g.beginPath()
    g.ellipse(e.x, e.y, r, (r * e.ry) / e.rx, 0, 0, 7)
    g.stroke()
  }

  /** Coffee falling into the Server: a thread while it runs fast, then single drops. */
  function falling(t: number, pool: ReturnType<typeof surface>, rate: number, drops: number) {
    const thick = clamp((rate - 0.5) / 1.8), LAND = 0.24
    g.strokeStyle = '#d98a3c'
    g.lineWidth = 2.5
    if (thick > 0) {
      const pic = pics.thread[still ? 0 : Math.floor(t * 30) % pics.thread.length]!
      g.save()
      g.beginPath()
      g.rect(THREAD.x, FOOT, THREAD.w, pool.y - FOOT)
      g.clip()
      g.globalAlpha = clamp(thick * 5)
      g.translate(pool.x, 0)
      g.scale(mix(0.45, 1, thick), 1)
      g.drawImage(pic, THREAD.x - pool.x, THREAD.y, THREAD.w, THREAD.h)
      g.restore()
      if (!still) for (let i = 0; i < 3; i++) ripple(pool, (t / 1.1 + i / 3) % 1, 0.34 * clamp(thick * 3))
    }
    const solo = clamp(1 - thick * 5), n = Math.floor(drops)
    for (let i = 0; !still && i < 10 && n - i > 0; i++) {
      const age = t - flow.dropTime(n - i)
      if (age < LAND) {
        const q = Math.max(0, age / LAND), y = mix(FOOT, pool.y, q * q)
        g.globalAlpha = solo
        g.fillStyle = '#8a4310'
        g.beginPath()
        g.ellipse(pool.x, y, 5, 6 + 6 * q, 0, 0, 7)
        g.fill()
        g.fillStyle = '#f0b070'
        g.beginPath()
        g.ellipse(pool.x - 1.6, y - 2, 1.3, 2.6, 0, 0, 7)
        g.fill()
      } else if (age < LAND + 1) ripple(pool, age - LAND, 0.55 * solo)
    }
    g.globalAlpha = 1
  }

  /** The kettle glides in level, tips to pour, circles, then tips back before it leaves. */
  function kettle(t: number) {
    const here = still
      ? most(pours, ({ on, off }) => (t >= on && t < off ? 1 : 0))
      : most(pours, ({ on, off }) => ease((t - on + 2.1) / 1.3) * (1 - ease((t - off - 0.75) / 1.3)))
    if (here <= 0) return
    const tipped = still ? 1 : most(pours, ({ on, off }) => ease((t - on + 1.2) / 1.15) * (1 - ease((t - off + 0.05) / 0.9)))
    const at = still ? { x: 0, y: 0 } : hand(pours, t)
    const near = 1 - at.y / 12.3 // a touch larger when it swings towards you
    g.save()
    g.globalAlpha = clamp(here * 2.2)
    g.translate(TIP.x + at.x * RIGHT - (1 - here) * 60 + (1 - tipped) * 50, TIP.y + at.y * BACK - (1 - here) * 60 - (1 - tipped) * 30)
    g.rotate(((-13 * (1 - tipped) + 5 * at.x) * Math.PI) / 180)
    g.scale(near, near)
    g.drawImage(pics.kettle, KETTLE.x - TIP.x, KETTLE.y - TIP.y, KETTLE.w, KETTLE.h)
    g.restore()
  }

  function draw(t: number) {
    const s = flow.at(t), h = BREWER.h
    g.setTransform(SCALE, 0, 0, SCALE, BLEED.x * SCALE, BLEED.y * SCALE)
    g.clearRect(-BLEED.x, -BLEED.y, W + BLEED.x, H + BLEED.y)

    // The cone follows one level and the Server another, joined at the cone's neck.
    const wet = ease((t - start - FALL_SEC) / 1.2), film = clamp(s.server / FILM)
    const level = FULL * clamp((s.server - FILM) / (1 - FILM))
    brewer.clearRect(0, 0, BREWER.w, h)
    brewer.save()
    brewer.beginPath()
    brewer.rect(0, 0, BREWER.w, NECK)
    brewer.clip()
    if (wet > 0) {
      addLevel(s.cone, 1, 0, NECK)
      // Where the clean paper is opaque it must replace the stained one, so cut that part out first.
      cleanPaper(s.top)
      brewer.globalCompositeOperation = 'destination-out'
      brewer.drawImage(mask.canvas, 0, 0, BREWER.w, h)
      brewer.globalCompositeOperation = 'lighter'
      brewer.drawImage(paper.canvas, 0, 0, BREWER.w, h)
      brewer.globalCompositeOperation = 'destination-in'
      brewer.fillStyle = `rgb(0 0 0 / ${wet})`
      brewer.fillRect(0, 0, BREWER.w, NECK)
    }
    add(pics.empty, 1 - wet, 0, NECK)
    brewer.restore()
    add(pics.empty, 1 - film, NECK, h - NECK)
    addLevel(level, film, NECK, h - NECK)

    // A Swirl moves the V60 and its Server together in small circles.
    const swirl = still ? 0 : during(swirls, t), turn = t * 7
    g.save()
    g.translate(swirl * 11 * Math.cos(turn), swirl * 4 * Math.sin(turn))
    g.drawImage(brewer.canvas, BREWER.x, BREWER.y, BREWER.w, h)
    falling(t, surface('carafe', level), s.flow, s.drops)
    g.restore()

    const stir = during(stirs, t)
    if (stir > 0) spoon(t, stir)
    kettle(t)
    if (running(t) > 0 || running(t - FALL_SEC) > 0) water(t)
  }

  return draw
}
