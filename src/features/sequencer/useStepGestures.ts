import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { pitchForTrack } from '../../app/actions'
import { engine } from '../../app/services'
import {
  ACCENT_VELOCITY,
  clearStep,
  DEFAULT_VELOCITY,
  findPattern,
  noteAtStep,
  setStep,
  updateStep,
} from '../../core/commands'
import type { Note } from '../../core/schema'
import { clamp } from '../../core/timing'
import { edit, selectTrack, useProject } from '../../state/projectStore'
import { announce } from '../../ui/hint'
import { measureCells, stepAt, type Cell } from './geometry'

/** Movement in pixels before a press counts as a drag. */
const SLOP = 4

interface Gesture {
  key: string
  cells: Cell[]
  mode: 'press' | 'paint' | 'erase' | 'force'
  hadNote: boolean
  startStep: number
  lastStep: number
  startY: number
  startVelocity: number
}

let gestureCount = 0

/**
 * One press does everything on a row of pads:
 *
 * - click an empty pad to place a hit, a lit one to remove it
 * - keep pressing and pull up or down to set the force
 * - keep pressing and pull sideways to paint, or to erase from a lit pad
 * - right button erases, Shift places an accent
 *
 * The whole gesture is one undo step.
 */
export function useStepGestures(trackId: string, trackName: string) {
  const gesture = useRef<Gesture | null>(null)

  const noteAt = (step: number): Note | undefined => {
    const { project, patternId } = useProject.getState()
    return project
      ? noteAtStep(findPattern(project, patternId)?.lanes[trackId], step)
      : undefined
  }

  const place = (step: number, velocity: number, key: string) => {
    const { project, patternId } = useProject.getState()
    if (!project || !patternId) return
    const pitch = noteAt(step)?.pitch ?? pitchForTrack(project, trackId)
    edit('steps', (p) => setStep(p, patternId, trackId, step, { velocity, pitch }), key)
    // While the beat runs the pattern itself is the feedback.
    if (engine.getState().status !== 'playing') engine.strike(trackId, pitch, velocity)
  }

  const erase = (step: number, key: string) => {
    const { patternId } = useProject.getState()
    if (patternId) edit('steps', (p) => clearStep(p, patternId, trackId, step), key)
  }

  const setForce = (step: number, velocity: number, key: string) => {
    const { patternId } = useProject.getState()
    if (!patternId) return
    edit('force', (p) => updateStep(p, patternId, trackId, step, { velocity }), key)
    announce(`${trackName}, step ${step + 1}: force ${velocity}`)
  }

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 && event.button !== 2) return
    selectTrack(trackId)
    const cells = measureCells(event.currentTarget)
    if (!cells.length) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const step = stepAt(cells, event.clientX)
    const note = noteAt(step)
    const key = `steps-${++gestureCount}`
    gesture.current = {
      key,
      cells,
      mode: event.button === 2 ? 'erase' : 'press',
      hadNote: note !== undefined,
      startStep: step,
      lastStep: step,
      startY: event.clientY,
      startVelocity: note?.velocity ?? (event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY),
    }
    if (event.button === 2) {
      erase(step, key)
    } else if (event.shiftKey) {
      gesture.current.hadNote = false
      gesture.current.startVelocity = ACCENT_VELOCITY
      place(step, ACCENT_VELOCITY, key)
    } else if (!note) {
      place(step, DEFAULT_VELOCITY, key)
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const g = gesture.current
    if (!g) return
    const step = stepAt(g.cells, event.clientX)
    const lift = g.startY - event.clientY
    if (g.mode === 'press') {
      if (step !== g.startStep) {
        g.mode = g.hadNote ? 'erase' : 'paint'
        if (g.hadNote) erase(g.startStep, g.key)
      } else if (Math.abs(lift) > SLOP) {
        g.mode = 'force'
      }
    }
    if (g.mode === 'force') {
      setForce(g.startStep, clamp(Math.round(g.startVelocity + lift), 1, 127), g.key)
    } else if (g.mode !== 'press' && step !== g.lastStep) {
      // A fast pointer skips cells, so fill in what it jumped over.
      const direction = Math.sign(step - g.lastStep)
      for (let s = g.lastStep + direction; s !== step + direction; s += direction) {
        if (g.mode === 'erase') erase(s, g.key)
        else if (!noteAt(s)) place(s, g.startVelocity, g.key)
      }
      g.lastStep = step
    }
  }

  const onPointerUp = () => {
    const g = gesture.current
    gesture.current = null
    if (g?.mode === 'press' && g.hadNote) erase(g.startStep, g.key)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const pad = (event.target as Element).closest('[data-step]')
    if (!pad || event.ctrlKey || event.metaKey) return
    const step = Number(pad.getAttribute('data-step'))
    const note = noteAt(step)
    const focusPad = (row: Element | null | undefined, target: number) =>
      row?.querySelector<HTMLElement>(`[data-step="${target}"]`)?.focus()
    const row = event.currentTarget
    const rows = [...(row.closest('[data-rows]')?.querySelectorAll('[data-pads]') ?? [])]
    const index = rows.indexOf(row)
    const nudge = (by: number) =>
      note && setForce(step, clamp(note.velocity + by, 1, 127), `force-key-${trackId}-${step}`)

    const actions: Record<string, () => void> = {
      ArrowLeft: () => focusPad(row, step - 1),
      ArrowRight: () => focusPad(row, step + 1),
      ArrowUp: () => focusPad(rows[index - 1], step),
      ArrowDown: () => focusPad(rows[index + 1], step),
      Enter: () => {
        const key = `steps-${++gestureCount}`
        if (note) erase(step, key)
        else place(step, event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY, key)
      },
      Delete: () => erase(step, `steps-${++gestureCount}`),
      Backspace: () => erase(step, `steps-${++gestureCount}`),
      '+': () => nudge(5),
      '-': () => nudge(-5),
    }
    const action = actions[event.key]
    if (!action) return
    event.preventDefault()
    selectTrack(trackId)
    action()
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: () => {
      gesture.current = null
    },
    onKeyDown,
  }
}
