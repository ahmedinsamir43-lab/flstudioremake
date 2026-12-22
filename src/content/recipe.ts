import { createTrack, defaultPitch } from '../core/commands'
import { newId } from '../core/id'
import {
  SCHEMA_VERSION,
  TICKS_PER_STEP,
  type MusicalKey,
  type Note,
  type Project,
  type TimeSignature,
} from '../core/schema'
import { stepsPerBar } from '../core/timing'
import { findSound } from '../library/catalog'

/**
 * Compact notation for the grooves we ship.
 *
 * Drums: one character per 16th, `.` is a rest and 1 to 9 is how hard the hit
 * is. Spaces are only there for reading.
 *
 * Tonal parts: `[step, interval, force]`, with the interval in semitones from
 * the key's root note closest to the sound.
 */
export type Part = string | readonly (readonly [step: number, interval: number, force: number])[]

export interface RecipeTrack {
  name: string
  sound: string
  gainDb?: number
  pan?: number
  chokeGroup?: string
  length?: number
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
    track.instrument.length = spec.length ?? 1
    return { slot, sound, track }
  })

  const patterns = recipe.patterns.map((source) => {
    const steps = source.bars * stepsPerBar(timeSignature)
    const lanes: Record<string, Note[]> = {}
    for (const [slot, part] of Object.entries(source.parts)) {
      const target = tracks.find((t) => t.slot === slot)
      if (!target) throw new Error(`Recipe ${recipe.id} has a part for unknown track ${slot}`)
      const root = defaultPitch(target.sound, recipe.key)
      const hits =
        typeof part === 'string'
          ? [...part.replaceAll(' ', '')].flatMap((char, step) =>
              char === '.' ? [] : [[step, 0, Number(char)] as const],
            )
          : part
      lanes[target.track.id] = hits.map(([step, interval, force]) => {
        if (step >= steps) throw new Error(`Recipe ${recipe.id}: ${slot} has a hit after the end`)
        return {
          id: newId(),
          start: step * TICKS_PER_STEP,
          duration: TICKS_PER_STEP,
          pitch: root + interval,
          velocity: velocityOf(force),
        }
      })
    }
    return { id: newId(), name: source.name, bars: source.bars, lanes }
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
