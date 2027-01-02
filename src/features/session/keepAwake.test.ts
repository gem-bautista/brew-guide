import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepAwake } from './keepAwake'

describe('keepAwake', () => {
  let held: number
  let show: (on: boolean) => void
  /** Answers the lock requests so far; until then they are still on their way. */
  let answer: () => Promise<void>

  beforeEach(() => {
    held = 0
    let visible = true
    let waiting: (() => void)[] = []
    const locks: { release: () => Promise<void> }[] = []
    const heard = new Set<() => void>()
    vi.stubGlobal('navigator', { wakeLock: { request: () => new Promise((got) => waiting.push(() => {
      const lock = { released: false, release: async () => { if (!lock.released) { lock.released = true; held-- } } }
      held++
      locks.push(lock)
      got(lock)
    })) } })
    vi.stubGlobal('document', {
      get visibilityState() { return visible ? 'visible' : 'hidden' },
      addEventListener: (_: string, f: () => void) => heard.add(f),
      removeEventListener: (_: string, f: () => void) => heard.delete(f),
    })
    show = (on) => {
      visible = on
      if (!on) locks.forEach((l) => void l.release())
      heard.forEach((f) => f())
    }
    answer = async () => {
      waiting.splice(0).forEach((f) => f())
      waiting = []
      await new Promise((done) => setTimeout(done))
    }
  })
  afterEach(() => vi.unstubAllGlobals())

  it('takes the lock back after the page was hidden, and lets go at the end', async () => {
    const stop = keepAwake()
    await answer()
    show(false)
    expect(held).toBe(0)
    show(true)
    await answer()
    expect(held).toBe(1)
    stop()
    expect(held).toBe(0)
    show(true)
    await answer()
    expect(held).toBe(0)
  })
  it('lets go of a lock that arrives after the brew ended', async () => {
    keepAwake()()
    await answer()
    expect(held).toBe(0)
  })
  it('never holds two', async () => {
    const stop = keepAwake()
    show(true)
    await answer()
    expect(held).toBe(1)
    stop()
    expect(held).toBe(0)
  })
  it('does nothing where the browser has no wake lock', () => {
    vi.stubGlobal('navigator', {})
    expect(() => keepAwake()()).not.toThrow()
  })
})
