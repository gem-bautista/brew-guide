import { clamp, ease } from '../domain/v60Flow'

/*
 * The ice of an Iced V60: cubes standing in a ring on the floor of the Server,
 * so that the coffee falls between them. They float once it is deep enough, and
 * melt with the coffee that has reached them. Worked out in three dimensions,
 * in units of the poster's frame: right, away from the viewer, up.
 */
type V3 = readonly [number, number, number]
type P = readonly [number, number]

/** How far one unit away and one unit up move a point up the page: the poster is seen from a little above. */
const AWAY = 0.36
const UP = 0.93

const SIZE = 106
const CUBE_G = 20
/** Share of the ice that has melted by the end. It needn't all melt. */
const MELTS = 0.62
/** Share of a floating cube that stands out of the coffee: more than real ice, so that it can be seen. */
const AFLOAT = 0.34

/** Where each cube stands: angle and distance from the middle, its turn, its lean, its size, and how far up the others hold it, as a share of a cube. */
const CUBES = [
  { a: 3.78, r: 122, turn: 0.22, lean: 0.04, size: 1.04, high: 0 },
  { a: 1.98, r: 98, turn: 0.62, lean: -0.05, size: 0.96, high: 0 },
  { a: 5.62, r: 120, turn: 0.95, lean: 0.03, size: 0.94, high: 0 },
  { a: 0.66, r: 106, turn: 0.4, lean: -0.42, size: 1, high: 0.42 },
  { a: 2.9, r: 112, turn: 1.1, lean: 0.3, size: 0.9, high: 0.86 },
  { a: 1.3, r: 80, turn: 0.1, lean: 0.2, size: 0.92, high: 1.04 },
]
const CORNERS: V3[] = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
const FACES = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]] as const // the one below is never seen

const INKS = {
  light: { line: '#0A0E12', top: '#F1F6F0', lit: '#BDD2D0', shade: '#7E9E9F', edge: '#FFFFFF', far: '#FFFFFF', glint: '#FFFFFF', crack: '#7E9E9F', clear: 0.8, under: 0.14 },
  dark: { line: '#0A0E12', top: '#D3E4DE', lit: '#86A9A6', shade: '#4A6B6C', edge: '#E4E6D6', far: '#D3E4DE', glint: '#F6F1E0', crack: '#6F918E', clear: 0.68, under: 0.3 },
}

/** What is left of a flat shape above height `z`. */
const above = (pts: readonly V3[], z: number): V3[] => pts.flatMap((p, i) => {
  const q = pts[(i + 1) % pts.length]!, k = (z - p[2]) / (q[2] - p[2])
  const cut: V3[] = p[2] >= z === q[2] >= z ? [] : [[p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, z]]
  return p[2] >= z ? [p, ...cut] : cut
})

function hull(pts: readonly P[]): P[] {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: readonly P[]) => {
    const o: P[] = []
    for (const p of list) {
      while (o.length > 1) {
        const [ax, ay] = o[o.length - 2]!, [bx, by] = o[o.length - 1]!
        if ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax) > 0) break
        o.pop()
      }
      o.push(p)
    }
    return o.slice(0, -1)
  }
  return [...half(s), ...half(s.reverse())]
}

/** A closed shape with its corners rounded off. */
function rounded(pts: readonly P[], r: number) {
  const path = new Path2D(), n = pts.length
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i]!, [bx, by] = pts[(i + 1) % n]!, [cx, cy] = pts[(i + 2) % n]!
    if (i === 0) path.moveTo((ax + bx) / 2, (ay + by) / 2)
    path.arcTo(bx, by, (bx + cx) / 2, (by + cy) / 2, Math.min(r, Math.hypot(ax - bx, ay - by) / 2, Math.hypot(cx - bx, cy - by) / 2))
  }
  path.closePath()
  return path
}

/** Every cube at one moment: `depth` is how high the coffee stands, `melt` the share of the finished brew that has reached the ice. `t` only makes it bob and drift. */
export function placeIce(iceG: number, depth: number, melt: number, t: number) {
  const left = Math.cbrt(1 - MELTS * clamp(melt))
  return CUBES.slice(0, Math.max(1, Math.round(iceG / CUBE_G))).map((c, i) => {
    const size = SIZE * c.size * left, low = depth - size * (1 - AFLOAT), afloat = ease(low / 26 + 0.5)
    const bob = afloat * 2.6 * Math.sin(t * 1.3 + i * 2.1), turn = c.turn + afloat * 0.16 * Math.sin(t * 0.23 + i * 1.7)
    const a = c.a + afloat * 0.07 * Math.sin(t * 0.31 + i * 2.6), lean = c.lean * (1 - 0.75 * afloat) + afloat * 0.05 * Math.sin(t * 0.9 + i)
    // A cube that the others hold up comes down as they float apart.
    const z = Math.max(0, low + bob, c.high * SIZE * left * (1 - afloat)) + size / 2
    return { size, turn, lean, at: [c.r * Math.cos(a), c.r * Math.sin(a), z] as V3 }
  })
}

