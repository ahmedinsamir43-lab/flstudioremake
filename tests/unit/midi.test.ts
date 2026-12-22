import { describe, expect, it } from 'vitest'
import { addTrack, createTrack, findPattern } from '../../src/core/commands'
import {
  decodeMidi,
  DRUM_CHANNEL,
  encodeMidi,
  MidiFormatError,
  type MidiSong,
} from '../../src/core/midi'
import { importLanes, patternToMidi } from '../../src/core/midiSong'
import { createNote, putNotes } from '../../src/core/notes'
import { parseProject } from '../../src/core/migrations'
import { updateStep } from '../../src/core/steps'
import { factorySounds, findSound } from '../../src/library/catalog'
import { drumKeyOf, drumSound, programOf, soundForPart, trackForDrum } from '../../src/library/generalMidi'
import { bass, drumProject, emptyProject } from './helpers'

const SONG: MidiSong = {
  bpm: 92.5,
  timeSignature: { beats: 6, unit: 8 },
  parts: [
    {
      name: 'Klavier für Ä',
      channel: 0,
      notes: [
        { start: 0, duration: 480, pitch: 60, velocity: 100 },
        { start: 0, duration: 960, pitch: 64, velocity: 1 },
        { start: 480, duration: 1, pitch: 60, velocity: 127 },
      ],
    },
    { name: 'Drums', channel: 9, notes: [{ start: 100_000, duration: 120, pitch: 36, velocity: 90 }] },
  ],
}

describe('MIDI files', () => {
  it('come back the way they were written', () => {
    const read = decodeMidi(encodeMidi(SONG))
    expect(read).toEqual(SONG)
  })

  it('starts with what the standard asks for', () => {
    const bytes = encodeMidi(SONG)
    // MThd, length 6, format 1, three chunks, 480 ticks a quarter.
    expect([...bytes.subarray(0, 14)]).toEqual([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, 3, 1, 224])
  })

  it('reads running status, other resolutions and notes that end with velocity 0', () => {
    const track = [
      0, 0x90, 60, 100,
      96, 60, 0,
      0, 62, 80,
      48, 62, 0,
      0, 0xff, 0x2f, 0,
    ] // prettier-ignore
    const file = new Uint8Array([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
      77, 84, 114, 107, 0, 0, 0, track.length, ...track,
    ]) // prettier-ignore
    expect(decodeMidi(file).parts[0]!.notes).toEqual([
      { start: 0, duration: 480, pitch: 60, velocity: 100 },
      { start: 480, duration: 240, pitch: 62, velocity: 80 },
    ])
  })

  it('ends keys that nobody let go of', () => {
    const track = [0, 0x90, 60, 100, 96, 0xff, 0x2f, 0]
    const file = new Uint8Array([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
      77, 84, 114, 107, 0, 0, 0, track.length, ...track,
    ]) // prettier-ignore
    expect(decodeMidi(file).parts[0]!.notes[0]!.duration).toBe(480)
  })

  it.each([
    ['nothing', new Uint8Array()],
    ['a picture', new Uint8Array(200).fill(0x89)],
    ['a file that was cut off', encodeMidi(SONG).subarray(0, 60)],
  ])('refuses %s with a readable message', (_label, bytes) => {
    expect(() => decodeMidi(bytes)).toThrow(MidiFormatError)
  })
})

describe('export', () => {
  it('writes out rolls and swing', () => {
    const { project, patternId, trackId } = drumProject([0, 1], { swing: 66 })
    const rolled = updateStep(project, patternId, trackId, 0, { repeat: 2 })
    const song = patternToMidi(rolled, findPattern(rolled, patternId)!, rolled.tracks, () => 36)
    expect(song.parts).toHaveLength(1)
    expect(song.parts[0]!.channel).toBe(DRUM_CHANNEL)
    expect(song.parts[0]!.notes.map((n) => Math.round(n.start))).toEqual([0, 79, 158])
  })

  it('gives melodies channels of their own and skips the one for drums', () => {
    let project = emptyProject()
    const patternId = project.patterns[0]!.id
    for (let i = 0; i < 12; i++) {
      const track = createTrack(bass(`b${i}`))
      project = addTrack(project, track)
      project = putNotes(project, patternId, track.id, [
        createNote({ start: 0, duration: 120, pitch: 40, velocity: 90 }),
      ])
    }
    const song = patternToMidi(project, project.patterns[0]!, project.tracks, () => null)
    expect(song.parts.map((p) => p.channel)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12])
  })
})

