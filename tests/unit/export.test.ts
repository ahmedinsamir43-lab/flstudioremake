import { describe, expect, it } from 'vitest'
import { createAudioClip, createPatternClip, putClips, updateRow } from '../../src/core/arrangement'
import { createAutomationClip } from '../../src/core/automation'
import { addTrack, createTrack } from '../../src/core/commands'
import { createEffect } from '../../src/core/effects'
import { estimateSize, EXPORT_DEFAULTS, rateOf, readExportSettings } from '../../src/core/exportSettings'
import { encodeId3 } from '../../src/core/id3'
import { decodeMidi, encodeMidi } from '../../src/core/midi'
import { songToMidi } from '../../src/core/midiSong'
import {
  addChannel,
  duckUnder,
  findChannel,
  insertEffect,
  MASTER,
  openPaths,
  routeChannel,
  setSend,
  updateMixerChannel,
} from '../../src/core/mixer'
import type { Project } from '../../src/core/schema'
import { stemProject, stemsOf } from '../../src/core/stems'
import { setStep } from '../../src/core/steps'
import { encodeWav, wavFrames, wavHeader } from '../../src/core/wav'
import { crc32, zipFrame } from '../../src/core/zip'
import { drum, emptyProject } from './helpers'

const BAR = 1920
const bytes = (text: string) => new TextEncoder().encode(text)

describe('ZIP', () => {
  it('knows the checksum that everybody knows', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926)
    expect(crc32(bytes('6789'), crc32(bytes('12345')))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('has a directory that leads to every file', () => {
    const files = [
      { name: '01 Kick.wav', data: bytes('boom') },
      { name: '02 Flöte.wav', data: bytes('piep piep') },
    ]
    const entries = files.map(({ name, data }) => ({ name, size: data.length, crc: crc32(data) }))
    const { heads, end } = zipFrame(entries, new Date(2026, 11, 22, 13, 37, 20))
    const zip = Uint8Array.from([...files.flatMap(({ data }, i) => [...heads[i]!, ...data]), ...end])
    const view = new DataView(zip.buffer)
    const tail = zip.length - 22
    expect(view.getUint32(tail, true)).toBe(0x06054b50)
    expect(view.getUint16(tail + 10, true)).toBe(2)
    let at = view.getUint32(tail + 16, true)
    expect(at + view.getUint32(tail + 12, true)).toBe(tail)
    for (const { name, data } of files) {
      expect(view.getUint32(at, true)).toBe(0x02014b50)
      const length = view.getUint16(at + 28, true)
      expect(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + length))).toBe(name)
      const from = view.getUint32(at + 42, true)
      expect(view.getUint32(from, true)).toBe(0x04034b50)
      const start = from + 30 + view.getUint16(from + 26, true)
      expect(zip.subarray(start, start + data.length)).toEqual(data)
      expect(view.getUint32(from + 14, true)).toBe(crc32(data))
      const day = view.getUint16(from + 12, true)
      expect([(day >> 9) + 1980, (day >> 5) & 15, day & 31]).toEqual([2026, 12, 22])
      at += 46 + length
    }
  })
})

describe('the tag of an MP3', () => {
  it('says how long it is, and holds title and tempo', () => {
    const tag = encodeId3({ title: 'Nachtschicht ♭', bpm: 146.4 })
    expect(new TextDecoder().decode(tag.subarray(0, 3))).toBe('ID3')
    const size = [6, 7, 8, 9].reduce((sum, i) => sum * 128 + tag[i]!, 0)
    expect(size).toBe(tag.length - 10)
    const text = new TextDecoder('utf-16le').decode(tag.subarray(10 + 13, 10 + 13 + 28))
    expect(text).toBe('Nachtschicht ♭')
    expect(new TextDecoder('utf-16le').decode(tag.slice(10 + 13 + 28 + 13).subarray(0, 6))).toBe('146')
  })
})

describe('WAV in pieces', () => {
  it.each([16, 24, 32] as const)('is the same file as in one go, with %i bits', (depth) => {
    const wave = [0, 1].map((side) => Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / (9 + side)) * 0.9))
    const write = wavFrames(wave, depth)
    const pieces = [wavHeader(2, 1000, 48000, depth), write(0, 300), write(300, 301), write(301, 1000)]
    expect(Uint8Array.from(pieces.flatMap((p) => [...p]))).toEqual(encodeWav(wave, 48000, depth))
  })
})

describe('settings', () => {
  it('survive nonsense from an old version', () => {
    expect(readExportSettings(undefined)).toEqual(EXPORT_DEFAULTS)
    expect(readExportSettings({ format: 'ogg', depth: 16, kbps: '320', ending: 'cut' })).toEqual({
      ...EXPORT_DEFAULTS,
      depth: 16,
      ending: 'cut',
    })
  })

  it('know what a file will weigh', () => {
    const wav = { ...EXPORT_DEFAULTS, sampleRate: 96000 } as const
    expect(estimateSize(wav, 10)).toBe(44 + 96000 * 10 * 2 * 3)
    const mp3 = { ...wav, format: 'mp3', kbps: 192 } as const
    expect(rateOf(mp3)).toBe(48000)
    expect(estimateSize(mp3, 10)).toBe(240_000)
  })
})

/** Kick, snare and bass, each with one hit on the first beat, and a pattern clip on the first row. */
function band() {
  let project = emptyProject()
  for (const name of ['kick', 'snare', 'bass', 'idle']) project = addTrack(project, createTrack(drum(name)))
  const pattern = project.patterns[0]!.id
  for (const [i, step] of [0, 4, 0].entries())
    project = setStep(project, pattern, project.tracks[i]!.id, step, { velocity: 100, pitch: 60 })
  const row = project.arrangement.rows[0]!.id
  project = putClips(project, [createPatternClip(project, project.patterns[0]!, row, 0)])
  const id = (i: number) => project.tracks[i]!.channelId
  return { project, id, range: { from: 0, to: BAR } }
}
const names = (project: Project, range = { from: 0, to: BAR }) => stemsOf(project, range).map((s) => s.name)

