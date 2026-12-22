import type { NewNote } from './notes'
import { BPM_MAX, BPM_MIN, PPQ, type TimeSignature } from './schema'
import { clamp } from './timing'

/**
 * Standard MIDI files, written and read without a library. Only what a melody
 * needs: notes, instruments, tempo, time signature and track names. Times are in our own
 * ticks on both sides.
 */

export interface MidiPart {
  name: string
  /** 0 to 15. By convention 9 is the drum kit, with one pitch per drum. */
  channel: number
  /** Instrument by its General MIDI number, 0 to 127. */
  program?: number
  notes: NewNote[]
}

export interface MidiSong {
  bpm: number | null
  timeSignature: TimeSignature | null
  parts: MidiPart[]
}

export const DRUM_CHANNEL = 9

export class MidiFormatError extends Error {
  override name = 'MidiFormatError'
}

// Writing

const text = (value: string) => [...new TextEncoder().encode(value)]
const word = (value: number, bytes: number) =>
  Array.from({ length: bytes }, (_, i) => (value >>> (8 * (bytes - 1 - i))) & 0xff)

/** Seven bits per byte, the high bit says that more follow. */
function variable(value: number): number[] {
  const bytes = [value & 0x7f]
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) bytes.unshift((rest & 0x7f) | 0x80)
  return bytes
}

interface TimedEvent {
  at: number
  /** Lets go of a key before it is pressed again at the same moment. */
  order: number
  bytes: number[]
}

function trackChunk(events: TimedEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.at - b.at || a.order - b.order)
  let last = 0
  const body = sorted.flatMap(({ at, bytes }) => {
    const delta = variable(at - last)
    last = at
    return [...delta, ...bytes]
  })
  body.push(0, 0xff, 0x2f, 0)
  return [...text('MTrk'), ...word(body.length, 4), ...body]
}

const meta = (type: number, data: number[], at = 0): TimedEvent => ({
  at,
  order: 0,
  bytes: [0xff, type, ...variable(data.length), ...data],
})

export function encodeMidi({ bpm, timeSignature, parts }: MidiSong): Uint8Array<ArrayBuffer> {
  const head: TimedEvent[] = []
  if (bpm) head.push(meta(0x51, word(Math.round(60_000_000 / bpm), 3)))
  if (timeSignature) {
    const { beats, unit } = timeSignature
    head.push(meta(0x58, [beats, Math.log2(unit), 24, 8]))
  }
  const tracks = parts.map(({ name, channel, program, notes }) =>
    trackChunk([
      meta(0x03, text(name)),
      ...(program === undefined ? [] : [{ at: 0, order: 0, bytes: [0xc0 | channel, program] }]),
      ...notes.flatMap(({ start, duration, pitch, velocity }) => {
        const at = Math.round(start)
        const end = Math.max(at + 1, Math.round(start + duration))
        return [
          { at, order: 2, bytes: [0x90 | channel, pitch, velocity] },
          { at: end, order: 1, bytes: [0x80 | channel, pitch, 0] },
        ]
      }),
    ]),
  )
  return new Uint8Array([
    ...text('MThd'),
    ...word(6, 4),
    ...word(1, 2),
    ...word(tracks.length + 1, 2),
    ...word(PPQ, 2),
    ...trackChunk(head),
    ...tracks.flat(),
  ])
}

// Reading

class Reader {
  private at: number
  constructor(
    private readonly bytes: Uint8Array,
    from = 0,
    private readonly end = bytes.length,
  ) {
    this.at = from
  }
  get done(): boolean {
    return this.at >= this.end
  }
  get position(): number {
    return this.at
  }
  byte(): number {
    if (this.done) throw new MidiFormatError('The MIDI file is damaged')
    return this.bytes[this.at++]!
  }
  number(bytes: number): number {
    let value = 0
    for (let i = 0; i < bytes; i++) value = value * 256 + this.byte()
    return value
  }
  variable(): number {
    let value = 0
    for (let i = 0; i < 4; i++) {
      const byte = this.byte()
      value = value * 128 + (byte & 0x7f)
      if (!(byte & 0x80)) return value
    }
    throw new MidiFormatError('The MIDI file is damaged')
  }
  take(length: number): Uint8Array {
    if (this.at + length > this.end) throw new MidiFormatError('The MIDI file is damaged')
    this.at += length
    return this.bytes.subarray(this.at - length, this.at)
  }
}

