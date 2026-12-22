import { withAutomation } from '../core/automation'
import { createInstrument, findPattern } from '../core/commands'
import { dbToGain } from '../core/gain'
import type { AudioClip, Instrument, Note, Pattern, PatternClip, Project, Track } from '../core/schema'
import { isAudible } from '../core/sequence'
import { audibleRows, findClip } from '../core/song'
import { findSound } from '../library/catalog'
import { playBass } from './instruments/bass808'
import { playClip, type ClipVoice } from './instruments/clip'
import { playSample } from './instruments/sampler'
import { playSynth, prepareSynth } from './instruments/synth'
import type { Touch, Voice } from './instruments/voice'
import { createSafety, loadWorklets } from './effects/dynamics'
import { measureQuirks } from './effects/quirks'
import { Mover, type UnitContext } from './effects/unit'
import { MixerGraph } from './mixerGraph'
import type { SampleBank } from './sampleBank'
import { lookAheadSamples } from './worklets/limiter'

/** Notes one track may sound at once. The oldest makes room. */
const POLYPHONY = { synth: 16, bass808: 16, sampler: 32 } as const
/** Notes this close together in seconds count as played without a break, so they glide. */
const LEGATO = 0.03
/** How long a library sound is held when it is only listened to. */
const AUDITION_SECONDS = 0.7

interface Playing {
  voice: Voice
  trackId: string
  /** Set for notes of the pattern, so an edit can find them. */
  note: Pick<Note, 'id' | 'pitch'> | null
  /** The clip the note belongs to while the song plays. */
  clip?: PatternClip
  /** Voices with the same key cut each other. */
  chokeKey: string | null
}

interface Channel {
  input: GainNode
  panner: StereoPannerNode
  /** The insert of the mixer it is connected to. */
  to: AudioNode
  instrument: Instrument
  /** The latest note and when its key goes up. Glides start from it. */
  last: { pitch: number; until: number } | null
}

const AUDITION = 'audition'

/** An audio clip that should be heard from `at` on. */
export interface ClipCue {
  clip: AudioClip
  /** The insert of its row. */
  channelId: string | null
  at: number
  /** Seconds of the clip that are over by then. */
  into: number
}

/** Whether a clip still says the same about where its notes are. Its end may have moved. */
const isSamePlace = (a: PatternClip, b: PatternClip) =>
  a.start === b.start && a.offset === b.offset && a.patternId === b.patternId && a.rowId === b.rowId

/**
 * The signal path. Works on any BaseAudioContext, so what the speakers get and
 * what an export writes come from the same nodes in the same order:
 *
 *   voice -> track gain -> pan -> insert -> groups, returns -> master -> limiter -> output
 *
 * What happens from the insert on is in mixerGraph.ts.
 */
export class PlaybackGraph {
  /** Post limiter. Connect meters here. */
  readonly output: AudioNode
  readonly mixer: MixerGraph
  private readonly channels = new Map<string, Channel>()
  private readonly playing = new Set<Playing>()
  /** Audio clips by everything that says what they play when. */
  private readonly clips = new Map<string, ClipVoice>()

  private readonly ctx: BaseAudioContext
  /** Up to where the song has moved the knobs. Null while they stand where the mixer has them. */
  private automatedTo: number | null = null

  private constructor(
    private readonly context: UnitContext,
    private readonly mover: Mover,
    private readonly bank: SampleBank,
  ) {
    const { ctx, hasWorklets } = context
    this.ctx = ctx
    this.mixer = new MixerGraph(context)
    this.output = hasWorklets ? this.mixer.output.connect(createSafety(ctx)) : this.mixer.output
    this.output.connect(ctx.destination)
  }

  /** Asynchronous, because the limiter runs in a worklet that has to load first. */
  static async create(ctx: BaseAudioContext, bank: SampleBank): Promise<PlaybackGraph> {
    const [hasWorklets, quirks] = await Promise.all([loadWorklets(ctx), measureQuirks(ctx.sampleRate)])
    // An unlimited master is better than a silent one.
    if (!hasWorklets) console.warn('AudioWorklet is not available, the master runs without its limiter')
    const mover = new Mover(ctx)
    return new PlaybackGraph({ ctx, move: mover.to, hasWorklets, quirks }, mover, bank)
  }

  /** Seconds that everything arrives late, because effects look ahead. */
  get latency(): number {
    const { hasWorklets, ctx } = this.context
    return this.mixer.latency + (hasWorklets ? lookAheadSamples(ctx.sampleRate) / ctx.sampleRate : 0)
  }

