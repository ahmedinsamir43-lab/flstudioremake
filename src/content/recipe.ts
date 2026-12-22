import { createArrangement, createAudioClip, createPatternClip, putClips, SECTION_KINDS } from '../core/arrangement'
import { createAutomationClip } from '../core/automation'
import { createPattern, createTrack, defaultPitch, patternColor } from '../core/commands'
import { createEffect, EFFECT_PRESETS, type Effect, type EffectType } from '../core/effects'
import { newId } from '../core/id'
import { createChannel, createReturns, duckUnder, findChannel } from '../core/mixer'
import {
  CHANCE_MAX,
  SCHEMA_VERSION,
  type Clip,
  type Division,
  type MixerChannel,
  type MusicalKey,
  type Pattern,
  type Project,
  type Row,
  type Section,
  type TimeSignature,
  type TrackColor,
} from '../core/schema'
import { laneGrid } from '../core/grid'
import { secondsToTicks, ticksPerBar } from '../core/timing'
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

/** An effect with one of its presets. */
export type RecipeEffect = readonly [type: EffectType, preset: string]

export interface RecipeTrack {
  name: string
  sound: string
  gainDb?: number
  pan?: number
  chokeGroup?: string
  length?: number
  color?: TrackColor
  effects?: readonly RecipeEffect[]
  /** How much of it goes to the returns, in decibels. */
  reverb?: number
  delay?: number
  /** The track that turns this one down whenever it plays. */
  duck?: string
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
  /** Tracks that go through one channel together. */
  groups?: readonly {
    name: string
    color: TrackColor
    tracks: readonly string[]
    gainDb?: number
    effects?: readonly RecipeEffect[]
  }[]
  patterns: readonly { name: string; bars: number; parts: Record<string, Part> }[]
  song?: RecipeSong
}

/** What the patterns add up to. */
export interface RecipeSong {
  /** One part after the other. A pattern repeats until its part is over. */
  parts: readonly { section: string; pattern: string; bars: number }[]
  /**
   * Recordings on a row of their own. `at` counts bars from the start, and one
   * that leads in ends there instead of starting there.
   */
  effects?: readonly { sound: string; seconds: number; at: number; leadsIn?: boolean; gainDb?: number }[]
  /** Knobs of effects that move. The points count bars from the start of the curve. */
  curves?: readonly {
    track: string
    effect: EffectType
    param: string
    at: number
    bars: number
    points: readonly (readonly [bar: number, value: number, bend?: number])[]
  }[]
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

function effectOf([type, name]: RecipeEffect): Effect {
  const preset = EFFECT_PRESETS[type].find((p) => p.name === name)
  if (!preset) throw new Error(`There is no preset ${name} for ${type}`)
  return createEffect(type, preset.params)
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
    if (spec.color) track.color = spec.color
    if (track.instrument.type === 'sampler') track.instrument.length = spec.length ?? 1
    return { slot, sound, track }
  })

  const patterns = recipe.patterns.map((source, index) => {
    const pattern: Pattern = createPattern(source.name, source.bars, patternColor(index))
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

  const [reverb, delay] = createReturns() as [MixerChannel, MixerChannel]
  const groups = (recipe.groups ?? []).map(({ tracks: members, effects = [], ...group }) => ({
    members,
    channel: createChannel('group', { ...group, effects: effects.map(effectOf) }),
  }))
  const inserts = tracks.map(({ slot, track }) => {
    const spec = recipe.tracks[slot]!
    return createChannel('insert', {
      id: track.channelId,
      effects: (spec.effects ?? []).map(effectOf),
      output: groups.find((g) => g.members.includes(slot))?.channel.id ?? null,
      sends: {
        ...(spec.reverb !== undefined && { [reverb.id]: spec.reverb }),
        ...(spec.delay !== undefined && { [delay.id]: spec.delay }),
      },
    })
  })

  let project: Project = {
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
    arrangement: createArrangement(),
    mixer: [...inserts, ...groups.map((g) => g.channel), reverb, delay],
    master: { gainDb: 0, effects: [] },
  }
  const channelOf = (slot: string) => tracks.find((t) => t.slot === slot)!.track.channelId
  for (const [slot, { duck }] of Object.entries(recipe.tracks)) {
    if (duck) project = duckUnder(project, channelOf(slot), channelOf(duck))
  }
  if (!recipe.song) return project
  return addCurves(arrange(project, recipe.song), recipe.song, channelOf)
}

function addCurves(project: Project, { curves = [] }: RecipeSong, channelOf: (slot: string) => string): Project {
  if (!curves.length) return project
  const bar = ticksPerBar(project.timeSignature)
  const [beat, fx, row, ...rest] = project.arrangement.rows as [Row, Row, Row, ...Row[]]
  const clips = curves.map(({ track, effect: type, param, at, bars, points }) => {
    const channelId = channelOf(track)
    const effect = findChannel(project, channelId)?.effects.find((e) => e.type === type)
    if (!effect) throw new Error(`The song of ${project.name} moves an unknown effect of ${track}`)
    const target = { channelId, effectId: effect.id, param }
    return {
      ...createAutomationClip(project, target, row.id, at * bar, bars * bar),
      points: points.map(([from, value, bend = 0]) => ({ at: from * bar, value, bend })),
    }
  })
  const rows = [beat, fx, { ...row, name: 'Automation' }, ...rest]
  return putClips({ ...project, arrangement: { ...project.arrangement, rows } }, clips)
}

function arrange(project: Project, { parts, effects = [] }: RecipeSong): Project {
  const bar = ticksPerBar(project.timeSignature)
  const [beat, fx, ...rest] = project.arrangement.rows as [Row, Row, ...Row[]]
  const rows = [{ ...beat, name: 'Beat' }, { ...fx, name: 'Effects' }, ...rest]
  const sections: Section[] = []
  const clips: Clip[] = []
  let start = 0
  for (const { section, pattern: name, bars } of parts) {
    const pattern = project.patterns.find((p) => p.name === name)
    if (!pattern) throw new Error(`The song of ${project.name} uses unknown pattern ${name}`)
    const length = bars * bar
    const color = SECTION_KINDS.find((kind) => kind.name === section)?.color ?? pattern.color
    sections.push({ id: newId(), name: section, color, start, length })
    clips.push({ ...createPatternClip(project, pattern, beat.id, start), length })
    start += length
  }
  for (const { sound, seconds, at, leadsIn, gainDb = 0 } of effects) {
    const from = at * bar - (leadsIn ? Math.round(secondsToTicks(seconds, project.bpm)) : 0)
    clips.push({ ...createAudioClip(sound, seconds, fx.id, from), gainDb })
  }
  return putClips({ ...project, arrangement: { ...project.arrangement, rows, sections } }, clips)
}