describe('stems', () => {
  it('are the channels that sound', () => {
    const { project, id, range } = band()
    expect(names(project)).toEqual(['kick', 'snare', 'bass'])
    expect(stemsOf(project, { pattern: project.patterns[0]! })).toHaveLength(3)
    expect(names(project, { from: 4 * BAR, to: 5 * BAR })).toEqual([])
    expect(names(updateMixerChannel(project, id(1), { mute: true }))).toEqual(['kick', 'bass'])
    expect(stemsOf(updateMixerChannel(project, id(1), { solo: true }), range)).toHaveLength(1)
  })

  it('offer groups as well, and rows with recordings', () => {
    const { project, id } = band()
    const { project: more, channel } = addChannel(project, 'group')!
    const grouped = routeChannel(more, id(0), channel.id)
    const kinds = stemsOf(grouped, { from: 0, to: BAR }).map((s) => s.kind)
    expect(kinds.filter((k) => k === 'group')).toHaveLength(1)
    const row = project.arrangement.rows[1]!.id
    const recorded = putClips(project, [createAudioClip('own.a1', 1, row, 0)])
    expect(names(recorded)).toHaveLength(4)
    expect(names(updateRow(recorded, row, { mute: true }))).toHaveLength(3)
  })

  it('leave out what they do not need, and the effects of the master', () => {
    const { project, id } = band()
    const loud = { ...project, master: { gainDb: -6, effects: [createEffect('limiter')] } }
    const stem = stemProject(loud, id(2))
    expect(stem.tracks.map((t) => t.name)).toEqual(['bass'])
    expect(stem.master).toEqual({ gainDb: -6, effects: [] })
    expect(stem.mixer).toHaveLength(project.mixer.length)
    const isOpen = openPaths(stem)
    expect(isOpen(findChannel(stem, id(2))!, null)).toBe(true)
    expect(isOpen(findChannel(stem, id(0))!, null)).toBe(false)
  })

  it('keep what ducks them, on every way they take', () => {
    const { project, id } = band()
    const ducked = duckUnder(project, id(2), id(0))
    expect(stemProject(ducked, id(2)).tracks.map((t) => t.name)).toEqual(['kick', 'bass'])
    expect(stemProject(ducked, id(1)).tracks.map((t) => t.name)).toEqual(['snare'])
    const reverb = project.mixer.find((c) => c.kind === 'return')!.id
    const room = duckUnder(setSend(project, id(1), reverb, -6), reverb, id(0))
    expect(stemProject(room, id(1)).tracks.map((t) => t.name)).toEqual(['kick', 'snare'])
    // Others that send into the same reverb are not on the way.
    const both = setSend(room, id(2), reverb, -6)
    expect(stemProject(both, id(1)).tracks.map((t) => t.name)).toEqual(['kick', 'snare'])
  })

  it('keep what cuts them short', () => {
    const { project, id } = band()
    const tracks = project.tracks.map((t, i) => (i < 2 ? { ...t, chokeGroup: 'hats' } : t))
    const hats = { ...project, tracks }
    expect(stemProject(hats, id(0)).tracks.map((t) => t.name)).toEqual(['kick', 'snare'])
    expect(stemProject(hats, id(2)).tracks.map((t) => t.name)).toEqual(['bass'])
  })

  it('fade out with the master, but leave its effects alone', () => {
    const { project, id } = band()
    const filter = createEffect('filter')
    const loud = insertEffect(project, MASTER, filter)
    const curve = (effectId: string | null, param: string, start: number) =>
      createAutomationClip(loud, { channelId: MASTER, effectId, param }, loud.arrangement.rows[1]!.id, start, BAR)
    const song = putClips(loud, [curve(null, 'gainDb', 0), curve(filter.id, 'cutoff', BAR)])
    expect(song.arrangement.clips.filter((c) => c.type === 'automation')).toHaveLength(2)
    const kept = stemProject(song, id(0)).arrangement.clips.filter((c) => c.type === 'automation')
    expect(kept.map((c) => c.start)).toEqual([0])
  })

  it('of a group bring along everybody in it', () => {
    const { project, id } = band()
    const { project: more, channel } = addChannel(project, 'group')!
    const grouped = [0, 1].reduce((p, i) => routeChannel(p, id(i), channel.id), more)
    const pressed = insertEffect(grouped, channel.id, createEffect('compressor'))
    expect(stemProject(pressed, channel.id).tracks.map((t) => t.name)).toEqual(['kick', 'snare'])
  })
})

describe('a song as MIDI', () => {
  it('has every note where it is heard', () => {
    const { project } = band()
    const row = project.arrangement.rows[0]!.id
    const clip = createPatternClip(project, project.patterns[0]!, row, 2 * BAR)
    const song = putClips(project, [{ ...clip, length: 1.5 * BAR }])
    const midi = decodeMidi(encodeMidi(songToMidi(song, { from: 0, to: 4 * BAR }, () => null)))
    const starts = midi.parts.map((p) => p.notes.map((n) => n.start))
    expect(starts).toEqual([
      [0, 2 * BAR, 3 * BAR],
      [480, 2 * BAR + 480, 3 * BAR + 480],
      [0, 2 * BAR, 3 * BAR],
    ])
    // A range counts from its own start.
    const part = songToMidi(song, { from: 2 * BAR, to: 3 * BAR }, () => null)
    expect(part.parts[0]!.notes.map((n) => n.start)).toEqual([0])
  })
})
