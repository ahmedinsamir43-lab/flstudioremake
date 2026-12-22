import { useSyncExternalStore } from 'react'
import type { TransportState } from '../audio/engine'
import { engine } from './services'

/** Reads the engine's transport state. Re-renders only when the picked part changes. */
export function useTransport<T extends string | boolean>(pick: (state: TransportState) => T): T {
  return useSyncExternalStore(engine.subscribe, () => pick(engine.getState()))
}

const watchers = (query: string) => {
  const list = matchMedia(query)
  const watch = (listener: () => void) => {
    list.addEventListener('change', listener)
    return () => list.removeEventListener('change', listener)
  }
  return () => useSyncExternalStore(watch, () => list.matches)
}

/** Too narrow for the library beside the editor. The same limit as the `max-wide:` variant. */
export const useCompact = watchers('(width < 60rem)')
/** A phone. The same limit as the `max-md:` variant. */
export const usePhone = watchers('(width < 48rem)')
