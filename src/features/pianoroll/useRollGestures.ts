import { useRef, type PointerEvent, type RefObject } from 'react'
import {
  describeNote,
  eraseNotes,
  hearNotes,
  notesFor,
  rollContext,
  SHORTEST,
  writeNotes,
  type RollContext,
} from '../../app/rollActions'
import { pressTrack } from '../../app/playing'
import { ACCENT_VELOCITY, DEFAULT_VELOCITY } from '../../core/commands'
import { describeOver, nameChord } from '../../core/harmony'
import { newId } from '../../core/id'
import { isInKey, pitchLabel, snapToKey, stepsBetween } from '../../core/music'
import {
  createNote,
  resizeNotes,
  roomFor,
  shiftNotes,
  transposeInKey,
  transposeNotes,
} from '../../core/notes'
import type { Note } from '../../core/schema'
import { clamp } from '../../core/timing'
import { findSound } from '../../library/catalog'
import { selectNotes, setRoll, useRoll } from '../../state/rollStore'
import { useView } from '../../state/viewStore'
import { announce, describe } from '../../ui/hint'
import type { Marquee } from './paint'
import {
  confine,
  KEYS_WIDTH,
  noteAt,
  notesIn,
  pitchAt,
  stemsAt,
  tickAt,
  velocityAt,
  zoneAt,
} from './viewport'
import { setViewport, useViewport } from './viewportStore'

/** Movement in pixels before a press counts as a drag. */
const SLOP = 4

/** What a press has turned into. It stays that until the button goes up. */
type Drag =
  | { kind: 'draw'; key: string; notes: readonly Note[]; pitch: number; x: number }
  | {
      kind: 'move'
      key: string
      origin: readonly Note[]
      grabbed: Note
      tick: number
      pitch: number
      copy: boolean
    }
  | { kind: 'resize'; key: string; origin: readonly Note[]; tick: number }
  | { kind: 'erase'; key: string }
  | { kind: 'marquee'; tick: number; pitch: number; before: ReadonlySet<string> }
  | { kind: 'force'; key: string; x: number; velocity: number }
  | { kind: 'keys'; pitch: number; release: () => void }
  | { kind: 'cursor' }
  | { kind: 'pan'; left: number; top: number; tap: boolean }

let gestureCount = 0

interface Callbacks {
  onMarquee: (box: Marquee | null) => void
  onHover: (pitch: number | null) => void
}

/**
 * One pointer does everything in the piano roll:
 *
 * - press an empty place to write a note, pull right to make it longer
 * - press a note to select and move it, its right end changes the length
 * - Shift drags a copy, Alt ignores the grid and the key
 * - the right button erases, Ctrl or the select tool draws a frame
 * - the stems at the bottom are pulled or painted over to set the force
 *
 * Every gesture is one undo step.
 */