  /** Moves the knobs to where the song has them at `tick`, which is heard at `time`. */
  automate(project: Project, tick: number, time: number): void {
    this.automatedTo = tick
    this.mover.at(time, () => this.mixer.sync(withAutomation(project, tick)))
  }

  /** Puts the knobs back to where the mixer has them. */
  rest(project: Project): void {
    if (this.automatedTo === null) return
    this.automatedTo = null
    this.mixer.sync(project)
  }

  /** Brings channels in line with the project without interrupting voices. */
  sync(project: Project): void {
    this.mixer.sync(this.automatedTo === null ? project : withAutomation(project, this.automatedTo))
    const { move } = this.context
    const alive = new Set(project.tracks.map((t) => t.id))
    for (const [id, channel] of this.channels) {
      if (alive.has(id)) continue
      channel.input.disconnect()
      channel.panner.disconnect()
      this.channels.delete(id)
    }
    for (const track of project.tracks) {
      const level = isAudible(project, track) ? dbToGain(track.channel.gainDb) : 0
      const { instrument } = track
      const to = this.mixer.inputOf(track.channelId)
      const existing = this.channels.get(track.id)
      if (instrument.type === 'synth' && existing?.instrument !== instrument) {
        prepareSynth(this.ctx, instrument)
      }
      if (existing) {
        move(existing.input.gain, level)
        move(existing.panner.pan, track.channel.pan)
        if (existing.to !== to) {
          existing.panner.disconnect()
          existing.panner.connect(to)
          existing.to = to
        }
        if (existing.instrument !== instrument) {
          existing.instrument = instrument
          for (const p of this.playing) if (p.trackId === track.id) p.voice.update?.(instrument)
        }
      } else {
        const input = new GainNode(this.ctx)
        const panner = new StereoPannerNode(this.ctx)
        move(input.gain, level)
        move(panner.pan, track.channel.pan)
        input.connect(panner).connect(to)
        this.channels.set(track.id, { input, panner, to, instrument, last: null })
      }
    }
  }

  /** Lets go of long notes that were moved, muted or deleted while they sound. */
  follow(project: Project, open: Pattern | undefined): void {
    const now = this.ctx.currentTime
    let rows: ReadonlySet<string> | null = null
    const plays = (clip: PatternClip) => {
      rows ??= audibleRows(project.arrangement)
      const current = findClip(project, clip.id)
      return current?.type === 'pattern' && isSamePlace(current, clip) && rows.has(clip.rowId)
    }
    for (const { note, trackId, voice, clip } of this.playing) {
      if (!note || voice.startsAt > now) continue
      const pattern = clip ? findPattern(project, clip.patternId) : open
      const current = pattern?.lanes[trackId]?.find((n) => n.id === note.id)
      if (current?.pitch !== note.pitch || (clip && !plays(clip))) voice.release(now)
    }
  }

  /**
   * Brings the audio clips in line with what should be heard from `time` on.
   * Those that are new start, also in the middle, and those that are missing
   * stop. So it does not matter whether a clip was reached, moved or unmuted.
   */
  playClips(wanted: readonly ClipCue[], time: number, bpm: number): void {
    const due = new Set<string>()
    for (const { clip, channelId, at, into } of wanted) {
      const { id, start, soundId, offset, seconds, fadeIn, fadeOut } = clip
      const key = [id, start, soundId, offset, seconds, fadeIn, fadeOut, bpm, channelId].join()
      due.add(key)
      const known = this.clips.get(key)
      if (known) {
        known.setGain(clip.gainDb)
        continue
      }
      // Still loading. The next window asks again and starts where the song is by then.
      const buffer = this.bank.peek(soundId, findSound(soundId)?.rootPitch ?? 0)?.buffer
      if (!buffer || offset + into >= buffer.duration) continue
      const now = this.ctx.currentTime
      const late = Math.max(0, now - at)
      const ended = () => {
        voice.output.disconnect()
        if (this.clips.get(key) === voice) this.clips.delete(key)
      }
      const voice = playClip(this.ctx, buffer, clip, at + late, into + late, ended)
      voice.output.connect(this.mixer.inputOf(channelId))
      this.clips.set(key, voice)
    }
    this.cutClips(time, due)
  }

  private cutClips(time: number, except?: ReadonlySet<string>): void {
    for (const [key, voice] of this.clips) {
      if (except?.has(key)) continue
      voice.cut(time)
      this.clips.delete(key)
    }
  }

