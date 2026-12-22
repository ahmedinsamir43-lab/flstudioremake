import { useSyncExternalStore } from 'react'
import type { TransportState } from '../audio/engine'
import { engine } from './services'

/** Reads the engine's transport state. Re-renders only when the picked part changes. */
export function useTransport<T extends string | boolean>(pick: (state: TransportState) => T): T {
  return useSyncExternalStore(engine.subscribe, () => pick(engine.getState()))
}

const compact = matchMedia('(width < 60rem)')
const watchCompact = (listener: () => void) => {
  compact.addEventListener('change', listener)
  return () => compact.removeEventListener('change', listener)
}

/** Too narrow for the library beside the editor. The same limit as the `max-wide:` variant. */
export const useCompact = () => useSyncExternalStore(watchCompact, () => compact.matches)
