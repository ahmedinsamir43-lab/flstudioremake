import { useEffect } from 'react'
import { ACCENT_VELOCITY, DEFAULT_VELOCITY } from '../core/commands'
import { useProject } from '../state/projectStore'
import { selectNotes, useRoll } from '../state/rollStore'
import { useSettings } from '../state/settingsStore'
import { selectClips, setSong, useSong } from '../state/songStore'
import { setView, useView } from '../state/viewStore'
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
import {
  learnLabel,
  OCTAVE_DOWN,
  OCTAVE_UP,
  PIANO_KEYS,
  pressLetter,
  readLayout,
  setWriting,
  shiftOctave,
  toggleStrip,
} from './keyboard'
import { nudgeLevel, selectNextChannel } from './mixerActions'
import { strikeTrack } from './playing'
import {
  copyNotes,
  cutNotes,
  deleteSelected,
  duplicateSelected,
  insertAtCursor,
  jumpTo,
  nudge,
  pasteNotes,
  quantizeSelected,
  selectAll,
  selectNeighbour,
  stretchSelected,
  takeBack,
} from './rollActions'
import { engine } from './services'
import {
  copySelectedClips,
  cutSelectedClips,
  deleteClips,
  duplicateClips,
  goToEdge,
  nudgeClips,
  pasteClips,
  placeAtPlayhead,
  selectAllClips,
  selectNextClip,
  splitAtPlayhead,
  stretchClips,
} from './songActions'
import { setRecording, togglePlaying } from './transport'

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input:not([type=range]), textarea, select'))

/** Enter belongs to a button that has focus, but not to the stage of an editor or to nothing. */
const isOnStage = (target: EventTarget | null) =>
  target === document.body || (target instanceof HTMLElement && target.hasAttribute('data-stage'))

/** Buttons do nothing with arrow keys, so those still move notes after a click on one. */
const leavesArrows = (target: EventTarget | null) =>
  isOnStage(target) || (target instanceof HTMLElement && target.matches('button:not([role])'))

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
    if (key === 'backspace' && !useRoll.getState().selection.size) takeBack()
    else deleteSelected()
    return true
  }
  if (key === 'escape') {
    if (!useRoll.getState().selection.size) return false
    selectNotes([])
    return true
  }
  if (leavesArrows(event.target)) {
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
      case 'Home':
      case 'End':
        jumpTo(event.key === 'Home' ? 'start' : 'end')
        return true
      case ',':
      case '.':
        selectNeighbour(event.key === '.' ? 1 : -1)
        return true
    }
  }
  if (key === 'enter' && isOnStage(event.target)) {
    insertAtCursor()
    return true
  }
  if (event.repeat) return false
  if (key === 'n') toggleStrip()
  else if (key === 'i') setWriting(!useSettings.getState().stepInput)
  else if (key === 'q') quantizeSelected()
  else if (key === 'b') setView({ tool: 'draw' })
  else if (key === 'v') setView({ tool: 'select' })
  else return false
  return true
}

/** Keys of the arrangement. Returns whether the key meant something here. */
function songKey(event: KeyboardEvent, command: boolean): boolean {
  const key = event.key.toLowerCase()
  if (command) {
    const actions: Record<string, () => void> = {
      a: selectAllClips,
      c: copySelectedClips,
      x: cutSelectedClips,
      v: pasteClips,
      d: duplicateClips,
    }
    const action = actions[key]
    action?.()
    return action !== undefined
  }
  if (event.altKey) return false
  if (key === 'delete' || key === 'backspace') {
    deleteClips()
    return true
  }
  if (key === 'escape') {
    if (!useSong.getState().selection.size) return false
    selectClips([])
    return true
  }
  if (leavesArrows(event.target)) {
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown':
        nudgeClips(0, event.key === 'ArrowDown' ? 1 : -1)
        return true
      case 'ArrowLeft':
      case 'ArrowRight': {
        const by = event.key === 'ArrowRight' ? 1 : -1
        if (event.shiftKey) stretchClips(by)
        else nudgeClips(by, 0)
        return true
      }
      case 'Home':
      case 'End':
        goToEdge(event.key === 'Home' ? 'start' : 'end')
        return true
      case ',':
      case '.':
        selectNextClip(event.key === '.' ? 1 : -1)
        return true
    }
  }
  if (key === 'enter' && isOnStage(event.target)) {
    placeAtPlayhead()
    return true
  }
  if (event.repeat) return false
  if (key === 's') splitAtPlayhead()
  else if (key === 'b') setSong({ tool: 'draw' })
  else if (key === 'v') setSong({ tool: 'select' })
  else if (key === 'c') setSong({ tool: 'cut' })
  else return false
  return true
}

/** Keys of the mixer. Returns whether the key meant something here. */
function mixerKey(event: KeyboardEvent, command: boolean): boolean {
  if (command || event.altKey || !leavesArrows(event.target)) return false
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowRight':
      selectNextChannel(event.key === 'ArrowRight' ? 1 : -1)
      return true
    case 'ArrowUp':
    case 'ArrowDown':
      nudgeLevel((event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 3 : 0.5))
      return true
  }
  return false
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
      if (command && key === 'e' && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        setView({ exporting: true })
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
      const { view } = useView.getState()
      const inRoll = view === 'keys' && project !== null

      if (event.key === '?' && project) {
        event.preventDefault()
        setView({ shortcuts: true })
        return
      }

      if (inRoll && useSettings.getState().keyStrip && !command && !event.altKey) {
        learnLabel(event.code, event.key)
        const step = (PIANO_KEYS as readonly string[]).indexOf(event.code)
        const octave = event.code === OCTAVE_DOWN ? -1 : event.code === OCTAVE_UP ? 1 : null
        if (step !== -1 || octave !== null) {
          event.preventDefault()
          if (event.repeat) return
          if (octave !== null) shiftOctave(octave)
          else {
            const release = pressLetter(step, event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY, event.timeStamp)
            if (release) hold(event.code, release)
          }
          return
        }
      }
      if (inRoll && rollKey(event, command)) {
        event.preventDefault()
        return
      }
      if (view === 'song' && project && songKey(event, command)) {
        event.preventDefault()
        return
      }

      if (view === 'mixer' && project && mixerKey(event, command)) {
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
        if (!event.repeat) togglePlaying()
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
      if (key === 'r') setRecording(!recording)
      if (key === 'l') engine.setLoop(!loop)
      if (key === 'm') engine.setMetronome(!metronome)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      // Buttons fire a click when space is released, which would toggle twice.
      if (event.code === 'Space' && !isTyping(event.target)) event.preventDefault()
      held.get(event.code)?.()
      held.delete(event.code)
    }
    void readLayout()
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
