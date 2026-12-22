import { create } from 'zustand'

export type ViewId = 'beat' | 'keys' | 'song' | 'mixer'
export type Tool = 'draw' | 'select'
export type Snap = 'bar' | '1/2' | '1/4' | '1/8' | '1/16' | '1/32' | '1/8T' | '1/16T' | 'off'

/** What the screen shows. Lasts as long as the page and is not part of a project. */
interface ViewState {
  view: ViewId
  /** The pattern editor that was open last. Clips of the arrangement open in it. */
  editor: 'beat' | 'keys'
  tool: Tool
  snap: Snap
  /** Stay in the key of the song while drawing and moving. */
  inKey: boolean
  /** Notes of the other tracks, faint in the background. */
  ghosts: boolean
  /** Scale steps a click sets at once: 1 is a note, 3 a triad, 4 a seventh chord. */
  chordSize: 1 | 3 | 4
  /** The panel beside the piano roll. */
  dock: 'sound' | 'chords' | null
  /** The list of all keys is open. */
  shortcuts: boolean
  /** The export dialog is open. */
  exporting: boolean
  /** The dialog that talks to an AI chat is open. */
  asking: boolean
  /** Another key for the song takes its notes along. */
  notesFollowKey: boolean
}

/** Below this width the panel lies on top of the notes (`max-md`), so it waits to be asked for. */
const hasRoomForDock = typeof window === 'undefined' || window.innerWidth >= 768

export const useView = create<ViewState>()(() => ({
  view: 'beat',
  editor: 'beat',
  tool: 'draw',
  snap: '1/16',
  inKey: true,
  ghosts: true,
  chordSize: 1,
  dock: hasRoomForDock ? 'sound' : null,
  shortcuts: false,
  exporting: false,
  asking: false,
  notesFollowKey: true,
}))

export const setView = (patch: Partial<ViewState>) => useView.setState(patch)
