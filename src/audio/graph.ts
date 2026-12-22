import { dbToGain } from '../core/gain'
import { createInstrument } from '../core/commands'
import type { Instrument, Note, Pattern, Project, Track } from '../core/schema'
import { isAudible } from '../core/sequence'
import { findSound } from '../library/catalog'
import { playBass } from './instruments/bass808'
import { playSample } from './instruments/sampler'
import { playSynth, prepareSynth } from './instruments/synth'
import type { Touch, Voice } from './instruments/voice'
import type { SampleBank } from './sampleBank'
import limiterUrl from './worklets/limiter.worklet.ts?worker&url'

/** Time constant for parameter moves. Fast to the ear, slow enough not to zip. */
const SMOOTH = 0.008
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
  /** Voices with the same key cut each other. */
  chokeKey: string | null
}

interface Channel {
  input: GainNode
  panner: StereoPannerNode
  instrument: Instrument
  /** The latest note and when its key goes up. Glides start from it. */
  last: { pitch: number; until: number } | null
}

const AUDITION = 'audition'

/**
 * The signal path. Works on any BaseAudioContext, so what the speakers get and
 * what an export writes come from the same nodes in the same order:
 *
 *   voice -> channel gain -> pan -> master gain -> limiter -> output
 */
export class PlaybackGraph {
  /** Post limiter. Connect meters here. */
  readonly output: AudioNode
  private readonly master: GainNode
  private readonly channels = new Map<string, Channel>()
  private readonly playing = new Set<Playing>()

  private constructor(
    private readonly ctx: BaseAudioContext,
    private readonly bank: SampleBank,
    limiter: AudioNode | null,
  ) {
    this.master = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' })
    this.output = limiter ? this.master.connect(limiter) : this.master
    this.output.connect(ctx.destination)
  }

  /** Asynchronous, because the limiter runs in a worklet that has to load first. */
  static async create(ctx: BaseAudioContext, bank: SampleBank): Promise<PlaybackGraph> {
    // Worklets need a secure context. On plain http in a local network there are
    // none, and an unlimited master is better than a silent one.
    if (!('audioWorklet' in ctx) || !ctx.audioWorklet) {
      console.warn('AudioWorklet is not available, the master runs without its limiter')
      return new PlaybackGraph(ctx, bank, null)
    }
    await ctx.audioWorklet.addModule(limiterUrl)
    const limiter = new AudioWorkletNode(ctx, 'beatforge-limiter', {
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    })
    return new PlaybackGraph(ctx, bank, limiter)
  }

  /** Brings channels in line with the project without interrupting voices. */
  sync(project: Project): void {
    this.set(this.master.gain, dbToGain(project.master.gainDb))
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
      const existing = this.channels.get(track.id)
      if (instrument.type === 'synth' && existing?.instrument !== instrument) {
        prepareSynth(this.ctx, instrument)
      }
      if (existing) {
        this.set(existing.input.gain, level)
        this.set(existing.panner.pan, track.channel.pan)
        if (existing.instrument !== instrument) {
          existing.instrument = instrument
          for (const p of this.playing) if (p.trackId === track.id) p.voice.update?.(instrument)
        }
      } else {
        const input = new GainNode(this.ctx, { gain: level })
        const panner = new StereoPannerNode(this.ctx, { pan: track.channel.pan })
        input.connect(panner).connect(this.master)
        this.channels.set(track.id, { input, panner, instrument, last: null })
      }
    }
  }

  /** Lets go of long notes that were moved to another pitch or deleted while they sound. */
  follow(pattern: Pattern): void {
    const now = this.ctx.currentTime
    for (const { note, trackId, voice } of this.playing) {
      if (!note || voice.startsAt > now) continue
      const current = pattern.lanes[trackId]?.find((n) => n.id === note.id)
      if (current?.pitch !== note.pitch) voice.release(now)
    }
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
      chokeKey,
    }, from)
    if (voice) channel.last = { pitch, until: seconds === null ? Infinity : at + seconds }
    return voice
  }

  /** Plays a library sound on its own, straight into the master. */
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
    return this.start(instrument, touch, this.master, owner) !== null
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
    for (const channel of this.channels.values()) channel.last = null
  }

  private set(param: AudioParam, value: number): void {
    if (this.ctx instanceof OfflineAudioContext) param.value = value
    else param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH)
  }
}
