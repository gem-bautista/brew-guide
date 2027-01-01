import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Recipe } from '../domain/schema'
import { v60Flow } from '../domain/v60Flow'
import { createPainter, loadPics, type Pics } from './v60Painter'

/** A jump in the clock this long, such as Next step, fades instead of snapping. */
const JUMP_SEC = 0.5
const FADE_MS = 400

/**
 * The V60 brewing scene. `t` is the brew clock in seconds, below 0 during the
 * Count-in, when the kettle arrives. The clock only updates five times a
 * second, so between updates this runs on by itself. Decorative only. Shows
 * `fallback` if the pictures cannot be loaded.
 */
export function V60Scene({ recipe, t, running, still, theme, fallback }: {
  recipe: Recipe
  t: number
  running: boolean
  still: boolean
  theme: 'dark' | 'light'
  fallback: ReactNode
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ghost = useRef<HTMLCanvasElement>(null)
  const flow = useMemo(() => v60Flow(recipe), [recipe])
  const [pics, setPics] = useState<Pics | 'failed' | null>(null)
  const [draw, setDraw] = useState<((t: number) => void) | null>(null)
  /** What to add to the page's own clock to get the brew clock. */
  const offset = useRef(0)

  useEffect(() => {
    let current = true
    loadPics(theme).then((p) => current && setPics(p), () => current && setPics('failed'))
    return () => { current = false }
  }, [theme])

  useEffect(() => {
    if (!canvas.current || !pics || pics === 'failed') return
    const paint = createPainter(canvas.current, pics, flow, still)
    setDraw(() => paint)
  }, [pics, flow, still])

  // Small differences are only late updates; following them would make the motion shake.
  useEffect(() => {
    const now = performance.now() / 1000
    const gap = Math.abs(t - now - offset.current)
    if (gap <= 0.15) return
    offset.current = t - now
    const from = canvas.current, to = ghost.current
    if (!draw || !running || gap < JUMP_SEC || !from || !to) return
    to.width = from.width
    to.height = from.height
    to.getContext('2d')!.drawImage(from, 0, 0)
    to.animate([{ opacity: 1 }, { opacity: 0 }], FADE_MS)
  }, [t, running, draw])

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
  // The canvas reaches past the 4:5 frame, above and to the left, for the kettle's swing.
  const layer = 'absolute bottom-0 right-0 h-[105%] w-[112.5%] max-w-none'
  return (
    <div aria-hidden className={`relative mx-auto aspect-[4/5] h-full transition-opacity duration-300 ${draw ? '' : 'opacity-0'}`}>
      <div className="glow absolute left-[62%] top-[57%] aspect-square h-[90%] -translate-x-1/2 -translate-y-1/2 rounded-full" />
      <div className="absolute left-[72%] top-[89%] h-[9%] w-[54%] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(closest-side,var(--v60-shadow),transparent)]" />
      <canvas ref={canvas} className={layer} />
      <canvas ref={ghost} className={`${layer} opacity-0`} />
    </div>
  )
}
