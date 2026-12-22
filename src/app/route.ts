import { useSyncExternalStore } from 'react'

export type Route = { name: 'home' } | { name: 'project'; id: string }

function parse(hash: string): Route {
  const id = /^#\/project\/([\w-]+)$/.exec(hash)?.[1]
  return id ? { name: 'project', id } : { name: 'home' }
}

const subscribe = (listener: () => void) => {
  addEventListener('hashchange', listener)
  return () => removeEventListener('hashchange', listener)
}

/** Hash routes work from a file system, so the desktop build needs no server. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  return parse(hash)
}

export function navigate(route: Route): void {
  location.hash = route.name === 'home' ? '#/' : `#/project/${route.id}`
}
