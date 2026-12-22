import { create } from 'zustand'

/** What is selected in the piano roll and where the next note goes. */
interface RollState {
  selection: ReadonlySet<string>
  /** Where pasted notes and chords land, in ticks. */
  cursor: number
  /** The key that Enter plays and writes. */
  cursorPitch: number
  /** Length of the note that was drawn or pulled last. New ones get the same. */
  noteLength: number
  /** Octaves up or down for the computer keyboard as a piano. */
  octave: number
}

export const EMPTY_SELECTION: ReadonlySet<string> = new Set()

export const useRoll = create<RollState>()(() => ({
  selection: EMPTY_SELECTION,
  cursor: 0,
  cursorPitch: 60,
  noteLength: 240,
  octave: 0,
}))

export const setRoll = (patch: Partial<RollState>) => useRoll.setState(patch)

export const selectNotes = (ids: Iterable<string>) => {
  const selection = new Set(ids)
  if (selection.size || useRoll.getState().selection.size) useRoll.setState({ selection })
}
