import { afterEach, describe, expect, it } from 'vitest'
import {
  addTrack,
  createInstrument,
  createTrack,
  setTrackSound,
  updateBass,
  updateSampler,
} from '../../src/core/commands'
import { moveLoop, moveRegion, snapToZero, toggleLoop, uncut } from '../../src/core/sampler'
import { instrumentSchema, type SamplerInstrument } from '../../src/core/schema'
import { sharesNotes } from '../../src/core/music'
import { encodeWav } from '../../src/core/wav'
import {
  findSound,
  getLibrary,
  searchSounds,
  setOwnSounds,
  subscribeLibrary,
} from '../../src/library/catalog'
import { describeSample } from '../../src/library/describe'
import { soundOf } from '../../src/library/ownSounds'
import { detectPitch } from '../../src/library/pitch'
import { emptyProject, sampleInfo } from './helpers'

const RATE = 44100
const wave = (seconds: number, at: (t: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => at(i / RATE))
const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)

describe('detectPitch', () => {
  it.each([28, 36, 45.3, 52, 60, 69, 76.5, 84, 91])('finds %s in a sound with overtones', (pitch) => {
    const f = hertz(pitch) * 2 * Math.PI
    const note = wave(
      1.2,
      (t) =>
        (Math.sin(f * t) * 0.5 + Math.sin(2 * f * t) * 0.4 + Math.sin(3 * f * t) * 0.3) *
        Math.exp(-2 * t),
    )
    expect(Math.abs(detectPitch(note, RATE)! - pitch)).toBeLessThan(0.15)
  })

  it('says nothing about noise, silence, sweeps and clicks', () => {
    let state = 1
    const noise = () => {
      state = (state * 16807) % 2147483647
      return (state / 2147483647) * 2 - 1
    }
    expect(detectPitch(wave(1, noise), RATE)).toBeNull()
    expect(
      detectPitch(
        wave(1, () => 0),
        RATE,
      ),
    ).toBeNull()
    expect(
      detectPitch(
        wave(1.5, (t) => Math.sin(2 * Math.PI * (200 * t + 400 * t * t))),
        RATE,
      ),
    ).toBeNull()
    expect(
      detectPitch(
        wave(0.03, (t) => Math.sin(900 * t)),
        RATE,
      ),
    ).toBeNull()
  })
})

describe('describeSample', () => {
  const describeFile = (path: string, seconds = 0.5, pitch: number | null = null) => {
    const folders = path.split('/')
    return describeSample(folders.pop()!, folders, { seconds, pitch })
  }

  it.each([
    ['KICK_01.wav', 'Kicks', false],
    ['Big Kick 808 style.wav', '808', true],
    ['Drums/Hats/tight 3.wav', 'Hi-hats', false],
    ['OpenHat_long.wav', 'Hi-hats', false],
    ['vox_chop-Am.mp3', 'Vocals', false],
    ['Pack/One Shots/warm_pad_C.wav', 'Pads', true],
    ['Pack/thing.wav', 'One-shots', false],
    ['Drum Loop 90.wav', 'Loops', false],
    ['Reese Bass F1.wav', 'Basses', true],
  ])('files %s under %s', (path, category, pitched) => {
    expect(describeFile(path)).toMatchObject({ category, pitched })
  })

  it('takes long files without a name for loops', () => {
    expect(describeFile('take 7.wav', 8)).toMatchObject({ category: 'Loops', bpm: null })
  })

  it('reads key and tempo where they are given', () => {
    expect(describeFile('808_Bounce_F#_140bpm.wav', 1.4)).toMatchObject({
      name: '808 Bounce F# 140bpm',
      key: { root: 6, scale: 'minor' },
      bpm: 140,
    })
    expect(describeFile('Melody Loop 92 Bbmin.wav', 10)).toMatchObject({
      key: { root: 10, scale: 'minor' },
      bpm: 92,
    })
    expect(describeFile('piano_loop_G major_120 BPM.wav', 8)).toMatchObject({
      key: { root: 7, scale: 'major' },
      bpm: 120,
    })
    // Neither of these is a key or a tempo.
    expect(describeFile('Kick A.wav')).toMatchObject({ key: null, bpm: null })
    expect(describeFile('Snare 120.wav')).toMatchObject({ key: null, bpm: null })
  })

  it('tunes with the ear, unless the name says something else', () => {
    // Heard an octave higher than its name says, which is only a different way to count.
    expect(describeFile('Bass C1.wav', 1, 36.2).root).toBe(36.2)
    expect(describeFile('Bass C1.wav', 1, 43).root).toBe(24)
    expect(describeFile('808 G.wav', 1).root % 12).toBe(7)
    expect(describeFile('blip.wav', 0.4, 71.02)).toMatchObject({ pitched: true, root: 71.02 })
    expect(describeFile('Kick.wav', 0.4, 33)).toMatchObject({ pitched: false, root: 60 })
  })
})

