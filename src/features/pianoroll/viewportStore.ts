import { create } from 'zustand'
import type { Viewport } from './viewport'

/** Shared by the notes, the overview above them and the zoom buttons. */
export const useViewport = create<Viewport>()(() => ({
  width: 0,
  height: 0,
  scale: 0,
  row: 17,
  left: 0,
  top: 0,
}))

export const setViewport = (view: Viewport) => useViewport.setState(view)
