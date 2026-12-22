import { create } from 'zustand'
import type { Snap } from './viewStore'

export type SongTool = 'draw' | 'select' | 'cut'

/** What is selected in the arrangement and how it is looked at. Not part of the project. */
interface SongState {
  selection: ReadonlySet<string>
  /** The row the keyboard works on. Null until somebody has chosen one. */
  rowId: string | null
  tool: SongTool
  snap: Snap
  /** Pixels per tick. 0 until the arrangement was on the screen for the first time. */
  scale: number
  rowHeight: number
  /** What stays where it is on the screen with the next zoom. Null is the middle. */
  anchor: { tick: number; x: number } | null
  /** The point of a curve that is being dragged. */
  held: { clipId: string; index: number } | null
}

const NOTHING: ReadonlySet<string> = new Set()

export const useSong = create<SongState>()(() => ({
  selection: NOTHING,
  rowId: null,
  tool: 'draw',
  snap: 'bar',
  scale: 0,
  rowHeight: 52,
  anchor: null,
  held: null,
}))

export const setSong = (patch: Partial<SongState>) => useSong.setState(patch)

export const selectClips = (ids: Iterable<string>) => {
  const selection = new Set(ids)
  if (selection.size || useSong.getState().selection.size) useSong.setState({ selection })
}