describe('own sounds in the library', () => {
  afterEach(() => setOwnSounds([]))

  it('stand first, are found and can be filtered by key and tempo', () => {
    const before = getLibrary()
    let calls = 0
    const stop = subscribeLibrary(() => calls++)
    const loop = sampleInfo({
      id: 'own.loop',
      name: 'Night Keys',
      category: 'Loops',
      key: { root: 0, scale: 'major' },
      bpm: 72,
      tags: ['dusty'],
    })
    setOwnSounds([sampleInfo(), loop].map(soundOf))
    stop()
    expect(calls).toBe(1)
    expect(getLibrary()).not.toBe(before)
    expect(getLibrary().categories[0]).toMatchObject({ group: 'own', category: 'Snares' })
    expect(findSound('own.a1')?.name).toBe('Attic Snare')
    expect(searchSounds('attic snare').map((s) => s.id)).toEqual(['own.a1'])
    const only = (filter: Partial<Parameters<typeof searchSounds>[1]>) =>
      searchSounds('', { tags: [], ...filter }).map((s) => s.id)
    expect(only({ key: { root: 9, scale: 'minor' } })).toEqual(['own.loop'])
    expect(only({ key: { root: 10, scale: 'minor' } })).toEqual([])
    expect(only({ bpm: 144 })).toEqual(['own.loop'])
    expect(only({ bpm: 100 })).toEqual([])
    expect(searchSounds('night', { tags: ['dusty'] }).map((s) => s.id)).toEqual(['own.loop'])
  })

  it('become valid instruments, 808s with one voice', () => {
    const sound = soundOf(sampleInfo({ category: '808', pitched: true, root: 36.4 }))
    expect(sound).toMatchObject({ rootPitch: 36, source: { root: 36.4 } })
    const instrument = createInstrument(sound)
    expect(instrument).toMatchObject({ type: 'sampler', mono: true })
    expect(instrumentSchema.safeParse(instrument).error).toBeUndefined()
  })
})

describe('sharesNotes', () => {
  it('knows relative keys', () => {
    expect(sharesNotes({ root: 9, scale: 'minor' }, { root: 0, scale: 'major' })).toBe(true)
    expect(sharesNotes({ root: 9, scale: 'minor' }, { root: 9, scale: 'major' })).toBe(false)
  })
})