/** Data bytes that follow a channel message, by its upper four bits. */
const DATA_BYTES: Record<number, number> = { 8: 2, 9: 2, 10: 2, 11: 2, 12: 1, 13: 1, 14: 2 }

export function decodeMidi(bytes: Uint8Array): MidiSong {
  const file = new Reader(bytes)
  const isMidi = bytes.length > 14 && String.fromCharCode(...bytes.subarray(0, 4)) === 'MThd'
  if (!isMidi) throw new MidiFormatError('This is not a MIDI file')
  file.take(4)
  const header = file.take(file.number(4))
  const division = (header[4]! << 8) | header[5]!
  if (division & 0x8000 || division === 0) {
    throw new MidiFormatError('This MIDI file counts in film frames instead of beats')
  }
  const scale = PPQ / division

  const song: MidiSong = { bpm: null, timeSignature: null, parts: [] }
  while (!file.done) {
    const id = String.fromCharCode(...file.take(4))
    const length = file.number(4)
    // Some writers get the length of the last chunk wrong. Take what there is.
    const end = Math.min(bytes.length, file.position + length)
    const chunk = new Reader(bytes, file.position, end)
    file.take(end - file.position)
    if (id === 'MTrk') readTrack(chunk, scale, song)
  }
  song.parts = song.parts.filter((part) => part.notes.length)
  return song
}

function readTrack(track: Reader, scale: number, song: MidiSong): void {
  const parts = new Map<number, MidiPart>()
  const open = new Map<number, { start: number; velocity: number }[]>()
  const programs = new Map<number, number>()
  let name = ''
  let now = 0
  let status = 0

  const close = (channel: number, pitch: number) => {
    const press = open.get(channel * 128 + pitch)?.shift()
    if (!press) return
    let part = parts.get(channel)
    if (!part) parts.set(channel, (part = { name: '', channel, notes: [] }))
    const start = Math.round(press.start * scale)
    const duration = Math.max(1, Math.round(now * scale) - start)
    part.notes.push({ start, duration, pitch, velocity: press.velocity })
  }

  while (!track.done) {
    now += track.variable()
    let first = track.byte()
    if (first === 0xff) {
      const type = track.byte()
      const data = track.take(track.variable())
      if (type === 0x2f) break
      if (type === 0x03 && !name) name = new TextDecoder().decode(data).trim()
      if (type === 0x51 && data.length === 3 && song.bpm === null) {
        const micros = (data[0]! << 16) | (data[1]! << 8) | data[2]!
        if (micros) song.bpm = clamp(Math.round(600_000_000 / micros) / 10, BPM_MIN, BPM_MAX)
      }
      if (type === 0x58 && data.length >= 2 && song.timeSignature === null) {
        const beats = data[0]!
        const unit = 2 ** data[1]!
        if (beats >= 2 && beats <= 12 && (unit === 4 || unit === 8)) song.timeSignature = { beats, unit }
      }
      continue
    }
    if (first === 0xf0 || first === 0xf7) {
      track.take(track.variable())
      continue
    }
    // Running status: the last command again, without repeating it.
    const isRunning = first < 0x80
    if (!isRunning) status = first
    const count = DATA_BYTES[status >> 4]
    if (count === undefined) throw new MidiFormatError('The MIDI file is damaged')
    if (!isRunning) first = track.byte()
    const second = count === 2 ? track.byte() : 0
    const channel = status & 0x0f
    const command = status >> 4
    if (command === 9 && second > 0) {
      const key = channel * 128 + (first & 0x7f)
      const presses = open.get(key) ?? []
      presses.push({ start: now, velocity: second & 0x7f })
      open.set(key, presses)
    } else if (command === 8 || command === 9) {
      close(channel, first & 0x7f)
    } else if (command === 12 && !parts.has(channel)) {
      // A part that changes its instrument on the way keeps the one it starts with.
      programs.set(channel, first & 0x7f)
    }
  }
  // Keys nobody let go of end with the track.
  for (const [key, presses] of open) {
    while (presses.length) close(key >> 7, key & 0x7f)
  }
  for (const part of parts.values()) {
    part.name = name
    const program = programs.get(part.channel)
    if (program !== undefined) part.program = program
    part.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    song.parts.push(part)
  }
}
