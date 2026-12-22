import { isInKey, pitchLabel } from '../../core/music'
import type { MusicalKey, Note, TimeSignature, TrackColor } from '../../core/schema'
import { TICKS_PER_STEP } from '../../core/schema'
import { stepsPerPulse, ticksPerBar } from '../../core/timing'
import { forceShare } from '../../ui/force'
import {
  FORCE_HEIGHT,
  forceY,
  KEYS_WIDTH,
  pitchAt,
  RULER_HEIGHT,
  tickAt,
  xOf,
  yOf,
  type Viewport,
} from './viewport'

/** Colours of the current theme, read once from the stylesheet. */
export interface Palette {
  color: (name: string) => string
  font: string
  stamp: string
}

export function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement)
  const cache = new Map<string, string>()
  return {
    color(name) {
      let value = cache.get(name)
      if (!value) cache.set(name, (value = style.getPropertyValue(`--${name}`).trim()))
      return value
    },
    font: style.getPropertyValue('--font-sans') || 'sans-serif',
    stamp: style.getPropertyValue('--font-stamp') || 'sans-serif',
  }
}

export interface Marquee {
  from: number
  to: number
  low: number
  high: number
}

export interface Scene {
  view: Viewport
  notes: readonly Note[]
  color: TrackColor
  ghosts: readonly { color: TrackColor; notes: readonly Note[] }[]
  selection: ReadonlySet<string>
  key: MusicalKey
  timeSignature: TimeSignature
  /** Length of the pattern in ticks. */
  end: number
  /** Distance of the finest grid lines in ticks. */
  grid: number
  cursor: number
  cursorPitch: number
  /** Length of the note that would be written there. */
  cursorLength: number
  focused: boolean
  /** Letters of the computer keyboard, by the pitch they play. */
  letters: ReadonlyMap<number, string>
  /** Pitches that sound right now. */
  lit: ReadonlySet<number>
  /** Notes that sound right now. */
  playing: ReadonlySet<string>
  hoverPitch: number | null
  marquee: Marquee | null
}

const BLACK = new Set([1, 3, 6, 8, 10])
export const isBlack = (pitch: number) => BLACK.has(pitch % 12)

/** Half a pixel off, so that lines of one pixel stay sharp. */
const sharp = (x: number) => Math.round(x) + 0.5

/**
 * Draws the whole piano roll. Cheap enough to run on every change, a few
 * hundred notes take about two milliseconds, so nothing is cached between runs.
 */
export function paint(g: CanvasRenderingContext2D, scene: Scene, p: Palette): void {
  const { view } = scene
  const width = KEYS_WIDTH + view.width
  const bottom = RULER_HEIGHT + view.height
  g.clearRect(0, 0, width, bottom + FORCE_HEIGHT)
  g.textBaseline = 'middle'

  g.save()
  g.beginPath()
  g.rect(KEYS_WIDTH, RULER_HEIGHT, view.width, view.height)
  g.clip()
  paintRows(g, scene, p)
  paintGrid(g, scene, p, RULER_HEIGHT, bottom)
  for (const ghost of scene.ghosts) paintGhosts(g, scene, p, ghost)
  for (const note of scene.notes) paintNote(g, scene, p, note)
  paintCursor(g, scene, p)
  paintMarquee(g, scene, p)
  g.restore()

  paintForce(g, scene, p)
  paintRuler(g, scene, p)
  paintKeys(g, scene, p)
}

function paintRows(g: CanvasRenderingContext2D, { view, key, hoverPitch }: Scene, p: Palette): void {
  const top = pitchAt(view, RULER_HEIGHT)
  const low = pitchAt(view, RULER_HEIGHT + view.height)
  for (let pitch = low; pitch <= top; pitch++) {
    const y = yOf(view, pitch)
    // Rows of the key are light, everything else is dark. The root is lightest.
    const inKey = isInKey(pitch, key)
    g.fillStyle = p.color((pitch - key.root) % 12 === 0 ? 'row-key' : inKey ? 'row-white' : 'row-black')
    g.fillRect(KEYS_WIDTH, y, view.width, view.row)
    if (pitch === hoverPitch) {
      g.fillStyle = p.color('playhead')
      g.fillRect(KEYS_WIDTH, y, view.width, view.row)
    }
    g.fillStyle = p.color(pitch % 12 === 0 ? 'grid-beat' : 'grid-line')
    g.fillRect(KEYS_WIDTH, Math.round(y + view.row) - 1, view.width, 1)
  }
}