describe('cutting a sample', () => {
  const sampler = (patch: Partial<SamplerInstrument> = {}) =>
    ({ ...createInstrument(soundOf(sampleInfo())), ...patch }) as SamplerInstrument

  it('never turns the region inside out', () => {
    expect(moveRegion(sampler(), 'start', 2).region).toEqual({ start: 0.999, end: 1 })
    expect(moveRegion(sampler({ region: { start: 0.5, end: 1 } }), 'end', -1).region).toEqual({
      start: 0.5,
      end: 0.501,
    })
  })

  it('keeps the loop inside of the region, or drops it', () => {
    const looped = sampler({ loop: { start: 0.4, end: 0.8 } })
    expect(moveRegion(looped, 'end', 0.6).loop).toEqual({ start: 0.4, end: 0.6 })
    expect(moveRegion(looped, 'start', 0.9).loop).toBeNull()
    expect(moveLoop({ ...looped, region: { start: 0.3, end: 1 } }, 'start', 0)).toEqual({
      loop: { start: 0.3, end: 0.8 },
    })
  })

  it('switches Hold on with the loop, because nothing would end it otherwise', () => {
    const on = toggleLoop(sampler({ gate: false, length: 0.5 }))
    expect(on).toMatchObject({ gate: true, length: 1, loop: { end: 1 } })
    expect(toggleLoop(sampler({ loop: on.loop }))).toEqual({ loop: null })
  })

  it('snaps to where the wave crosses zero, if that is near', () => {
    const data = Float32Array.from([1, 1, 1, -1, -1, -1, -1, -1])
    expect(snapToZero(data, 4, 2)).toBe(3)
    expect(snapToZero(data, 5, 1)).toBe(5)
    expect(snapToZero(data, 1, 1)).toBe(0)
  })

  it('goes back to the untouched recording', () => {
    const track = createTrack(soundOf(sampleInfo()))
    const project = addTrack(emptyProject(), track)
    const cut = updateSampler(project, track.id, {
      region: { start: 0.2, end: 0.3 },
      reverse: true,
      gainDb: 5,
    })
    expect(updateSampler(cut, track.id, uncut())).toEqual(project)
  })

  it('does not take the cuts along to another sound', () => {
    const track = createTrack(soundOf(sampleInfo()))
    const cut = updateSampler(addTrack(emptyProject(), track), track.id, {
      region: { start: 0.2, end: 0.3 },
      tune: 3,
    })
    const swapped = setTrackSound(
      cut,
      track.id,
      soundOf(sampleInfo({ id: 'own.b', name: 'Other' })),
      undefined,
    )
    expect(swapped.tracks[0]!.instrument).toMatchObject({ region: { start: 0, end: 1 }, tune: 3 })
  })
})

describe('the 808', () => {
  it('changes one stage of its envelope and leaves the others', () => {
    const track = createTrack(findSound('factory.808.hammer')!)
    const project = updateBass(addTrack(emptyProject(), track), track.id, {
      drive: 0.9,
      envelope: { decay: 3 },
    })
    const before = track.instrument
    const after = project.tracks[0]!.instrument
    if (before.type !== 'bass808') throw new Error('not an 808')
    expect(after).toEqual({ ...before, drive: 0.9, envelope: { ...before.envelope, decay: 3 } })
  })
})

describe('encodeWav', () => {
  const header = (file: Uint8Array<ArrayBuffer>) => {
    const view = new DataView(file.buffer)
    const text = (at: number) => String.fromCharCode(...file.subarray(at, at + 4))
    return {
      marks: [text(0), text(8), text(12), text(36)],
      size: view.getUint32(4, true),
      format: view.getUint16(20, true),
      channels: view.getUint16(22, true),
      rate: view.getUint32(24, true),
      bytesPerSecond: view.getUint32(28, true),
      depth: view.getUint16(34, true),
      data: view.getUint32(40, true),
    }
  }
  const left = Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2])
  const right = left.map((v) => -v)

  it.each([
    [16, 1],
    [24, 1],
    [32, 3],
  ] as const)('writes a correct header for %s bit', (depth, format) => {
    const file = encodeWav([left, right], 48000, depth)
    const data = (left.length * 2 * depth) / 8
    expect(header(file)).toEqual({
      marks: ['RIFF', 'WAVE', 'fmt ', 'data'],
      size: 36 + data,
      format,
      channels: 2,
      rate: 48000,
      bytesPerSecond: (48000 * 2 * depth) / 8,
      depth,
      data,
    })
    expect(file.length).toBe(44 + data)
  })

  it('keeps the values and clips what is too loud', () => {
    const wide = new DataView(encodeWav([left, right], 48000, 24).buffer)
    const at24 = (i: number) =>
      (wide.getUint16(44 + i * 3, true) | (wide.getInt8(46 + i * 3) << 16)) / 2 ** 23
    expect([0, 2, 4, 10, 12].map(at24)).toEqual([0, 0.5, -0.5, expect.closeTo(1, 6), -1])
    expect(at24(3)).toBe(-0.5)
    const float = new DataView(encodeWav([left], 48000, 32).buffer)
    expect(float.getFloat32(44 + 5 * 4, true)).toBe(2)
    const small = new DataView(encodeWav([left], 48000, 16).buffer)
    expect(small.getInt16(44, true)).toBe(0)
    expect(Math.abs(small.getInt16(46, true) - 16384)).toBeLessThanOrEqual(1)
    expect(small.getInt16(44 + 5 * 2, true)).toBe(32767)
  })
})