describe('import', () => {
  const line = (start: number, duration = 120) => ({ start, duration, pitch: 60, velocity: 90 })

  it('makes a new pattern and leaves the old one alone', () => {
    const { project } = drumProject([0, 4])
    const track = createTrack(bass())
    const { project: next, patternIds } = importLanes(project, 'Tune', [
      { track, notes: [line(0), line(3840)] },
    ])
    expect(next.patterns[0]).toBe(project.patterns[0])
    expect(patternIds).toHaveLength(1)
    expect(findPattern(next, patternIds[0]!)).toMatchObject({ name: 'Tune', bars: 3 })
    expect(next.tracks).toHaveLength(2)
  })

  it('does not add a bar for a tail that just crosses the line', () => {
    const track = createTrack(bass())
    const { project } = importLanes(emptyProject(), 'Tune', [{ track, notes: [line(0, 1925)] }])
    expect(project.patterns[1]!.bars).toBe(1)
    expect(project.patterns[1]!.lanes[track.id]![0]!.duration).toBe(1920)
  })

  it('cuts a long song into patterns that can be opened again', () => {
    const track = createTrack(bass())
    const notes = Array.from({ length: 40 }, (_, bar) => line(bar * 1920, 2400))
    const { project, patternIds } = importLanes(emptyProject(), 'Long', [{ track, notes }])
    const made = patternIds.map((id) => findPattern(project, id)!)
    expect(made.map((p) => p.bars)).toEqual([8, 8, 8, 8, 8])
    expect(made.map((p) => p.name)).toEqual(['Long', 'Long 2', 'Long 3', 'Long 4', 'Long 5'])
    for (const pattern of made) {
      for (const note of pattern.lanes[track.id]!) {
        expect(note.start + note.duration).toBeLessThanOrEqual(8 * 1920)
      }
    }
    expect(() => parseProject(project)).not.toThrow()
  })

  it('changes nothing when there is nothing to bring in', () => {
    const project = emptyProject()
    expect(importLanes(project, 'None', []).project).toBe(project)
  })
})

describe('General MIDI drums', () => {
  it('find a sound for every key', () => {
    for (let key = 0; key < 128; key++) expect(drumSound(key).pitched).toBe(false)
    expect(drumSound(36).category).toBe('Kicks')
    expect(drumSound(46).character).toContain('open')
  })

  it('land on the drum they came from after a round trip', () => {
    for (const sound of factorySounds.filter((s) => s.group === 'drums' && s.category !== 'Percussion')) {
      const key = drumKeyOf(createTrack(sound))!
      expect(drumSound(key).category, sound.name).toBe(sound.category)
    }
    expect(drumKeyOf(createTrack(findSound('factory.808.core')!))).toBeNull()
  })

  it('prefer the tracks that are there', () => {
    const tracks = ['factory.kick.felt', 'factory.hat.furnace', 'factory.hat.chalk'].map((id) =>
      createTrack(findSound(id)!),
    )
    expect(trackForDrum(tracks, drumSound(36))).toBe(tracks[0])
    expect(trackForDrum(tracks, drumSound(42))).toBe(tracks[2])
    expect(trackForDrum(tracks, drumSound(46))).toBe(tracks[1])
    expect(trackForDrum(tracks, drumSound(38))).toBeUndefined()
  })

  it('brings the instruments along, there and back', () => {
    const violin = createTrack(findSound('factory.strings.violin')!)
    expect(programOf(violin)).toBe(40)
    const file = encodeMidi({
      bpm: 120,
      timeSignature: null,
      parts: [
        { name: 'Solo', channel: 2, program: 40, notes: [{ start: 0, duration: 10, pitch: 60, velocity: 9 }] },
      ],
    })
    const [part] = decodeMidi(file).parts
    expect(part).toMatchObject({ channel: 2, program: 40 })
    expect(soundForPart(part!.notes, part!.program).name).toBe('Violin')
  })

  it('knows a sound for every program that is an instrument', () => {
    for (let program = 0; program < 115; program++) {
      expect(soundForPart([], program).pitched, `${program}`).toBe(true)
    }
    expect(soundForPart([], 26).category).toBe('Guitars')
    expect(soundForPart([], 31).name).toBe('Clean Electric')
    for (const sound of factorySounds.filter((s) => s.pitched)) {
      expect(programOf(createTrack(sound)), sound.id).toBeLessThan(115)
    }
  })

  it('suggests a bass for low lines and keys for chords', () => {
    const at = (start: number, pitch: number) => ({ start, duration: 100, pitch })
    expect(soundForPart([at(0, 36), at(480, 38)]).category).toBe('Basses')
    expect(soundForPart([at(0, 60), at(0, 64), at(0, 67)]).category).toBe('Keys')
    expect(soundForPart([at(0, 84), at(480, 86)]).category).toBe('Plucks')
  })
})
