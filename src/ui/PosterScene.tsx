import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Recipe } from '../domain/schema'
import { clamp, ease, v60Flow } from '../domain/v60Flow'
import { createPainter, KETTLE, loadPics, picUrl, VIEW, type Pics, type Pose, type Theme } from './posterPainter'

/** A jump in the clock this long, such as Next step, fades instead of snapping. */
const JUMP_SEC = 0.5
const FADE_MS = 400
/** After a jump the kettle swings over from wherever it was. */
const SWING_SEC = 0.7

const pct = (n: number, of: number) => `${(100 * n) / of}%`
const place = (b: { x: number; y: number; w: number; h: number }) => ({ left: pct(b.x, 1280), top: pct(b.y, 1600), width: pct(b.w, 1280), height: pct(b.h, 1600) })

/**
 * The V60 brewing scene as a retro poster, standing on a table that runs across
 * the screen (see `.poster-screen` in index.css). `t` is the brew clock in seconds, below 0 during the
 * Count-in, when the kettle arrives. The clock only updates five times a
 * second, so between updates this runs on by itself. Decorative only. Shows
 * `fallback` if the pictures cannot be loaded. Give it a `key` of the theme: the
 * pictures and the painter's inks have to change together.
 */
export function PosterScene({ recipe, t, running, still, theme, fallback }: {
  recipe: Recipe
  t: number
  running: boolean
  still: boolean
  theme: Theme
  fallback: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ghost = useRef<HTMLCanvasElement>(null)
  const kettle = useRef<HTMLImageElement>(null)
  const flow = useMemo(() => v60Flow(recipe), [recipe])
  const [pics, setPics] = useState<Pics | 'failed' | null>(null)
  const [draw, setDraw] = useState<((t: number) => void) | null>(null)
  /** What to add to the page's own clock to get the brew clock. */
  const offset = useRef(0)
  const pose = useRef<Pose | null>(null)
  const swing = useRef<{ from: Pose; at: number } | null>(null)

  useEffect(() => {
    let current = true
    loadPics(theme).then((p) => current && setPics(p), () => current && setPics('failed'))
    return () => { current = false }
  }, [theme])

  useEffect(() => {
    if (!canvas.current || !box.current || !pics || pics === 'failed') return
    const el = box.current, painter = createPainter(canvas.current, pics, flow, still, theme, recipe.iceG)
    let away = 0, last: number | undefined
    // How far the kettle goes to be off the left edge of the screen, whatever the screen.
    const measure = () => {
      const r = el.getBoundingClientRect()
      away = KETTLE.x + KETTLE.w + 60 + (r.left * 1600) / r.height
    }
    const frame = (now: number) => {
      if (!kettle.current) return // a last frame can come after the scene has left the page
      last = now
      const to = painter.kettle(now, away), s = swing.current
      const k = s ? ease((performance.now() / 1000 - s.at) / SWING_SEC) : 1
      if (k === 1) swing.current = null
      const at = (key: keyof Pose) => (s ? s.from[key] + (to[key] - s.from[key]) * k : to[key])
      const p = pose.current = { x: at('x'), y: at('y'), deg: at('deg'), scale: at('scale') }
      kettle.current.style.transform = `translate(${pct(p.x, KETTLE.w)},${pct(p.y, KETTLE.h)}) rotate(${p.deg}deg) scale(${p.scale})`
      painter.draw(now, clamp((k - 0.8) / 0.2))
    }
    measure()
    setDraw(() => frame)
    const size = new ResizeObserver(() => {
      measure()
      if (last !== undefined) frame(last)
    })
    size.observe(el)
    size.observe(document.documentElement)
    return () => size.disconnect()
  }, [pics, flow, still, theme, recipe.iceG])

  // Small differences are only late updates; following them would make the motion shake.
  useEffect(() => {
    const now = performance.now() / 1000
    const gap = Math.abs(t - now - offset.current)
    if (gap <= 0.15) return
    offset.current = t - now
    const from = canvas.current, to = ghost.current
    if (!draw || !running || gap < JUMP_SEC || !from || !to) return
    if (pose.current && !still) swing.current = { from: pose.current, at: now }
    to.width = from.width
    to.height = from.height
    to.getContext('2d')!.drawImage(from, 0, 0)
    to.animate([{ opacity: 1 }, { opacity: 0 }], FADE_MS)
  }, [t, running, draw, still])

  useEffect(() => {
    if (!draw || !running) return
    let frame = requestAnimationFrame(function next() {
      draw(performance.now() / 1000 + offset.current)
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [draw, running])

  useEffect(() => {
    if (draw && !running) draw(t)
  }, [draw, running, t])

  if (pics === 'failed') return fallback
  return (
    <div aria-hidden ref={box} className={`poster ${draw ? '' : 'loading'}`}>
      <div className="poster-table" />
      <div className="poster-shadow" />
      <canvas ref={canvas} style={place(VIEW)} />
      <canvas ref={ghost} style={{ ...place(VIEW), opacity: 0 }} />
      <img ref={kettle} src={picUrl('kettle', theme)} alt="" style={{ ...place(KETTLE), transformOrigin: `${pct(KETTLE.tip.x, KETTLE.w)} ${pct(KETTLE.tip.y, KETTLE.h)}` }} />
    </div>
  )
}
