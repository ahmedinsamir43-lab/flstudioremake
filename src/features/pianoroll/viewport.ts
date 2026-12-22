import type { Note } from '../../core/schema'
import { clamp } from '../../core/timing'

/** Fixed parts of the canvas, in CSS pixels. */
export const KEYS_WIDTH = 68
export const RULER_HEIGHT = 24
export const FORCE_HEIGHT = 96
/** Space right of the pattern, so its end can be seen and grabbed. */
const AFTER_END = 32
/** Pixels at the end of a note that change its length. */
const HANDLE = 8

const MIN_ROW = 9
const MAX_ROW = 34
/** The most a beat may take, enough to work on 64ths. */
const MAX_BEAT = 480

/**
 * Which part of the notes is on screen. Everything here is plain arithmetic
 * between ticks and pitches on one side and pixels on the other.
 */
export interface Viewport {
  /** Size of the area with the notes. */
  width: number
  height: number
  /** Pixels per tick. */
  scale: number
  /** Pixels per semitone. */
  row: number
  /** Tick at the left edge. */
  left: number
  /** Pixels from the top of pitch 127 to the upper edge. */
  top: number
}

export const xOf = (v: Viewport, tick: number) => KEYS_WIDTH + (tick - v.left) * v.scale
export const yOf = (v: Viewport, pitch: number) => RULER_HEIGHT + (127 - pitch) * v.row - v.top
export const tickAt = (v: Viewport, x: number) => v.left + (x - KEYS_WIDTH) / v.scale
export const pitchAt = (v: Viewport, y: number) =>
  clamp(127 - Math.floor((y - RULER_HEIGHT + v.top) / v.row), 0, 127)

/** Pushes a viewport back to where there is something to see. */
export function confine(v: Viewport, end: number): Viewport {
  const smallest = Math.max(1, v.width - AFTER_END) / end
  const scale = clamp(v.scale, Math.min(smallest, MAX_BEAT / 480), MAX_BEAT / 480)
  const row = clamp(v.row, MIN_ROW, MAX_ROW)
  return {
    ...v,
    scale,
    row,
    left: clamp(v.left, 0, Math.max(0, end - (v.width - AFTER_END) / scale)),
    top: clamp(v.top, 0, Math.max(0, 128 * row - v.height)),
  }
}

/** Zooms while the point under the pointer stays where it is. */
export function zoom(
  v: Viewport,
  end: number,
  x: number,
  y: number,
  byX: number,
  byY: number,
): Viewport {
  const tick = tickAt(v, x)
  const row = (y - RULER_HEIGHT + v.top) / v.row
  const next = confine({ ...v, scale: v.scale * byX, row: v.row * byY }, end)
  return confine(
    {
      ...next,
      left: tick - (x - KEYS_WIDTH) / next.scale,
      top: row * next.row - (y - RULER_HEIGHT),
    },
    end,
  )
}

/** Shows the whole pattern, with its notes in the middle. */
export function fit(v: Viewport, end: number, notes: readonly Note[], centre: number): Viewport {
  return confine({ ...centreOn(v, notes, centre), scale: 0, left: 0 }, end)
}

/** Scrolls up or down to the notes, or to where the sound feels at home. */
export function centreOn(v: Viewport, notes: readonly Note[], centre: number): Viewport {
  const pitches = notes.map((n) => n.pitch)
  const middle = pitches.length ? (Math.max(...pitches) + Math.min(...pitches)) / 2 : centre
  return { ...v, top: (127.5 - middle) * v.row - v.height / 2 }
}

/** Scrolls to a place that is out of sight. Without a pitch the height stays as it is. */
export function reveal(v: Viewport, end: number, tick: number, pitch: number | null): Viewport {
  const x = (tick - v.left) * v.scale
  const isOff = (at: number, size: number, item: number) => at < 0 || at + item > size
  const left = isOff(x, v.width, 8) ? tick - (v.width * 0.3) / v.scale : v.left
  const isHidden = pitch !== null && isOff((127 - pitch) * v.row - v.top, v.height, v.row)
  const top = isHidden ? (127.5 - pitch) * v.row - v.height / 2 : v.top
  return left === v.left && top === v.top ? v : confine({ ...v, left, top }, end)
}

/** Whether at least one of the notes can be seen, or there are none. */
export const showsAny = (v: Viewport, notes: readonly Note[]) =>
  !notes.length ||
  notes.some((n) => {
    const y = (127 - n.pitch) * v.row - v.top
    return y > -v.row && y < v.height
  })

export type Zone = 'corner' | 'ruler' | 'keys' | 'notes' | 'force'

export function zoneAt(v: Viewport, x: number, y: number): Zone {
  if (y < RULER_HEIGHT) return x < KEYS_WIDTH ? 'corner' : 'ruler'
  if (y >= RULER_HEIGHT + v.height) return x < KEYS_WIDTH ? 'corner' : 'force'
  return x < KEYS_WIDTH ? 'keys' : 'notes'
}

export interface NoteHit {
  note: Note
  /** The pointer is on the end that changes the length. */
  edge: boolean
}

/** The note under a point. The last one drawn lies on top. */
export function noteAt(v: Viewport, notes: readonly Note[], x: number, y: number): NoteHit | null {
  const pitch = pitchAt(v, y)
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i]!
    if (note.pitch !== pitch) continue
    const from = xOf(v, note.start)
    // Very short notes keep a little more room to be hit.
    const to = Math.max(xOf(v, note.start + note.duration), from + 5)
    if (x < from || x >= to) continue
    return { note, edge: x > to - Math.min(HANDLE, (to - from) / 3) }
  }
  return null
}

/** Notes that touch a rectangle drawn with the pointer. */
export function notesIn(
  notes: readonly Note[],
  box: { from: number; to: number; low: number; high: number },
): Note[] {
  return notes.filter(
    (n) =>
      n.start < box.to && n.start + n.duration > box.from && n.pitch >= box.low && n.pitch <= box.high,
  )
}

/** Where a force stem stands. Notes of a chord share one. */
export const FORCE_REACH = 6
export function stemsAt(v: Viewport, notes: readonly Note[], x: number): Note[] {
  let best = FORCE_REACH + 1
  let start: number | null = null
  for (const note of notes) {
    const distance = Math.abs(xOf(v, note.start) + 3 - x)
    if (distance < best) {
      best = distance
      start = note.start
    }
  }
  return start === null ? [] : notes.filter((n) => n.start === start)
}

const FORCE_PADDING = 12
export const forceY = (v: Viewport, velocity: number) =>
  RULER_HEIGHT + v.height + FORCE_HEIGHT - 6 - (velocity / 127) * (FORCE_HEIGHT - FORCE_PADDING - 6)
export const velocityAt = (v: Viewport, y: number) =>
  clamp(
    Math.round(
      ((RULER_HEIGHT + v.height + FORCE_HEIGHT - 6 - y) / (FORCE_HEIGHT - FORCE_PADDING - 6)) * 127,
    ),
    1,
    127,
  )
