import { createPattern, createTrack, defaultPitch } from '../core/commands'
import { newId } from '../core/id'
import {
  CHANCE_MAX,
  SCHEMA_VERSION,
  type Division,
  type MusicalKey,
  type Pattern,
  type Project,
  type TimeSignature,
  type TrackColor,
} from '../core/schema'
import { laneGrid } from '../core/grid'
import { findSound } from '../library/catalog'

/**
 * Compact notation for the grooves we ship.
 *
 * Drums: one character per 16th, `.` is a rest and 1 to 9 is how hard the hit
 * is. Every `'` behind a hit adds one to its roll, `7''` is three hits in the
 * time of one. A `?` behind it means that it plays every other time. Spaces are
 * only there for reading. Drums on another grid name it: `{ grid, steps }`.
 *
 * Tonal parts: `[step, interval, force]`, with the interval in semitones from
 * the key's root note closest to the sound. A fourth number is the length in
 * steps, which matters for sounds that hold. Without it a note is one step long.
 */
export type Part =
  | string
  | { grid: Division; steps: string }
  | readonly (readonly [step: number, interval: number, force: number, length?: number])[]

export interface RecipeTrack {
  name: string
  sound: string
  gainDb?: number
  pan?: number
  chokeGroup?: string
  length?: number
  color?: TrackColor
}

export interface Recipe {
  id: string
  name: string
  /** One line on what makes this groove tick. */
  hint: string
  bpm: number
  swing?: number
  key: MusicalKey
  timeSignature?: TimeSignature
  tracks: Record<string, RecipeTrack>
  patterns: readonly { name: string; bars: number; parts: Record<string, Part> }[]
}

interface Hit {
  step: number
  interval: number
  force: number
  /** In steps. */
  length: number
  repeat: number
  chance: number
}

/** The hits of a part and how many steps it is long, if it says so. */
export function readPart(part: Part): { grid: Division; hits: Hit[]; length: number | null } {
  if (typeof part !== 'string' && !('steps' in part)) {
    const hits = part.map(([step, interval, force, length = 1]) => ({
      step,
      interval,
      force,
      length,
      repeat: 1,
      chance: CHANCE_MAX,
    }))
    return { grid: '1/16', hits, length: null }
  }
  const { grid, steps } = typeof part === 'string' ? { grid: '1/16' as const, steps: part } : part
  const cells = steps.replaceAll(' ', '').match(/\.|[1-9]'*\??|[^]/g) ?? []
  const hits = cells.flatMap((cell, step) => {
    if (cell === '.') return []
    const force = Number(cell[0])
    if (!force) throw new Error(`Cannot read ${cell} in ${steps}`)
    const repeat = cell.split("'").length
    return [
      { step, interval: 0, force, length: 1, repeat, chance: cell.endsWith('?') ? 50 : CHANCE_MAX },
    ]
  })
  return { grid, hits, length: cells.length }
}

/** One chord for a tonal part: `chord(16, 8, 5, [0, 3, 7])` holds three notes for eight steps. */
export const chord = (step: number, length: number, force: number, intervals: readonly number[]) =>
  intervals.map((interval) => [step, interval, force, length] as const)

const velocityOf = (force: number) => Math.round((force / 9) * 127)

export function buildProject(recipe: Recipe, name = recipe.name): Project {
  const timeSignature = recipe.timeSignature ?? { beats: 4, unit: 4 }
  const tracks = Object.entries(recipe.tracks).map(([slot, spec]) => {
    const sound = findSound(spec.sound)
    if (!sound) throw new Error(`Recipe ${recipe.id} uses unknown sound ${spec.sound}`)
    const track = createTrack(sound, spec.name)
    track.channel.gainDb = spec.gainDb ?? 0
    track.channel.pan = spec.pan ?? 0
    track.chokeGroup = spec.chokeGroup ?? null
    if (spec.color) track.color = spec.color
    if (track.instrument.type === 'sampler') track.instrument.length = spec.length ?? 1
    return { slot, sound, track }
  })

  const patterns = recipe.patterns.map((source) => {
    const pattern: Pattern = createPattern(source.name, source.bars)
    for (const [slot, part] of Object.entries(source.parts)) {
      const target = tracks.find((t) => t.slot === slot)
      if (!target) throw new Error(`Recipe ${recipe.id} has a part for unknown track ${slot}`)
      const { id } = target.track
      const { grid: division, hits } = readPart(part)
      if (division !== '1/16') pattern.divisions[id] = division
      const { cells, cellTicks } = laneGrid(pattern, id, timeSignature)
      const root = defaultPitch(target.sound, recipe.key)
      pattern.lanes[id] = hits.map(({ step, interval, force, length, repeat, chance }) => {
        if (step + length > cells)
          throw new Error(`Recipe ${recipe.id}: ${slot} has a note past the end`)
        return {
          id: newId(),
          start: step * cellTicks,
          duration: length * cellTicks,
          pitch: root + interval,
          velocity: velocityOf(force),
          repeat,
          chance,
        }
      })
    }
    return pattern
  })

  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId(),
    name,
    createdAt: Date.now(),
    bpm: recipe.bpm,
    timeSignature,
    key: recipe.key,
    swing: recipe.swing ?? 50,
    tracks: tracks.map((t) => t.track),
    patterns,
    master: { gainDb: 0 },
  }
}
