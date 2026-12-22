import { create } from 'zustand'
import { findPattern, findTrack } from '../core/commands'
import { laneGrid, laneSwing } from '../core/grid'
import { createNote, putNotes } from '../core/notes'
import type { Note, Pattern, Project } from '../core/schema'
import { addFreeHit, notesAtStep, setStep } from '../core/steps'
import { applySwing, patternTicks, removeSwing } from '../core/timing'
import { findSound } from '../library/catalog'
import { edit, selectTrack, useProject } from '../state/projectStore'
import { useSettings } from '../state/settingsStore'
import { pitchForTrack } from './actions'
import { engine } from './services'

/**
 * Everything that is played by hand: number keys, the piano on the screen, the
 * computer keyboard and MIDI. All of them press a key here and get a function
 * back that lets go of it. While recording, what they play ends up in the pattern.
 */

const NOTHING = () => {}

interface Key {
  trackId: string
  pitch: number
}

/** Every key that is down right now, for the piano on the screen. */
export const useHeld = create<{ keys: readonly Key[] }>(() => ({ keys: [] }))

/** Keys that overlap belong to one phrase, and a phrase is one undo step. */
let phrase = 0

interface Touch {
  velocity: number
  /** Left out, the track plays its own pitch. */
  pitch?: number
}

export function pressTrack(trackId: string, { velocity, pitch }: Touch): () => void {
  const { project, patternId } = useProject.getState()
  if (!project) return NOTHING
  const tone = pitch ?? pitchForTrack(project, trackId)
  const press = engine.press(trackId, { pitch: tone, velocity })
  if (!press) return NOTHING

  const key: Key = { trackId, pitch: tone }
  const { keys } = useHeld.getState()
  if (keys.length === 0) phrase++
  useHeld.setState({ keys: [...keys, key] })
  const mergeKey = `phrase-${phrase}`

  const pattern = findPattern(project, patternId)
  const recorded =
    press.strike && pattern && engine.getState().recording
      ? record(project, pattern, trackId, press.strike, { velocity, pitch: tone }, mergeKey)
      : null
  let released = false
  return () => {
    if (released) return
    released = true
    useHeld.setState((s) => ({ keys: s.keys.filter((k) => k !== key) }))
    const ticks = press.release()
    recorded?.(ticks)
  }
}

/** Plays a track with its number key or its button, which also selects it. */
export function strikeTrack(trackId: string, velocity: number): () => void {
  selectTrack(trackId)
  return pressTrack(trackId, { velocity })
}

/**
 * Writes a hit to the closest line of the track's grid, or exactly as played if
 * the user asked for that. Returns what to do when the key goes up, for sounds
 * that are held.
 */
function record(
  project: Project,
  pattern: Pattern,
  trackId: string,
  strike: { tick: number; absolute: number },
  touch: { velocity: number; pitch: number },
  mergeKey: string,
): ((ticks: number) => void) | null {
  const track = findTrack(project, trackId)
  if (!track) return null
  const swing = laneSwing(project, pattern, trackId)
  const played = removeSwing(strike.tick, swing)
  const loopStart = strike.absolute - strike.tick
  const grid = laneGrid(pattern, trackId, project.timeSignature)
  const quantize = useSettings.getState().quantizeRecording
  const line = Math.round(played / grid.cellTicks)
  const melodic = findSound(track.instrument.soundId)?.pitched ?? false

  if (!melodic) {
    if (!quantize) {
      edit('recorded hit', (p) => addFreeHit(p, pattern.id, trackId, played, touch), mergeKey)
      return null
    }
    const step = line % grid.cells
    edit('recorded hit', (p) => setStep(p, pattern.id, trackId, step, touch), mergeKey)
    const note = notesAtStep(useProject.getState().project!, pattern.id, trackId, step)[0]
    if (note) engine.skipOnce(note.id, loopStart + applySwing(line * grid.cellTicks, swing))
    return null
  }

  const end = patternTicks(pattern, project.timeSignature)
  const at = quantize ? line * grid.cellTicks : Math.round(played)
  const start = at % end
  const lane = pattern.lanes[trackId] ?? []
  // The same key at the same place is the same note, played again.
  const earlier = lane.find((n) => n.start === start && n.pitch === touch.pitch)
  const note: Note = {
    ...(earlier ?? createNote({ start, duration: grid.cellTicks, ...touch })),
    velocity: touch.velocity,
  }
  edit('recorded notes', (p) => putNotes(p, pattern.id, trackId, [note]), mergeKey)
  engine.skipOnce(note.id, loopStart + applySwing(at, swing))

  return (ticks) => {
    const length = quantize
      ? Math.max(1, Math.round(ticks / grid.cellTicks)) * grid.cellTicks
      : Math.max(20, Math.round(ticks))
    const duration = Math.min(length, end - start)
    edit(
      'recorded notes',
      (p) => {
        const now = findPattern(p, pattern.id)?.lanes[trackId]?.find((n) => n.id === note.id)
        return now ? putNotes(p, pattern.id, trackId, [{ ...now, duration }]) : p
      },
      mergeKey,
    )
  }
}