function paintGrid(
  g: CanvasRenderingContext2D,
  { view, timeSignature, end, grid }: Scene,
  p: Palette,
  from: number,
  to: number,
): void {
  const pulse = stepsPerPulse(timeSignature) * TICKS_PER_STEP
  const bar = ticksPerBar(timeSignature)
  const right = Math.min(end, tickAt(view, KEYS_WIDTH + view.width))
  const lines = (step: number, color: string, skip: number) => {
    // Lines closer than this would only be a grey haze.
    if (step * view.scale < 7) return
    g.fillStyle = p.color(color)
    for (let tick = Math.ceil(view.left / step) * step; tick <= right; tick += step) {
      if (skip && tick % skip === 0) continue
      g.fillRect(Math.round(xOf(view, tick)), from, 1, to - from)
    }
  }
  lines(grid, 'grid-line', pulse)
  lines(pulse, 'grid-beat', bar)
  g.fillStyle = p.color('grid-bar')
  for (let tick = Math.ceil(view.left / bar) * bar; tick <= right; tick += bar) {
    g.fillRect(Math.round(xOf(view, tick)), from, 1, to - from)
  }
  // What lies behind the end does not play.
  const x = xOf(view, end)
  if (x < KEYS_WIDTH + view.width) {
    g.fillStyle = p.color('ground')
    g.globalAlpha = 0.8
    g.fillRect(x + 1, from, KEYS_WIDTH + view.width - x, to - from)
    g.globalAlpha = 1
  }
}

const inSight = ({ left, scale, width }: Viewport, note: Note) =>
  note.start + note.duration > left && note.start < left + width / scale

function paintGhosts(
  g: CanvasRenderingContext2D,
  { view, end }: Scene,
  p: Palette,
  { color, notes }: Scene['ghosts'][number],
): void {
  g.fillStyle = p.color(`track-${color}`)
  g.globalAlpha = 0.24
  for (const note of notes) {
    if (note.start >= end || !inSight(view, note)) continue
    const x = xOf(view, note.start)
    g.fillRect(
      x + 1,
      yOf(view, note.pitch) + 1,
      Math.max(3, note.duration * view.scale - 2),
      view.row - 3,
    )
  }
  g.globalAlpha = 1
}

function paintNote(g: CanvasRenderingContext2D, scene: Scene, p: Palette, note: Note): void {
  const { view, color, selection, playing, key, end } = scene
  if (!inSight(view, note)) return
  const x = Math.round(xOf(view, note.start)) + 1
  const y = Math.round(yOf(view, note.pitch))
  const width = Math.max(3, Math.round(xOf(view, note.start + note.duration)) - x)
  const height = Math.max(4, Math.round(view.row) - 1)
  const isSelected = selection.has(note.id)
  const dim = note.start >= end ? 0.3 : 1

  // The body: dark metal below, the colour of the track on top as strong as the hit.
  g.globalAlpha = dim
  g.fillStyle = p.color('well')
  box(g, x, y, width, height)
  g.globalAlpha = dim * (playing.has(note.id) ? 1 : forceShare(note.velocity))
  g.fillStyle = p.color(`track-${color}`)
  box(g, x, y, width, height)
  if (note.chance < 100) {
    // Hatched like in the step grid: it may not play this time round.
    g.save()
    g.beginPath()
    g.rect(x, y, width, height)
    g.clip()
    g.globalAlpha = dim * 0.55
    g.strokeStyle = p.color('well')
    g.lineWidth = 2
    g.beginPath()
    for (let i = x - height; i < x + width; i += 6) {
      g.moveTo(i, y + height)
      g.lineTo(i + height, y)
    }
    g.stroke()
    g.restore()
  }
  g.globalAlpha = dim
  // A roll is cut into its hits.
  if (note.repeat > 1) {
    g.fillStyle = p.color('well')
    for (let i = 1; i < note.repeat; i++) {
      g.fillRect(Math.round(x + (i * width) / note.repeat) - 1, y, 2, height)
    }
  }
  if (playing.has(note.id)) {
    g.globalAlpha = 0.35
    g.fillStyle = p.color('flash')
    box(g, x, y, width, height)
    g.globalAlpha = dim
  }
  if (isSelected) {
    g.strokeStyle = p.color('flash')
    g.lineWidth = 2
    g.strokeRect(x + 1, y + 1, width - 2, height - 2)
  }
  if (width > 28 && height >= 13) {
    g.fillStyle = p.color('on-track')
    g.font = `600 ${Math.min(12, height - 3)}px ${p.font}`
    g.fillText(pitchLabel(note.pitch, key), x + 5, y + height / 2 + 0.5, width - 8)
  }
  g.globalAlpha = 1
}