  /** The song goes on somewhere else: nothing from before may hang over. */
  leave(time: number): void {
    this.cutClips(time)
    for (const { voice, note } of this.playing) if (note) voice.release(time)
  }

  /** Whether a track can sound right away. Samples have to be loaded first. */
  isReady({ instrument }: Track): boolean {
    return instrument.type !== 'sampler' || this.bank.peek(instrument.soundId, 0) !== undefined
  }

  /**
   * Starts a note at an absolute context time. `seconds` is how long it is held,
   * null for a key that somebody is still pressing. Returns null if the track
   * cannot sound.
   */
  play(
    track: Track,
    note: Pick<Note, 'pitch' | 'velocity'> & { id?: string },
    time: number,
    seconds: number | null,
    clip?: PatternClip,
  ): Voice | null {
    const channel = this.channels.get(track.id)
    if (!channel) return null
    const { instrument } = track
    const chokeKey = track.chokeGroup
      ? `group:${track.chokeGroup}`
      : instrument.mono
        ? `track:${track.id}`
        : null
    const { pitch, velocity, id } = note
    const at = Math.max(time, this.ctx.currentTime)
    const { last } = channel
    const from = instrument.mono && last && last.until > at - LEGATO ? last.pitch : null
    this.makeRoom(track.id, POLYPHONY[instrument.type], at)
    const voice = this.start(instrument, { pitch, velocity, at, seconds }, channel.input, {
      trackId: track.id,
      note: id === undefined ? null : { id, pitch },
      clip,
      chokeKey,
    }, from)
    if (voice) channel.last = { pitch, until: seconds === null ? Infinity : at + seconds }
    return voice
  }

  /** Plays a library sound on its own, past all channels but the master. */
  audition(soundId: string, time: number): boolean {
    const sound = findSound(soundId)
    if (!sound) return false
    const instrument = createInstrument(sound)
    const slow = instrument.envelope.attack * 1.5
    const touch: Touch = {
      pitch: sound.rootPitch,
      velocity: 105,
      at: Math.max(time, this.ctx.currentTime),
      seconds: AUDITION_SECONDS + slow,
    }
    const owner = { trackId: AUDITION, note: null, chokeKey: AUDITION }
    return this.start(instrument, touch, this.mixer.inputOf(null), owner) !== null
  }

  private start(
    instrument: Instrument,
    touch: Touch,
    destination: AudioNode,
    owner: Omit<Playing, 'voice'>,
    from: number | null = null,
  ): Voice | null {
    const { ctx } = this
    // Assigned below. A voice cannot end before it has started.
    let entry: Playing | null = null
    const ended = () => {
      if (!entry) return
      entry.voice.output.disconnect()
      this.playing.delete(entry)
    }
    let voice: Voice
    if (instrument.type === 'synth') {
      voice = playSynth(ctx, instrument, touch, ended, from)
    } else if (instrument.type === 'bass808') {
      voice = playBass(ctx, instrument, touch, ended, from)
    } else {
      const zone = this.bank.peek(instrument.soundId, touch.pitch + instrument.tune)
      const sound = findSound(instrument.soundId)
      if (!zone || !sound) return null
      voice = playSample(ctx, zone, instrument, sound.dynamic ?? false, touch, ended, from)
    }
    const { chokeKey } = owner
    if (chokeKey) {
      for (const other of this.playing) {
        if (other.chokeKey !== chokeKey) continue
        if (other.voice.startsAt < touch.at) other.voice.cut(touch.at)
        // A hit played live can land before one that is already scheduled ahead.
        else if (other.voice.startsAt > touch.at) voice.cut(other.voice.startsAt)
      }
    }
    voice.output.connect(destination)
    entry = { voice, ...owner }
    this.playing.add(entry)
    return voice
  }

  private makeRoom(trackId: string, most: number, at: number): void {
    const sounding = [...this.playing].filter(
      (p) => p.trackId === trackId && p.voice.startsAt <= at && p.voice.endsAt > at,
    )
    sounding
      .sort((a, b) => a.voice.startsAt - b.voice.startsAt)
      .slice(0, Math.max(0, sounding.length - most + 1))
      .forEach((p) => p.voice.cut(at))
  }

  /** Silences everything, including notes that were scheduled ahead. */
  silence(): void {
    const now = this.ctx.currentTime
    for (const { voice } of this.playing) voice.cut(now)
    this.cutClips(now)
    for (const channel of this.channels.values()) channel.last = null
  }
}
