import { useEffect } from 'react'
import { ACCENT_VELOCITY, DEFAULT_VELOCITY } from '../core/commands'
import { useProject } from '../state/projectStore'
import {
  copyPattern,
  copySteps,
  cutSteps,
  pasteSteps,
  quantizeTrack,
  redoEdit,
  saveNow,
  strikeTrack,
  undoEdit,
} from './actions'
import { engine } from './services'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input:not([type=range]), textarea, select'))

export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (command && key === 's') {
        event.preventDefault()
        void saveNow()
        return
      }
      if (isTyping(event.target) || document.querySelector('dialog[open]')) return

      if (command && (key === 'z' || key === 'y')) {
        event.preventDefault()
        if (key === 'y' || event.shiftKey) redoEdit()
        else undoEdit()
        return
      }
      if (command && key === 'd') {
        event.preventDefault()
        copyPattern()
        return
      }
      const { trackId } = useProject.getState()
      const laneActions: Record<string, (trackId: string) => void> = {
        c: copySteps,
        x: cutSteps,
        v: pasteSteps,
      }
      const laneAction = laneActions[key]
      if (command && laneAction && trackId && !getSelection()?.toString()) {
        event.preventDefault()
        laneAction(trackId)
        return
      }
      if (command || event.altKey) return

      if (event.code === 'Space') {
        // Also when a button has focus: in a DAW the space bar means play.
        event.preventDefault()
        if (!event.repeat) engine.toggle()
        return
      }
      if (event.repeat || !useProject.getState().project) return
      // By position, so the number row works on every keyboard layout.
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
      if (digit) {
        const track = useProject.getState().project?.tracks[Number(digit) - 1]
        if (track) strikeTrack(track.id, event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY)
        return
      }
      const { recording, loop, metronome } = engine.getState()
      if (key === 'q' && trackId) quantizeTrack(trackId)
      if (key === 'r') void engine.setRecording(!recording)
      if (key === 'l') engine.setLoop(!loop)
      if (key === 'm') engine.setMetronome(!metronome)
    }
    // Buttons fire a click when space is released, which would toggle twice.
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !isTyping(event.target)) event.preventDefault()
    }
    addEventListener('keydown', onKeyDown)
    addEventListener('keyup', onKeyUp)
    return () => {
      removeEventListener('keydown', onKeyDown)
      removeEventListener('keyup', onKeyUp)
    }
  }, [])
}
