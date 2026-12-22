import { useEffect, useEffectEvent } from 'react'
import { engine } from '../../app/services'

/** Calls back with every picture that the screen shows, as long as something is heard. */
export function useFrames(draw: () => void): void {
  const onFrame = useEffectEvent(draw)
  useEffect(() => engine.onFrame(() => onFrame()), [])
}
