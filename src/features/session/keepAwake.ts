/**
 * Keeps the screen on until the returned function is called. A browser drops the lock whenever the page is
 * hidden and never gives it back, so this asks again each time the page returns to the front.
 */
export function keepAwake(): () => void {
  if (!('wakeLock' in navigator)) return () => {}
  let lock: WakeLockSentinel | undefined
  let over = false
  const request = async () => {
    if (document.visibilityState !== 'visible') return
    try {
      const got = await navigator.wakeLock.request('screen')
      // It can arrive after the brew ended, or after another one did: holding it would keep the screen on for good.
      if (over || (lock && !lock.released)) await got.release()
      else lock = got
    } catch {
      /* refused, such as on low battery: the brew runs on without it */
    }
  }
  void request()
  document.addEventListener('visibilitychange', request)
  return () => {
    over = true
    document.removeEventListener('visibilitychange', request)
    lock?.release().catch(() => {})
  }
}
