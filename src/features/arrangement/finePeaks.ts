import { useSyncExternalStore } from 'react'
import { engine } from '../../app/services'
import { peaksOfBuffer } from '../../audio/decode'
import { findSound } from '../../library/catalog'
import { peaksOf } from '../../library/peaks'

/**
 * The library draws every sound with a few hundred columns. That is plenty for
 * a drum hit, but in a whole song every column would be a bar wide.
 */
const COLUMNS_PER_SECOND = 40
const COLUMNS_MAX = 6000
const LONG = 6

const fine = new Map<string, readonly number[]>()
const asked = new Set<string>()
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const NONE: readonly number[] = [0, 0]

function peaksFor(soundId: string, seconds: number): readonly number[] {
  const known = fine.get(soundId)
  if (known) return known
  const sound = findSound(soundId)
  if (!sound) return NONE
  if (seconds > LONG && !asked.has(soundId)) {
    asked.add(soundId)
    engine.bufferOf(soundId).then(
      (buffer) => {
        const columns = Math.min(COLUMNS_MAX, Math.ceil(buffer.duration * COLUMNS_PER_SECOND))
        fine.set(soundId, peaksOfBuffer(buffer, columns))
        for (const listener of listeners) listener()
      },
      (error: unknown) => {
        // The coarse outline stays. That the sound is missing is reported when it should play.
        console.error('Could not draw a recording', error)
      },
    )
  }
  return peaksOf(sound)
}

export const useFinePeaks = (soundId: string | null, seconds: number): readonly number[] =>
  useSyncExternalStore(subscribe, () => (soundId === null ? NONE : peaksFor(soundId, seconds)))
