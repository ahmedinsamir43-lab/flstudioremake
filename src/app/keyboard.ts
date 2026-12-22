import { create } from 'zustand'
import { findTrack } from '../core/commands'
import { snapToKey } from '../core/music'
import { findSound } from '../library/catalog'
import { useProject } from '../state/projectStore'
import { setRoll, useRoll } from '../state/rollStore'
import { updateSettings, useSettings } from '../state/settingsStore'
import { useView } from '../state/viewStore'
import { announce } from '../ui/hint'
import { pressTrack } from './playing'
import { notesFor, typeNotes } from './rollActions'
import { engine } from './services'

/**
 * The computer keyboard as a piano: two rows of letters, an octave and a third.
 * The strip below the piano roll shows the same keys, and a MIDI keyboard goes
 * the same way. In write mode every key also puts its note at the cursor.
 */

/** Keys from a C upwards, by position and not by what is printed on them. */
export const PIANO_KEYS = [
  'KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY',
  'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon',
] as const // prettier-ignore
export const OCTAVE_DOWN = 'KeyZ'
export const OCTAVE_UP = 'KeyX'
const OCTAVES = 3

/** The lowest key, a C. It lies below the pitch the sound was made for, so basses stay low. */
export function lowestKey(soundId: string, octave: number): number {
  const root = findSound(soundId)?.rootPitch ?? 60
  return Math.min(108, Math.max(0, (Math.floor(root / 12) + octave) * 12))
}

/** What a key plays on the selected track. With Stay in key on, a wrong note gives its neighbour. */
export function pitchOfKey(step: number): number | null {
  const { project, trackId } = useProject.getState()
  const track = project && findTrack(project, trackId)
  if (!track) return null
  const pitch = lowestKey(track.instrument.soundId, useRoll.getState().octave) + step
  const pitched = findSound(track.instrument.soundId)?.pitched
  return pitched && useView.getState().inKey ? snapToKey(pitch, project.key) : pitch
}

export function shiftOctave(by: 1 | -1): void {
  const octave = Math.min(OCTAVES, Math.max(-OCTAVES, useRoll.getState().octave + by))
  setRoll({ octave })
  const far = Math.abs(octave)
  announce(
    octave === 0
      ? 'Keys in their middle octave'
      : `Keys ${far} ${far === 1 ? 'octave' : 'octaves'} ${octave > 0 ? 'up' : 'down'}`,
  )
}

export function toggleStrip(): void {
  updateSettings({ keyStrip: !useSettings.getState().keyStrip })
}

export function setWriting(stepInput: boolean): void {
  updateSettings({ stepInput })
  announce(stepInput ? 'Keys write at the cursor' : 'Keys only play')
}

/** Whether a key leaves a note behind, apart from recording. */
const writes = () => {
  const { keyStrip, stepInput } = useSettings.getState()
  return useView.getState().view === 'keys' && keyStrip && stepInput
}

/** Presses a piano key of the selected track, and writes it if that is asked for. */
export function pressKey(
  trackId: string,
  pitches: readonly number[],
  velocity: number,
  now = performance.now(),
): () => void {
  const releases = pitches.map((pitch) => pressTrack(trackId, { pitch, velocity }))
  if (writes()) {
    const { status, recording } = engine.getState()
    if (status !== 'playing') releases.push(typeNotes(pitches, velocity, now))
    else if (!recording) announce('Press R to record while the beat plays, or stop it to write')
  }
  return () => releases.forEach((release) => release())
}

/** A letter or a key of the strip. With Triad or Seventh chosen it plays that chord. */
export function pressLetter(step: number, velocity: number, now?: number): (() => void) | null {
  const { project, trackId } = useProject.getState()
  const track = project && findTrack(project, trackId)
  const pitch = pitchOfKey(step)
  if (!track || pitch === null) return null
  const pitched = findSound(track.instrument.soundId)?.pitched
  return pressKey(track.id, pitched ? notesFor(pitch, project) : [pitch], velocity, now)
}

// What is printed on the keys

type Labels = Readonly<Record<string, string>>

const guess = (): Labels => {
  const plain = Object.fromEntries(
    [...PIANO_KEYS, OCTAVE_DOWN, OCTAVE_UP].map((code) => [code, code.replace('Key', '')]),
  )
  const language = typeof navigator === 'undefined' ? 'en' : navigator.language.slice(0, 2)
  if (language === 'de') return { ...plain, KeyY: 'Z', KeyZ: 'Y', Semicolon: 'Ö' }
  if (language === 'fr') return { ...plain, KeyA: 'Q', KeyW: 'Z', KeyZ: 'W', Semicolon: 'M' }
  return { ...plain, Semicolon: ';' }
}

/** Letters by key position. A guess by language, until the browser or a key press tells. */
export const useKeyLabels = create<Labels>()(guess)

/** Chrome and Edge know the layout, the others show it with the first press. */
export async function readLayout(): Promise<void> {
  const { keyboard } = navigator as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }
  try {
    const layout = await keyboard?.getLayoutMap?.()
    if (!layout) return
    const known = Object.keys(useKeyLabels.getState()).flatMap((code) => {
      const label = layout.get(code)
      return label ? [[code, label.toUpperCase()]] : []
    })
    useKeyLabels.setState(Object.fromEntries(known) as Labels)
  } catch {
    // Not allowed inside a frame. The guess is good enough.
  }
}

export function learnLabel(code: string, key: string): void {
  const labels = useKeyLabels.getState()
  const label = key.toUpperCase()
  if (key.length !== 1 || !(code in labels) || labels[code] === label) return
  // With Shift a letter key still prints its letter, but others print something else.
  if (!/\p{L}/u.test(label)) return
  useKeyLabels.setState({ [code]: label })
}
