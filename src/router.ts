import { useEffect, useState } from 'react'

export type Route =
  | { name: 'library' }
  | { name: 'recipe'; id: string }
  | { name: 'new' }
  | { name: 'duplicate'; id: string }
  | { name: 'edit'; id: string }

function parse(hash: string): Route {
  if (hash === '#/new') return { name: 'new' }
  const m = /^#\/(recipe|duplicate|edit)\/(.+)$/.exec(hash)
  return m ? { name: m[1] as 'recipe' | 'duplicate' | 'edit', id: decodeURIComponent(m[2]!) } : { name: 'library' }
}

export function hrefFor(r: Route): string {
  if (r.name === 'library') return '#/'
  if (r.name === 'new') return '#/new'
  return `#/${r.name}/${encodeURIComponent(r.id)}`
}

export interface Visit {
  route: Route
  /** The screen before this one. */
  previous: Route | undefined
  /** The last Library or recipe page before the editor, which is where the editor goes back to. */
  openedFrom: Route
}

const isPage = (r: Route) => r.name === 'library' || r.name === 'recipe'

export function useRoute(): Visit {
  const [visit, setVisit] = useState<Visit>(() => ({ route: parse(window.location.hash), previous: undefined, openedFrom: { name: 'library' } }))
  useEffect(() => {
    const onChange = () => {
      const route = parse(window.location.hash)
      setVisit((v) => ({ route, previous: v.route, openedFrom: isPage(v.route) ? v.route : v.openedFrom }))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return visit
}

export function navigate(r: Route): void {
  window.location.hash = hrefFor(r)
}
