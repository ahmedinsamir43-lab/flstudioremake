import { dbToGain, velocityToGain } from '../core/gain'
import type { Note, Project, Track } from '../core/schema'
import { isAudible } from '../core/sequence'
import { findSound } from '../library/catalog'
import type { SampleBank } from './sampleBank'
import limiterUrl from './worklets/limiter.worklet.ts?worker&url'

/** Time constant for parameter moves. Fast to the ear, slow enough not to zip. */
const SMOOTH = 0.008
const CHOKE = 0.006

interface Voice {
  source: AudioBufferSourceNode
  output: GainNode
  startsAt: number
  /** Voices with the same key cut each other. */
  chokeKey: string | null
}

interface Channel {
  input: GainNode
  panner: StereoPannerNode
}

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
  private readonly voices = new Set<Voice>()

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
      const existing = this.channels.get(track.id)
      if (existing) {
        this.set(existing.input.gain, level)
        this.set(existing.panner.pan, track.channel.pan)
      } else {
        const input = new GainNode(this.ctx, { gain: level })
        const panner = new StereoPannerNode(this.ctx, { pan: track.channel.pan })
        input.connect(panner).connect(this.master)
        this.channels.set(track.id, { input, panner })
      }
    }
  }

  /** Starts a note at an absolute context time. Returns false if it cannot sound. */
  play(track: Track, note: Pick<Note, 'pitch' | 'velocity'>, time: number): boolean {
    const channel = this.channels.get(track.id)
    const { instrument } = track
    const sound = findSound(instrument.soundId)
    if (!channel || !sound) return false
    const chokeKey = track.chokeGroup
      ? `group:${track.chokeGroup}`
      : instrument.mono
        ? `track:${track.id}`
        : null
    return this.start(instrument.soundId, channel.input, time, {
      semitones: note.pitch - sound.rootPitch + instrument.tune,
      gain: velocityToGain(note.velocity),
      length: instrument.length,
      chokeKey,
    })
  }

  /** Plays a library sound on its own, straight into the master. */
  audition(soundId: string, time: number): boolean {
    const options = { semitones: 0, gain: 0.7, length: 1, chokeKey: 'audition' }
    return this.start(soundId, this.master, time, options)
  }

  private start(
    soundId: string,
    destination: AudioNode,
    time: number,
    o: { semitones: number; gain: number; length: number; chokeKey: string | null },
  ): boolean {
    const buffer = this.bank.peek(soundId)
    if (!buffer) return false
    const at = Math.max(time, this.ctx.currentTime)
    if (o.chokeKey) this.choke(o.chokeKey, at)

    const rate = 2 ** (o.semitones / 12)
    const source = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate })
    const envelope = new GainNode(this.ctx, { gain: o.gain })
    const output = new GainNode(this.ctx)
    source.connect(envelope).connect(output).connect(destination)
    source.start(at)
    if (o.length < 1) {
      const seconds = (buffer.duration / rate) * o.length
      const fadeFrom = at + seconds * 0.6
      envelope.gain.setValueAtTime(o.gain, fadeFrom)
      envelope.gain.setTargetAtTime(0, fadeFrom, seconds * 0.1)
      source.stop(at + seconds)
    }
    const voice: Voice = { source, output, startsAt: at, chokeKey: o.chokeKey }
    // A hit played live can land before one that is already scheduled ahead.
    const next = this.nextChoke(o.chokeKey, at)
    if (next !== null) this.fade(voice, next)
    this.voices.add(voice)
    source.onended = () => {
      output.disconnect()
      this.voices.delete(voice)
    }
    return true
  }

  private choke(key: string, at: number): void {
    for (const voice of this.voices) {
      if (voice.chokeKey === key && voice.startsAt < at) this.fade(voice, at)
    }
  }

  private nextChoke(key: string | null, after: number): number | null {
    let next: number | null = null
    if (key === null) return next
    for (const voice of this.voices) {
      if (voice.chokeKey !== key || voice.startsAt <= after) continue
      next = next === null ? voice.startsAt : Math.min(next, voice.startsAt)
    }
    return next
  }

  private fade(voice: Voice, at: number): void {
    voice.output.gain.setTargetAtTime(0, at, CHOKE)
    voice.source.stop(at + CHOKE * 8)
  }

  /** Silences everything, including notes that were scheduled ahead. */
  silence(): void {
    const now = this.ctx.currentTime
    this.cancelUpcoming()
    for (const voice of this.voices) if (voice.startsAt <= now) this.fade(voice, now)
  }

  /** Drops notes that were scheduled ahead but lets ringing ones finish. */
  cancelUpcoming(): void {
    const now = this.ctx.currentTime
    // A source that is stopped before it starts never makes a sound.
    for (const voice of this.voices) if (voice.startsAt > now) voice.source.stop(now)
  }

  private set(param: AudioParam, value: number): void {
    if (this.ctx instanceof OfflineAudioContext) param.value = value
    else param.setTargetAtTime(value, this.ctx.currentTime, SMOOTH)
  }
}
