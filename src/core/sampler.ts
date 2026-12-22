import type { SamplerInstrument, Span } from './schema'
import { clamp } from './timing'

/** Cutting and looping a recording. Everything here is a change to the sampler, never to the audio. */

/** Shortest stretch that can be left, as a share of the recording. */
export const SPAN_MIN = 0.001

type Changes = Partial<Omit<SamplerInstrument, 'type' | 'soundId'>>

const moveEdge = (span: Span, edge: keyof Span, to: number, within: Span): Span =>
  edge === 'start'
    ? { ...span, start: clamp(to, within.start, span.end - SPAN_MIN) }
    : { ...span, end: clamp(to, span.start + SPAN_MIN, within.end) }

const WHOLE: Span = { start: 0, end: 1 }

/** The loop has to stay inside of what is played. If nothing is left of it, it goes. */
function loopWithin(loop: Span | null, region: Span): Span | null {
  if (!loop) return null
  const start = Math.max(loop.start, region.start)
  const end = Math.min(loop.end, region.end)
  return end - start >= SPAN_MIN ? { start, end } : null
}

export function moveRegion({ region, loop }: SamplerInstrument, edge: keyof Span, to: number): Changes {
  const next = moveEdge(region, edge, to, WHOLE)
  return { region: next, loop: loopWithin(loop, next) }
}

export function moveLoop({ region, loop }: SamplerInstrument, edge: keyof Span, to: number): Changes {
  return loop ? { loop: moveEdge(loop, edge, to, region) } : {}
}

/** A loop only makes sense while notes are held, so that is switched on with it. */
export function toggleLoop({ region, loop }: SamplerInstrument): Changes {
  if (loop) return { loop: null }
  const length = region.end - region.start
  return { loop: { start: region.start + length * 0.4, end: region.end }, gate: true, length: 1 }
}

/** Everything the sample editor can change, back to how the recording is. */
export const uncut = (): Changes => ({
  region: { ...WHOLE },
  loop: null,
  reverse: false,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
})

/** The closest place to cut without a click: where the wave crosses zero. */
export function snapToZero(data: Float32Array, at: number, reach: number): number {
  const centre = clamp(Math.round(at), 0, data.length)
  const crosses = (i: number) => i <= 0 || i >= data.length || data[i - 1]! < 0 !== data[i]! < 0
  for (let distance = 0; distance <= reach; distance++) {
    if (crosses(centre - distance)) return Math.max(0, centre - distance)
    if (crosses(centre + distance)) return Math.min(data.length, centre + distance)
  }
  return centre
}