export function useRollGestures(canvas: RefObject<HTMLCanvasElement | null>, callbacks: Callbacks) {
  const drag = useRef<(Drag & { startX: number; startY: number; moved: boolean }) | null>(null)
  /** The note that was there when the last press began. A double click deletes it. */
  const pressed = useRef<string | null>(null)

  const place = (event: PointerEvent | MouseEvent | React.MouseEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const isTonal = (context: RollContext) => findSound(context.track.instrument.soundId)?.pitched ?? false
  const staysInKey = (context: RollContext, event: { altKey: boolean }) =>
    useView.getState().inKey && !event.altKey && isTonal(context)

  const start = (event: PointerEvent, next: Drag) => {
    const { x, y } = place(event)
    drag.current = { ...next, startX: x, startY: y, moved: false }
  }

  const draw = (event: PointerEvent, context: RollContext, x: number, y: number) => {
    const view = useViewport.getState()
    const tick = tickAt(view, x)
    if (tick >= context.end) {
      announce('The pattern ends here. Make it longer at the top right')
      return
    }
    const snap = event.altKey ? 1 : context.snap
    const at = Math.max(0, Math.floor(tick / snap) * snap)
    const raw = pitchAt(view, y)
    const pitch = staysInKey(context, event) ? snapToKey(raw, context.project.key) : raw
    const velocity = event.shiftKey ? ACCENT_VELOCITY : DEFAULT_VELOCITY
    const { noteLength } = useRoll.getState()
    const pitches = isTonal(context) ? notesFor(pitch, context.project) : [pitch]
    const notes = pitches.map((p) =>
      createNote({
        start: at,
        duration: Math.min(Math.max(noteLength, SHORTEST), roomFor(context.notes, at, p, context.end)),
        pitch: p,
        velocity,
      }),
    )
    const key = `roll-${++gestureCount}`
    writeNotes(notes.length > 1 ? 'draw chord' : 'draw note', notes, key)
    selectNotes([])
    hearNotes(notes)
    start(event, { kind: 'draw', key, notes, pitch, x })
  }

  const erase = (context: RollContext, x: number, y: number, key: string) => {
    const hit = noteAt(useViewport.getState(), context.notes, x, y)
    if (!hit) return
    eraseNotes(new Set([hit.note.id]), key)
    const { selection } = useRoll.getState()
    if (selection.has(hit.note.id)) selectNotes([...selection].filter((id) => id !== hit.note.id))
  }

  /** Sets the force of the stems between the last place of the pointer and this one. */
  const pullForce = (
    context: RollContext,
    x: number,
    y: number,
    from: { x: number; velocity: number },
    key: string,
  ) => {
    const view = useViewport.getState()
    const velocity = velocityAt(view, y)
    const { selection } = useRoll.getState()
    const reachable = context.notes.filter(
      (n) => n.start < context.end && (!selection.size || selection.has(n.id)),
    )
    const near = new Set(stemsAt(view, reachable, x))
    const [a, b] = from.x < x ? [from.x, x] : [x, from.x]
    const changed = reachable.flatMap((note) => {
      const at = (note.start - view.left) * view.scale + KEYS_WIDTH + 3
      const crossed = b - a > 2 && at >= a && at <= b
      if (!near.has(note) && !crossed) return []
      const share = crossed && b > a ? clamp((at - from.x) / (x - from.x), 0, 1) : 1
      const next = Math.round(from.velocity + (velocity - from.velocity) * share)
      return next === note.velocity ? [] : [{ ...note, velocity: next }]
    })
    if (changed.length) {
      writeNotes('force', changed, key)
      announce(`Force ${changed.at(-1)!.velocity}`)
    }
    return velocity
  }

  const pressKey = (context: RollContext, pitch: number, x: number) => {
    // The closer to the front edge, the harder, like on the real thing.
    const velocity = clamp(Math.round(60 + (x / KEYS_WIDTH) * 67), 1, 127)
    const release = pressTrack(context.track.id, { pitch, velocity })
    announce(pitchLabel(pitch, context.project.key))
    return release
  }

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const context = rollContext()
    if (!context || drag.current || event.button > 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const view = useViewport.getState()
    const { x, y } = place(event)
    const zone = zoneAt(view, x, y)
    const key = `roll-${++gestureCount}`
    pressed.current = null

    if (event.button === 1) {
      event.preventDefault()
      start(event, { kind: 'pan', left: view.left, top: view.top, tap: false })
      return
    }
    if (zone === 'keys') {
      if (event.button !== 0) return
      const pitch = pitchAt(view, y)
      start(event, { kind: 'keys', pitch, release: pressKey(context, pitch, x) })
      return
    }
    if (zone === 'ruler') {
      start(event, { kind: 'cursor' })
      moveCursor(context, x, event.altKey)
      return
    }
    if (zone === 'force') {
      if (event.button !== 0) return
      const velocity = velocityAt(view, y)
      start(event, { kind: 'force', key, x, velocity })
      pullForce(context, x, y, { x, velocity }, key)
      return
    }
    if (zone !== 'notes') return

    if (event.button === 2) {
      erase(context, x, y, key)
      start(event, { kind: 'erase', key })
      return
    }
    const visible = context.notes.filter((n) => n.start < context.end)
    const hit = noteAt(view, visible, x, y)
    const command = event.ctrlKey || event.metaKey
    const { selection } = useRoll.getState()
    if (hit) {
      const { note, edge } = hit
      pressed.current = note.id
      if (command) {
        const next = new Set(selection)
        if (!next.delete(note.id)) next.add(note.id)
        selectNotes(next)
        return
      }
      const ids = selection.has(note.id) ? selection : new Set([note.id])
      if (ids !== selection) selectNotes(ids)
      const origin = visible.filter((n) => ids.has(n.id))
      hearNotes(origin.length > 6 ? [note] : origin.filter((n) => n.start === note.start))
      announce(describeNote(note, context.project))
      if (edge) start(event, { kind: 'resize', key, origin, tick: tickAt(view, x) })
      else {
        const tick = tickAt(view, x)
        start(event, {
          kind: 'move',
          key,
          origin,
          grabbed: note,
          tick,
          pitch: note.pitch,
          copy: event.shiftKey,
        })
      }
      return
    }
    if (event.pointerType === 'touch' && useView.getState().tool === 'draw') {
      // A finger scrolls. If it does not move, it was a tap, and a tap writes.
      start(event, { kind: 'pan', left: view.left, top: view.top, tap: true })
      return
    }
    if (command || useView.getState().tool === 'select') {
      const before = event.shiftKey || command ? selection : new Set<string>()
      selectNotes(before)
      start(event, { kind: 'marquee', tick: tickAt(view, x), pitch: pitchAt(view, y), before })
      return
    }
    draw(event, context, x, y)
  }

  const moveCursor = ({ end, snap }: RollContext, x: number, free: boolean) => {
    const grid = free ? 1 : Math.max(snap, SHORTEST)
    const tick = Math.round(tickAt(useViewport.getState(), x) / grid) * grid
    setRoll({ cursor: clamp(tick, 0, end) })
    selectNotes([])
  }

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const context = rollContext()
    if (!context) return
    const { x, y } = place(event)
    const d = drag.current
    if (!d) {
      hover(event.currentTarget, context, x, y)
      return
    }
    if (!d.moved && Math.hypot(x - d.startX, y - d.startY) < SLOP) return
    const isFirst = !d.moved
    d.moved = true
    const view = useViewport.getState()
    const snap = event.altKey ? 1 : context.snap
    const { project, end } = context

    if (d.kind === 'draw') {
      const raw = pitchAt(view, y)
      const pitch = staysInKey(context, event) ? snapToKey(raw, project.key) : raw
      const first = d.notes[0]!
      const reach = tickAt(view, x) - first.start
      // Pulling sideways sets the length. A shaky hand does not.
      const longer = Math.abs(x - d.x) > 8
      const step = Math.max(snap, SHORTEST)
      const pitches = isTonal(context) ? notesFor(pitch, project) : [pitch]
      const next = d.notes.map((note, i) => ({
        ...note,
        pitch: pitches[i] ?? note.pitch,
        duration: longer ? clamp(Math.ceil(reach / step) * step, step, end - note.start) : note.duration,
      }))
      if (longer) d.x = -Infinity
      writeNotes('draw note', next, d.key)
      if (pitch !== d.pitch) hearNotes(next)
      d.pitch = pitch
      d.notes = next
    } else if (d.kind === 'move') {
      if (isFirst && d.copy) d.origin = d.origin.map((note) => ({ ...note, id: newId() }))
      const ticks = Math.round((tickAt(view, x) - d.tick) / snap) * snap
      let next = shiftNotes(d.origin, ticks, end)
      const target = pitchAt(view, y)
      if (target !== d.grabbed.pitch) {
        next = staysInKey(context, event)
          ? transposeInKey(
              next,
              stepsBetween(d.grabbed.pitch, snapToKey(target, project.key), project.key),
              project.key,
            )
          : transposeNotes(next, target - d.grabbed.pitch)
      }
      writeNotes(d.copy ? 'copy notes' : 'move notes', next, d.key)
      if (isFirst && d.copy) selectNotes(next.map((n) => n.id))
      if (target !== d.pitch) {
        d.pitch = target
        hearNotes(next.length > 6 ? next.slice(0, 1) : next.filter((n) => n.start === next[0]!.start))
      }
    } else if (d.kind === 'resize') {
      const ticks = Math.round((tickAt(view, x) - d.tick) / snap) * snap
      const next = resizeNotes(d.origin, ticks, Math.max(snap, SHORTEST), end)
      writeNotes('note length', next, d.key)
      setRoll({ noteLength: next[0]!.duration })
    } else if (d.kind === 'erase') {
      erase(context, x, y, d.key)
    } else if (d.kind === 'marquee') {
      const tick = tickAt(view, x)
      const pitch = pitchAt(view, y)
      const box = {
        from: Math.max(0, Math.min(tick, d.tick)),
        to: Math.max(tick, d.tick),
        low: Math.min(pitch, d.pitch),
        high: Math.max(pitch, d.pitch),
      }
      callbacks.onMarquee(box)
      const inside = notesIn(
        context.notes.filter((n) => n.start < end),
        box,
      )
      selectNotes([...d.before, ...inside.map((n) => n.id)])
    } else if (d.kind === 'force') {
      const velocity = pullForce(context, x, y, d, d.key)
      d.x = x
      d.velocity = velocity
    } else if (d.kind === 'keys') {
      const pitch = pitchAt(view, y)
      if (pitch === d.pitch) return
      d.release()
      d.pitch = pitch
      d.release = pressKey(context, pitch, clamp(x, 0, KEYS_WIDTH))
    } else if (d.kind === 'cursor') {
      moveCursor(context, x, event.altKey)
    } else {
      setViewport(
        confine(
          { ...view, left: d.left - (x - d.startX) / view.scale, top: d.top - (y - d.startY) },
          end,
        ),
      )
    }
  }

  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current
    drag.current = null
    const context = rollContext()
    if (!d || !context) return
    if (d.kind === 'draw') {
      const { start: at, duration } = d.notes[0]!
      setRoll({
        noteLength: duration,
        cursor: Math.min(at + duration, context.end),
        cursorPitch: d.pitch,
      })
    }
    if (d.kind === 'move') {
      setRoll({ noteLength: d.grabbed.duration, cursorPitch: d.pitch })
      if (!d.moved && !d.copy) selectNotes([d.grabbed.id])
    }
    if (d.kind === 'keys') d.release()
    if (d.kind === 'marquee') {
      callbacks.onMarquee(null)
      const { selection } = useRoll.getState()
      if (selection.size) announce(`${selection.size} selected`)
    }
    if (d.kind === 'pan' && d.tap && !d.moved && event.type === 'pointerup') {
      const { x, y } = place(event)
      draw(event, context, x, y)
      drag.current = null
    }
  }

  const onDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const context = rollContext()
    const { x, y } = place(event)
    const hit = context && noteAt(useViewport.getState(), context.notes, x, y)
    if (hit && hit.note.id === pressed.current) {
      eraseNotes(new Set([hit.note.id]))
      selectNotes([])
    }
  }

  /** Says what is under the pointer, and what a note there would do to the harmony. */
  const hover = (element: HTMLCanvasElement, context: RollContext, x: number, y: number) => {
    const view = useViewport.getState()
    const zone = zoneAt(view, x, y)
    const { project, notes, end } = context
    const pitch = zone === 'notes' || zone === 'keys' ? pitchAt(view, y) : null
    callbacks.onHover(pitch)
    let cursor = 'default'
    if (zone === 'force') {
      cursor = 'ns-resize'
      describe(element, 'Force of each note. Pull a stem, or paint across several')
    } else if (zone === 'ruler') {
      describe(element, 'Click to set the cursor. Chords and pasted notes land there')
    } else if (zone === 'keys') {
      describe(element, `Play ${pitchLabel(pitch!, project.key)}`)
    } else if (zone === 'notes') {
      const hit = noteAt(view, notes, x, y)
      const tick = tickAt(view, x)
      if (hit) {
        cursor = hit.edge ? 'ew-resize' : 'grab'
        describe(
          element,
          `${describeNote(hit.note, project)}. Drag to move, pull the end for the length, right-click deletes`,
        )
      } else if (tick < end) {
        cursor = useView.getState().tool === 'draw' ? 'crosshair' : 'default'
        describe(element, harmonyHint(context, pitch!, tick))
      }
    }
    element.style.cursor = cursor
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: finish,
    onPointerCancel: finish,
    onPointerLeave: () => callbacks.onHover(null),
    onDoubleClick,
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  }
}

/** "E4 is the third of C", for the place under the pointer. */
function harmonyHint({ project, pattern, track }: RollContext, pitch: number, tick: number): string {
  const { key } = project
  const label = pitchLabel(pitch, key)
  if (!findSound(track.instrument.soundId)?.pitched) {
    return `${label}. C4 is the drum as it was made, other keys change its pitch`
  }
  const sounding = project.tracks.flatMap((t) =>
    findSound(t.instrument.soundId)?.pitched
      ? (pattern.lanes[t.id] ?? []).filter((n) => n.start <= tick && n.start + n.duration > tick)
      : [],
  )
  const role = describeOver(
    pitch,
    nameChord(
      sounding.map((n) => n.pitch),
      key,
    ),
    key,
  )
  if (role) return `${label} is ${role}`
  return isInKey(pitch, key) ? `${label}. Click to write, drag for the length` : label
}
