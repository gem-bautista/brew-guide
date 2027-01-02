import { afterEach, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_RECIPES } from '../data/builtInRecipes'
import { RESUME_WINDOW_MS } from '../domain/session'
import { loadActiveSession, saveActiveSession } from './activeSession'

describe('the brew left running', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is given back only while it can still be resumed', () => {
    const disk = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) })
    const startedAgo = (ms: number) => ({ recipe: BUILT_IN_RECIPES[0]!, session: { startedAtMs: Date.now() - ms, pausedTotalMs: 0, skippedSec: 0 } })
    const recent = startedAgo(RESUME_WINDOW_MS - 60_000)
    saveActiveSession(recent)
    expect(loadActiveSession()).toEqual(recent)
    saveActiveSession(startedAgo(RESUME_WINDOW_MS + 60_000))
    expect(loadActiveSession()).toBeNull()
  })

  it('is given back for as long as a long brew runs, and no longer', () => {
    const disk = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) })
    const MIN = 60_000
    const left = (ago: number, pausedAgo?: number) => {
      const now = Date.now()
      saveActiveSession({
        recipe: { ...BUILT_IN_RECIPES[0]!, totalSec: 20 * 60 },
        session: { startedAtMs: now - ago, pausedTotalMs: 0, skippedSec: 0, ...(pausedAgo !== undefined && { pausedAtMs: now - pausedAgo }) },
      })
      return loadActiveSession() !== null
    }
    expect(left(15 * MIN), 'running, 15 of 20 minutes in').toBe(true)
    expect(left(21 * MIN), 'over').toBe(false)
    expect(left(15 * MIN, 2 * MIN), 'paused 2 minutes ago').toBe(true)
    expect(left(24 * 60 * MIN, 23 * 60 * MIN), 'paused and forgotten since yesterday').toBe(false)
  })
})