function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  g.beginPath()
  g.roundRect(x, y, w, h, Math.min(2, w / 2))
  g.fill()
}

function paintCursor(g: CanvasRenderingContext2D, scene: Scene, p: Palette): void {
  const { view, cursor, cursorPitch, selection, focused } = scene
  const x = xOf(view, cursor)
  g.fillStyle = p.color('accent')
  g.fillRect(Math.round(x), RULER_HEIGHT, 1, view.height)
  // Shows where Enter would write, for those who work with the keyboard.
  if (!focused || selection.size) return
  g.strokeStyle = p.color('accent')
  g.lineWidth = 1
  g.strokeRect(
    sharp(x),
    sharp(yOf(view, cursorPitch)),
    Math.max(8, scene.cursorLength * view.scale) - 1,
    view.row - 2,
  )
}

function paintMarquee(g: CanvasRenderingContext2D, { view, marquee }: Scene, p: Palette): void {
  if (!marquee) return
  const x = xOf(view, marquee.from)
  const y = yOf(view, marquee.high)
  const width = (marquee.to - marquee.from) * view.scale
  const height = (marquee.high - marquee.low + 1) * view.row
  g.fillStyle = p.color('accent')
  g.globalAlpha = 0.14
  g.fillRect(x, y, width, height)
  g.globalAlpha = 1
  g.strokeStyle = p.color('accent')
  g.lineWidth = 1
  g.strokeRect(sharp(x), sharp(y), width, height)
}

function paintForce(g: CanvasRenderingContext2D, scene: Scene, p: Palette): void {
  const { view, notes, color, selection, end } = scene
  const top = RULER_HEIGHT + view.height
  const floor = top + FORCE_HEIGHT - 6
  g.save()
  g.beginPath()
  g.rect(KEYS_WIDTH, top, view.width, FORCE_HEIGHT)
  g.clip()
  g.fillStyle = p.color('row-black')
  g.fillRect(KEYS_WIDTH, top, view.width, FORCE_HEIGHT)
  g.fillStyle = p.color('grid-line')
  for (const mark of [32, 64, 96, 127])
    g.fillRect(KEYS_WIDTH, Math.round(forceY(view, mark)), view.width, 1)
  paintGrid(g, { ...scene, grid: Infinity }, p, top, top + FORCE_HEIGHT)
  // Notes that are selected stand in front, and the others step back.
  const ordered = [...notes].sort((a, b) => Number(selection.has(a.id)) - Number(selection.has(b.id)))
  for (const note of ordered) {
    if (note.start >= end || !inSight(view, note)) continue
    const x = Math.round(xOf(view, note.start)) + 2
    const y = Math.round(forceY(view, note.velocity))
    const quiet = selection.size > 0 && !selection.has(note.id)
    g.globalAlpha = quiet ? 0.35 : 1
    g.fillStyle = p.color(`track-${color}`)
    g.fillRect(x, y, 3, floor - y)
    g.fillRect(x - 2, y - 2, 7, 5)
    if (selection.has(note.id)) {
      g.fillStyle = p.color('flash')
      g.fillRect(x - 2, y - 2, 7, 2)
    }
  }
  g.globalAlpha = 1
  g.restore()
  g.fillStyle = p.color('line-strong')
  g.fillRect(0, top, KEYS_WIDTH + view.width, 1)
  // Head of the lane
  g.fillStyle = p.color('panel')
  g.fillRect(0, top + 1, KEYS_WIDTH, FORCE_HEIGHT)
  g.fillStyle = p.color('ink-2')
  g.font = `500 13px ${p.font}`
  g.fillText('Force', 10, top + 18)
}