/** Draws the ice standing on a floor whose middle is at `floor`; `surfaceY` is the height of the coffee on the page. */
export function createIce(g: CanvasRenderingContext2D, iceG: number, floor: { x: number; y: number }, dark: boolean) {
  const ink = dark ? INKS.dark : INKS.light
  const page = ([x, y, z]: V3): P => [floor.x + x, floor.y - AWAY * y - UP * z]

  return (surfaceY: number, melt: number, t: number) => {
    const depth = Math.max(0, (floor.y - surfaceY) / UP)
    // The furthest first, so that nearer cubes cover it.
    for (const c of placeIce(iceG, depth, melt, t).sort((a, b) => b.at[1] - a.at[1])) cube(c, depth)
  }

  function cube({ size, turn, lean, at }: { size: number; turn: number; lean: number; at: V3 }, depth: number) {
    const [ct, st, cl, sl] = [Math.cos(turn), Math.sin(turn), Math.cos(lean), Math.sin(lean)], h = size / 2
    const turned = ([x, y, z]: V3): V3 => {
      const u = x * ct - y * st, v = x * st + y * ct
      return [u * cl - z * sl, v, u * sl + z * cl]
    }
    const corners = CORNERS.map((c): V3 => {
      const [x, y, z] = turned(c)
      return [at[0] + x * h, at[1] + y * h, at[2] + z * h]
    })
    const r = size * (0.13 + 0.16 * (1 - size / SIZE))
    const faces = FACES.flatMap((f) => {
      const pts = f.map((i) => corners[i]!), n = [0, 1, 2].map((k) => (pts[0]![k]! + pts[2]![k]!) / 2 - at[k]!) as unknown as V3
      return n[2] * AWAY - n[1] * UP > 0 ? [{ pts, color: f === FACES[4] ? ink.top : n[0] < 0 ? ink.lit : ink.shade }] : []
    })
    const whole = rounded(hull(corners.map(page)), r)
    if (depth > 0) {
      // What is under the coffee only shows faintly.
      g.globalAlpha = ink.under
      g.fillStyle = ink.top
      g.fill(whole)
      g.globalAlpha = 1
    }
    const dry = faces.map(({ pts, color }) => ({ pts: above(pts, depth), all: pts, color })).filter(({ pts }) => pts.length > 2)
    if (!dry.length) return
    const shape = rounded(hull(dry.flatMap(({ pts }) => pts.map(page))), r)
    g.lineJoin = g.lineCap = 'round'
    // The pen leans on the side away from the light.
    g.save()
    g.translate(1.2, 1.4)
    g.strokeStyle = ink.line
    g.lineWidth = 6
    g.stroke(shape)
    g.restore()
    g.save()
    g.clip(shape)
    // Clear ice: what is behind it shows through, and so does its own far corner.
    const through = (color: string, share: number, path: Path2D) => {
      g.globalAlpha = share
      g.fillStyle = color
      g.fill(path)
      g.globalAlpha = 1
    }
    for (const { pts, color } of dry) {
      const face = rounded(pts.map(page), r * 0.3)
      through(color, ink.clear, face)
      g.strokeStyle = ink.edge
      g.lineWidth = 2.4
      g.stroke(face)
    }
    for (const { all, color } of dry) {
      const spot = (u: number, v: number) => {
        const [a, b, c, d] = all as [V3, V3, V3, V3], k = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v]
        return page([0, 1, 2].map((i) => a[i]! * k[0]! + b[i]! * k[1]! + c[i]! * k[2]! + d[i]! * k[3]!) as unknown as V3)
      }
      const pen = (color: string, width: number, ...pts: P[]) => {
        g.strokeStyle = color
        g.lineWidth = width
        g.beginPath()
        pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)))
        g.stroke()
      }
      if (color === ink.top) {
        pen(ink.crack, 2, spot(0.3, 0.62), spot(0.5, 0.5), spot(0.56, 0.32))
        pen(ink.crack, 1.6, spot(0.5, 0.5), spot(0.7, 0.6))
      } else {
        const x = color === ink.lit ? 0.2 : 0.78
        g.globalAlpha = 0.45
        pen(ink.far, 1.8, spot(0.08, 0.3), spot(0.55, 0.36), spot(0.92, 0.28))
        pen(ink.far, 1.8, spot(0.55, 0.36), spot(0.52, 0.92))
        g.globalAlpha = 1
        pen(ink.glint, 5, spot(x, 0.84), spot(x, 0.42))
        pen(ink.glint, 3, spot(x, 0.28), spot(x, 0.22))
      }
    }
    g.restore()
    g.strokeStyle = ink.line
    g.lineWidth = 2
    g.stroke(shape)
  }
}
