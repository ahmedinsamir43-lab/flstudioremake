import type { Pattern, TimeSignature, Track } from '../../core/schema'
import { patternTicks } from '../../core/timing'
import { forceShare } from '../../ui/force'

/**
 * What a clip shows inside. As pictures and not as elements: a pattern that
 * repeats fifty times is one small image that the browser tiles by itself. They
 * are used as masks, so their colour comes from the clip and from the theme.
 */

const asImage = (width: number, height: number, content: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="none">${content}</svg>`,
  )}")`

const round = (value: number) => Math.round(value * 10) / 10

const prints = new WeakMap<Pattern, { tracks: string; image: string }>()

/** All notes of a pattern, one line per track that plays, high notes on top. */
export function printOf(
  pattern: Pattern,
  tracks: readonly Track[],
  timeSignature: TimeSignature,
): string {
  const length = patternTicks(pattern, timeSignature)
  const key = `${tracks.map((t) => t.id).join()}-${length}`
  const known = prints.get(pattern)
  if (known?.tracks === key) return known.image

  const lanes = tracks
    .map((track) => (pattern.lanes[track.id] ?? []).filter((note) => note.start < length))
    .filter((notes) => notes.length > 0)
  const row = 100 / Math.max(lanes.length, 3)
  const marks = lanes.flatMap((notes, index) => {
    const pitches = notes.map((n) => n.pitch)
    const top = Math.max(...pitches)
    const range = top - Math.min(...pitches)
    const inner = row * 0.8
    const size = range === 0 ? inner : Math.max(inner / (range + 1), inner / 6)
    return notes.map((note) => {
      const y =
        index * row + row * 0.1 + (range === 0 ? 0 : ((top - note.pitch) / range) * (inner - size))
      const width = Math.max(10, note.duration - 16)
      return `<rect x="${note.start}" y="${round(y)}" width="${width}" height="${round(size)}" opacity="${round(forceShare(note.velocity))}"/>`
    })
  })
  const image = asImage(length, 100, marks.join(''))
  prints.set(pattern, { tracks: key, image })
  return image
}

const waves = new WeakMap<readonly number[], string>()

/** The outline of a recording, as long as the whole of it. */
export function waveOf(peaks: readonly number[]): string {
  const known = waves.get(peaks)
  if (known) return known
  const loudest = Math.max(0.01, ...peaks)
  const height = (p: number) => Math.max(0.8, (p / loudest) * 48)
  const last = Math.max(1, peaks.length - 1)
  const top = peaks.map((p, x) => `${x},${round(50 - height(p))}`)
  const bottom = peaks.map((p, x) => `${x},${round(50 + height(p))}`).reverse()
  const image = asImage(last, 100, `<polygon points="${[...top, ...bottom].join(' ')}"/>`)
  waves.set(peaks, image)
  return image
}