function paintRuler(g: CanvasRenderingContext2D, scene: Scene, p: Palette): void {
  const { view, timeSignature, end, cursor } = scene
  const bar = ticksPerBar(timeSignature)
  const pulse = stepsPerPulse(timeSignature) * TICKS_PER_STEP
  g.fillStyle = p.color('ground')
  g.fillRect(0, 0, KEYS_WIDTH + view.width, RULER_HEIGHT)
  g.save()
  g.beginPath()
  g.rect(KEYS_WIDTH, 0, view.width, RULER_HEIGHT)
  g.clip()
  g.font = `500 14px ${p.stamp}`
  const beats = pulse * view.scale > 34
  for (let tick = Math.floor(view.left / pulse) * pulse; tick < end; tick += pulse) {
    const x = xOf(view, tick)
    if (x > KEYS_WIDTH + view.width) break
    const isBar = tick % bar === 0
    g.fillStyle = p.color(isBar ? 'grid-bar' : 'edge')
    g.fillRect(Math.round(x), isBar ? 4 : 16, 1, RULER_HEIGHT)
    if (!isBar && !beats) continue
    g.fillStyle = p.color(isBar ? 'ink' : 'ink-3')
    const number = Math.floor(tick / bar) + 1
    g.fillText(isBar ? String(number) : `${number}.${(tick % bar) / pulse + 1}`, x + 5, 12)
  }
  const x = Math.round(xOf(view, cursor))
  g.fillStyle = p.color('accent')
  g.beginPath()
  g.moveTo(x - 5, RULER_HEIGHT - 8)
  g.lineTo(x + 6, RULER_HEIGHT - 8)
  g.lineTo(x + 0.5, RULER_HEIGHT)
  g.fill()
  g.restore()
  g.fillStyle = p.color('line-strong')
  g.fillRect(0, RULER_HEIGHT - 1, KEYS_WIDTH + view.width, 1)
}

function paintKeys(g: CanvasRenderingContext2D, scene: Scene, p: Palette): void {
  const { view, key, lit, color, hoverPitch } = scene
  const bottom = RULER_HEIGHT + view.height
  g.save()
  g.beginPath()
  g.rect(0, RULER_HEIGHT, KEYS_WIDTH, view.height)
  g.clip()
  const top = pitchAt(view, RULER_HEIGHT)
  const low = pitchAt(view, bottom)
  for (let pitch = low; pitch <= top; pitch++) {
    const y = yOf(view, pitch)
    const black = isBlack(pitch)
    // White keys fill their row. That keeps every key in line with its notes.
    g.fillStyle = lit.has(pitch) ? p.color(`track-${color}`) : black ? '#d9e0e5' : '#eef2f4'
    g.fillRect(0, y, KEYS_WIDTH - 1, view.row)
    if (black) {
      g.fillStyle = lit.has(pitch) ? p.color(`track-${color}`) : '#1b2329'
      g.fillRect(0, y + 0.5, KEYS_WIDTH * 0.58, view.row - 1)
    }
    // Between E and F and between B and C two white keys meet, else a black one splits the row.
    g.fillStyle = 'rgb(20 28 34 / 0.35)'
    if (pitch % 12 === 0 || pitch % 12 === 5) g.fillRect(0, Math.round(y + view.row) - 1, KEYS_WIDTH, 1)
    else if (black) g.fillRect(KEYS_WIDTH * 0.58, Math.round(y + view.row / 2), KEYS_WIDTH, 1)
    if (pitch === hoverPitch && !lit.has(pitch)) {
      g.fillStyle = 'rgb(20 28 34 / 0.16)'
      g.fillRect(0, y, KEYS_WIDTH, view.row)
    }
    const letter = view.row >= 11 && scene.letters.get(pitch)
    if (letter) {
      g.fillStyle = lit.has(pitch) ? p.color('on-track') : black ? '#eef2f4' : '#11171b'
      g.font = `600 ${Math.min(12, view.row - 1)}px ${p.font}`
      g.fillText(letter, 8, y + view.row / 2 + 0.5)
    }
    const named =
      pitch % 12 === 0 || pitch === hoverPitch || (view.row >= 15 && isInKey(pitch, key) && !black)
    if (!named || view.row < 9) continue
    g.fillStyle = lit.has(pitch) ? p.color('on-track') : pitch % 12 === 0 ? '#11171b' : '#5a6973'
    g.font = `${pitch % 12 === 0 ? 600 : 500} ${Math.min(12, view.row - 1)}px ${p.font}`
    g.textAlign = 'right'
    g.fillText(pitchLabel(pitch, key), KEYS_WIDTH - 6, y + view.row / 2 + 0.5)
    g.textAlign = 'left'
  }
  g.restore()
  g.fillStyle = p.color('line-strong')
  g.fillRect(KEYS_WIDTH - 1, RULER_HEIGHT, 1, view.height + FORCE_HEIGHT)
}
