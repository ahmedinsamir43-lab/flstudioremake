import { useEffect } from 'react'
import { ACCENT_VELOCITY, DEFAULT_VELOCITY, findTrack } from '../core/commands'
import { snapToKey } from '../core/music'
import { findSound } from '../library/catalog'
import { useProject } from '../state/projectStore'
import { selectNotes, setRoll, useRoll } from '../state/rollStore'
import { setView, useView } from '../state/viewStore'
import { announce } from '../ui/hint'
import {
  copyPattern,
  copySteps,
  cutSteps,
  pasteSteps,
  quantizeTrack,
  redoEdit,
  saveNow,
  undoEdit,
} from './actions'
import { pressTrack, strikeTrack } from './playing'
import {
  copyNotes,
  cutNotes,
  deleteSelected,
  duplicateSelected,
  insertAtCursor,
  nudge,
  pasteNotes,
  quantizeSelected,
  selectAll,
  selectNeighbour,
  stretchSelected,
} from './rollActions'
import { engine } from './services'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input:not([type=range]), textarea, select'))

/** Arrow keys and Enter belong to the focused control, unless that is the piano roll or nothing. */
const isOnStage = (target: EventTarget | null) =>
  target === document.body || (target instanceof HTMLElement && target.hasAttribute('data-roll'))

/** Semitones above C for the keys of two letter rows, by position and not by what is printed on them. */
const PIANO_KEYS = [
  'KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY',
  'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon',
] // prettier-ignore

/** Pitch of a letter key for the selected track, or null if that key plays nothing. */
function typedPitch(code: string): number | null {
  const step = PIANO_KEYS.indexOf(code)
  const { project, trackId } = useProject.getState()
  const track = project && findTrack(project, trackId)
  if (step === -1 || !track) return null
  const sound = findSound(track.instrument.soundId)
  // Starts at the C below the pitch the sound was made for, so basses stay low.
  const base = Math.floor((sound?.rootPitch ?? 60) / 12) * 12
  const pitch = base + useRoll.getState().octave * 12 + step
  if (pitch < 0 || pitch > 127) return null
  return sound?.pitched && useView.getState().inKey ? snapToKey(pitch, project.key) : pitch
}

function shiftOctave(by: 1 | -1): void {
  const octave = Math.min(3, Math.max(-3, useRoll.getState().octave + by))
  setRoll({ octave })
  announce(octave === 0 ? 'Keyboard in its middle octave' : `Keyboard ${Math.abs(octave)} octaves ${octave > 0 ? 'up' : 'down'}`)
}

/** Keys of the piano roll. Returns whether the key meant something here. */
function rollKey(event: KeyboardEvent, command: boolean): boolean {
  const key = event.key.toLowerCase()
  if (command) {
    const actions: Record<string, () => void> = {
      a: selectAll,
      c: copyNotes,
      x: cutNotes,
      v: pasteNotes,
      d: duplicateSelected,
    }
    const action = actions[key]
    action?.()
    return action !== undefined
  }
  if (event.altKey) return false
  if (key === 'delete' || key === 'backspace') {
    deleteSelected()
    return true
  }
  if (key === 'escape') {
    if (!useRoll.getState().selection.size) return false
    selectNotes([])
    return true
  }
  if (isOnStage(event.target)) {
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown':
        nudge(0, event.key === 'ArrowUp' ? 1 : -1, event.shiftKey)
        return true
      case 'ArrowLeft':
      case 'ArrowRight': {
        const by = event.key === 'ArrowRight' ? 1 : -1
        if (event.shiftKey) stretchSelected(by)
        else nudge(by, 0)
        return true
      }
      case 'Enter':
        insertAtCursor()
        return true
      case ',':
      case '.':
        selectNeighbour(event.key === '.' ? 1 : -1)
        return true
    }
  }
  if (event.repeat) return false
  if (key === 'q') quantizeSelected()
  else if (key === 'b') setView({ tool: 'draw' })
  else if (key === 'v') setView({ tool: 'select' })
  else return false
  return true
}

export function useShortcuts(): void {
  useEffect(() => {
    /** What to do when a key that plays something goes up. */
    const held = new Map<string, () => void>()
    const hold = (code: string, release: () => void) => {
      held.get(code)?.()
      held.set(code, release)
    }
    const letGo = () => {
      for (const release of held.values()) release()
      held.clear()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (command && key === 's') {
        event.preventDefault()
        void saveNow()
        return
      }
      if (isTyping(event.target) || document.querySelector('dialog[open], [popover]:popover-open')) return

      if (command && (key === 'z' || key === 'y')) {
        event.preventDefault()
        if (key === 'y' || event.shiftKey) redoEdit()
        else undoEdit()
        return
      }
      const { project, trackId } = useProject.getState()
      const { view, typing } = useView.getState()
      const inRoll = view === 'keys' && project !== null

      if (inRoll && typing && !command && !event.altKey) {
        const pitch = typedPitch(event.code)
        const octave = event.code === 'KeyZ' ? -1 : event.code === 'KeyX' ? 1 : null
        if (pitch !== null || octave !== null) {
          event.preventDefault()
          if (event.repeat) return
          if (octave !== null) shiftOctave(octave)
          else if (pitch !== null && trackId) {
            hold(event.code, pressTrack(trackId, { pitch, velocity: event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY }))
          }
          return
        }
      }
      if (inRoll && rollKey(event, command)) {
        event.preventDefault()
        return
      }

      if (command && key === 'd') {
        event.preventDefault()
        copyPattern()
        return
      }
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
      if (event.repeat || !project) return
      // By position, so the number row works on every keyboard layout.
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
      if (digit) {
        const track = project.tracks[Number(digit) - 1]
        if (track) hold(event.code, strikeTrack(track.id, event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY))
        return
      }
      const { recording, loop, metronome } = engine.getState()
      if (key === 'q' && trackId) quantizeTrack(trackId)
      if (key === 'r') void engine.setRecording(!recording)
      if (key === 'l') engine.setLoop(!loop)
      if (key === 'm') engine.setMetronome(!metronome)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      // Buttons fire a click when space is released, which would toggle twice.
      if (event.code === 'Space' && !isTyping(event.target)) event.preventDefault()
      held.get(event.code)?.()
      held.delete(event.code)
    }
    addEventListener('keydown', onKeyDown)
    addEventListener('keyup', onKeyUp)
    // The key goes up in another window, and nobody here hears of it.
    addEventListener('blur', letGo)
    return () => {
      letGo()
      removeEventListener('keydown', onKeyDown)
      removeEventListener('keyup', onKeyUp)
      removeEventListener('blur', letGo)
    }
  }, [])
}
