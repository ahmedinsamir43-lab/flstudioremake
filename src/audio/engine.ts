import { findPattern, findTrack } from '../core/commands'
import type { Note, Pattern, Project, Track } from '../core/schema'
import { collectClicks, collectHeld, collectNotes, type ScheduledNote } from '../core/sequence'
import { patternPosition, songCycle, songTicks } from '../core/song'
import { patternTicks, secondsPerTick } from '../core/timing'
import { findSound } from '../library/catalog'
import { click } from '../library/dsp/effects'
import { Clock } from './clock'
import { PlaybackGraph } from './graph'
import type { Voice } from './instruments/voice'
import { Meter, SILENT, type MeterReading } from './mixerGraph'
import { canJoin, performSong } from './perform'
import { SampleBank, samplesOf, type SampleReader } from './sampleBank'

export type TransportStatus = 'stopped' | 'playing' | 'paused'
/** What plays: the open pattern over and over, or the arrangement. */
export type PlayMode = 'pattern' | 'song'

/** The one and only playback state. Components read it, the engine writes it. */
export interface TransportState {
  status: TransportStatus
  mode: PlayMode
  recording: boolean
  loop: boolean
  metronome: boolean
  /** The audio system is up. It starts with the first sound. */
  ready: boolean
}

/** A note that becomes audible in this frame. */
export interface Hit {
  trackId: string
  noteId: string
  pitch: number
  velocity: number
  /** Which hit of a roll this is, 0 for a plain note. */
  part: number
  /** How long the key is held. */
  seconds: number
}

export interface Frame {
  playing: boolean
  /**
   * Position within the open pattern as it is heard, swing included. Null while
   * the song plays something else.
   */
  tick: number | null
  /** Position within the song, or null while a pattern plays on its own. */
  song: number | null
  hits: readonly Hit[]
}

/** Where a live hit landed. `absolute` counts through loops. */
export interface Strike {
  tick: number
  absolute: number
}

/** What a hand plays: a single hit, or a roll that takes `duration` ticks. */
export type HandHit = Pick<Note, 'pitch' | 'velocity'> & Partial<Pick<Note, 'repeat' | 'duration'>>

/** A key that is held down. */
export interface Press {
  /** Where it landed, or null while nothing plays. */
  strike: Strike | null
  /** Lets go of it. Returns how long it was held, in ticks. */
  release: () => number
}

/** Below this, nothing worth showing is left. */
const INAUDIBLE_DB = -66

/** Seconds a plain hit is held, for instruments that care. */
const TAP = 0.18

export interface EngineEvents {
  onError?: (message: string, detail?: unknown) => void
}

interface Rig {
  ctx: AudioContext
  bank: SampleBank
  graph: PlaybackGraph
  clock: Clock
  clicks: { accent: AudioBuffer; normal: AudioBuffer; output: GainNode }
  meter: Meter
}

/**
 * From a tick of the clock on, the song is `shift` ticks behind it. The clock
 * only ever runs forward, so this is how the song repeats and jumps.
 */
interface Jump {
  at: number
  shift: number
}

/** Without an output device some browsers wait here forever, without an error. */
async function resume(ctx: AudioContext): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The audio context did not start in time')), 3000)
  })
  await Promise.race([ctx.resume(), tooLong]).finally(() => clearTimeout(timer))
}

/**
 * Live playback. Owns the AudioContext, the clock and the transport state, and
 * knows nothing about React or the stores. The app hands it immutable project
 * snapshots with {@link load}; edits made while playing are heard within the
 * clock's look-ahead of about 100 ms.
 */
export class AudioEngine {
  private rig: Rig | null = null
  private starting: Promise<Rig> | null = null
  private project: Project | null = null
  private patternId: string | null = null

  private state: TransportState = {
    status: 'stopped',
    mode: 'pattern',
    recording: false,
    loop: true,
    metronome: false,
    ready: false,
  }
  private readonly listeners = new Set<() => void>()
  private readonly frameListeners = new Set<(frame: Frame) => void>()

  /** Everything before this tick has been handed to the audio thread. */
  private scheduledUntil = 0
  private pausedAt = 0
  /** Where the song starts, and where Stop goes back to. */
  private cue = 0
  private jumps: Jump[] = [{ at: 0, shift: 0 }]
  /** Where the song should go with the next window. */
  private seekTo: number | null = null
  /** Playback starts in the middle, so notes that are held there join in. */
  private joins = false
  /** Counts stops, so that a start still waiting for its sounds can be called off. */
  private stops = 0
  private upcomingHits: (Hit & { time: number })[] = []
  /** Notes that were just played by hand, and the tick they should not repeat. */
  private readonly skipped = new Map<string, number>()
  /** With loop off, playback ends with the pass that contains this tick. */
  private lastPassFrom = 0
  private endTimer: ReturnType<typeof setTimeout> | null = null
  private frameRequest = 0
  private awakeUntil = 0
  private tidiedAt = 0
  private metronomeGain = 0.5

  /** Sounds that were reported as missing. Once per project is enough. */
  private readonly missing = new Set<string>()

  constructor(
    private readonly read: SampleReader,
    private readonly events: EngineEvents = {},
  ) {}

  // Transport state, shaped for useSyncExternalStore

  getState = (): TransportState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private setState(patch: Partial<TransportState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  // Lifecycle

  /**
   * Browsers only allow sound after a user gesture, so the context is created
   * here on the first one and resumed if the system suspended it.
   */
  async unlock(): Promise<boolean> {
    try {
      const rig = this.rig ?? (await (this.starting ??= this.createRig()))
      if (rig.ctx.state !== 'running') await resume(rig.ctx)
      return true
    } catch (error) {
      this.starting = null
      this.events.onError?.('Audio could not be started. Check your output device', error)
      return false
    }
  }

  private async createRig(): Promise<Rig> {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const bank = new SampleBank(ctx.sampleRate, this.read, (soundId, error) => {
      if (this.missing.has(soundId)) return
      this.missing.add(soundId)
      const name = findSound(soundId)?.name
      this.events.onError?.(
        name ? `${name} could not be loaded` : 'A sound of this project is not in this browser',
        error,
      )
    })
    const graph = await PlaybackGraph.create(ctx, bank)

    const toBuffer = (data: Float32Array) => {
      const buffer = new AudioBuffer({ length: data.length, sampleRate: ctx.sampleRate })
      buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
      return buffer
    }
    const clicks = {
      accent: toBuffer(click(ctx.sampleRate, true)),
      normal: toBuffer(click(ctx.sampleRate, false)),
      output: new GainNode(ctx, { gain: this.metronomeGain }),
    }
    // The click bypasses the master, so it never ends up in meters or exports.
    clicks.output.connect(ctx.destination)

    // The system took the device away, for example for a phone call.
    ctx.onstatechange = () => {
      if (ctx.state !== 'running' && this.state.status === 'playing') this.pause()
    }

    const clock = new Clock(ctx, this.scheduleWindow)
    this.rig = { ctx, bank, graph, clock, clicks, meter: new Meter(graph.output, 2048) }
    // A project may have been opened while the worklet was loading.
    if (this.project) this.apply(this.rig, this.project)
    this.setState({ ready: true })
    return this.rig
  }

  /** Hands over a new snapshot. Cheap enough to call on every edit. */
  load(project: Project | null, patternId: string | null): void {
    const isOtherProject = project?.id !== this.project?.id
    if (isOtherProject) {
      this.stop()
      this.cue = 0
      this.pausedAt = 0
      this.missing.clear()
    }
    this.project = project
    this.patternId = patternId
    if (project && this.rig) this.apply(this.rig, project)
  }

  private apply(rig: Rig, project: Project): void {
    if (this.state.status !== 'playing') rig.graph.rest(project)
    rig.graph.sync(project)
    rig.clock.bpm = project.bpm
    rig.graph.follow(project, this.pattern)
    void rig.bank.loadAll(samplesOf(project))
  }

  private get pattern(): Pattern | undefined {
    if (!this.project) return undefined
    return findPattern(this.project, this.patternId) ?? this.project.patterns[0]
  }

  private get loopTicks(): number {
    return this.project && this.pattern
      ? patternTicks(this.pattern, this.project.timeSignature)
      : 0
  }

  // Transport

  async play(): Promise<void> {
    if (this.state.status === 'playing' || !this.project) return
    const { project, stops } = this
    if (!(await this.unlock()) || !this.rig) return
    await this.rig.bank.loadAll(samplesOf(project))
    // Loading takes a moment the first time. Stop or another start may have come first.
    if (this.stops !== stops || this.getState().status === 'playing') return
    const isSong = this.state.mode === 'song'
    if (!isSong) this.rig.graph.rest(project)
    const from = this.state.status === 'paused' ? this.pausedAt : isSong ? this.cue : 0
    this.jumps = [{ at: from, shift: 0 }]
    this.seekTo = null
    this.scheduledUntil = from
    this.lastPassFrom = from
    this.joins = from > 0
    this.rig.clock.start(from)
    this.setState({ status: 'playing' })
    this.runFrames()
  }

  pause(): void {
    if (!this.rig || this.state.status !== 'playing') return
    this.clearEnd()
    this.pausedAt = this.positionAt(this.rig.clock.tickAt(this.rig.ctx.currentTime))
    this.rig.clock.stop()
    this.rig.graph.silence()
    this.upcomingHits = []
    this.setState({ status: 'paused', recording: false })
  }

  /**
   * Back to where it started. Pressing it again cuts tails that still ring, and
   * goes to the very beginning of the song.
   */
  stop(): void {
    this.stops++
    this.clearEnd()
    if (this.state.status === 'stopped') this.cue = 0
    this.pausedAt = this.state.mode === 'song' ? this.cue : 0
    this.scheduledUntil = 0
    this.upcomingHits = []
    this.skipped.clear()
    this.keepAwake(0)
    if (!this.rig) return
    this.rig.clock.stop()
    this.rig.graph.silence()
    if (this.state.status !== 'stopped') this.setState({ status: 'stopped', recording: false })
    this.keepAwake(1)
  }

  toggle(): void {
    if (this.state.status === 'playing') this.stop()
    else void this.play()
  }

  /** Goes on playing if something plays, from the start of the other one. */
  setMode(mode: PlayMode): void {
    if (mode === this.state.mode) return
    const wasPlaying = this.state.status === 'playing'
    if (this.state.status !== 'stopped') this.stop()
    this.pausedAt = mode === 'song' ? this.cue : 0
    this.setState({ mode })
    this.keepAwake(0)
    if (wasPlaying) void this.play()
  }

  /** Puts the song somewhere else, also while it plays. */
  seek(tick: number): void {
    const position = Math.max(0, Math.round(tick))
    this.cue = position
    if (this.state.mode !== 'song') return
    if (this.state.status === 'playing') this.seekTo = position
    else this.pausedAt = position
    this.keepAwake(0)
  }

  /** Where the song is, or where it would start. */
  get songPosition(): number {
    const { rig } = this
    if (this.state.mode === 'pattern') return this.cue
    if (!rig || this.state.status !== 'playing') return this.pausedAt
    return this.positionAt(rig.clock.tickAt(rig.ctx.currentTime - this.outputLatency))
  }

  setLoop(loop: boolean): void {
    this.lastPassFrom = this.scheduledUntil
    if (loop) this.clearEnd()
    this.setState({ loop })
  }

  setMetronome(metronome: boolean): void {
    this.setState({ metronome })
  }

  setMetronomeGain(gain: number): void {
    this.metronomeGain = gain
    if (this.rig) this.rig.clicks.output.gain.value = gain
  }

  async setRecording(recording: boolean): Promise<void> {
    // What is played is written into the open pattern, so that is what has to run.
    if (recording) this.setMode('pattern')
    if (recording && this.getState().status !== 'playing') await this.play()
    this.setState({ recording: recording && this.getState().status === 'playing' })
  }

  // Scheduling. Runs from the clock, far away from any render cycle.

  private scheduleWindow = (time: number, from: number, to: number): void => {
    const { rig, project, pattern } = this
    if (!rig || !project || !pattern) return
    if (this.state.mode === 'song') this.scheduleSong(rig, project, time, from, to)
    else this.schedulePattern(rig, project, pattern, time, from, to)
    this.scheduledUntil = to
  }

  private schedulePattern(
    rig: Rig,
    project: Project,
    pattern: Pattern,
    time: number,
    from: number,
    to: number,
  ): void {
    const tickSeconds = secondsPerTick(rig.clock.bpm)
    if (!this.state.loop) {
      const end = (Math.floor(this.lastPassFrom / this.loopTicks) + 1) * this.loopTicks
      if (from >= end) {
        this.finishAt(time)
        return
      }
    }
    const play = (scheduled: ScheduledNote) => {
      const at = time + scheduled.offset * tickSeconds
      const seconds = scheduled.length * tickSeconds
      if (rig.graph.play(scheduled.track, scheduled.note, at, seconds)) this.expect(scheduled, at, seconds)
    }
    if (this.joins) {
      this.joins = false
      for (const held of collectHeld(project, pattern, from % this.loopTicks)) {
        if (canJoin(held.track)) play(held)
      }
    }
    for (const scheduled of collectNotes(project, pattern, from, to)) {
      if (scheduled.part === 0 && this.takeSkip(scheduled.note.id, from + scheduled.offset)) continue
      play(scheduled)
    }
    this.scheduleClicks(rig, project, time, from, to)
  }

  /** A window of the clock may lie across the end of the loop, then it has several pieces. */
  private scheduleSong(rig: Rig, project: Project, time: number, from: number, to: number): void {
    const tickSeconds = secondsPerTick(rig.clock.bpm)
    const cycle = this.state.loop ? songCycle(project) : null
    const end = songTicks(project)
    const jump = (at: number, position: number) => {
      rig.graph.leave(time + (at - from) * tickSeconds)
      this.jumps.push({ at, shift: at - position })
      this.joins = true
    }
    if (this.seekTo !== null) {
      jump(from, this.seekTo)
      this.seekTo = null
    }
    for (let at = from; at < to; ) {
      const position = at - this.jumps.at(-1)!.shift
      const now = time + (at - from) * tickSeconds
      // Behind the loop the song plays on to its end, and comes back from there.
      const stop = cycle && position < cycle.end ? cycle.end : Math.max(end, position)
      const next = Math.min(position + to - at, stop)
      if (next > position) {
        const stretch = { time: now, from: position, to: next, joins: this.joins }
        this.joins = false
        performSong(rig.graph, project, stretch, this.expect)
        this.scheduleClicks(rig, project, now, position, next)
        at += next - position
      }
      if (next < stop) continue
      if (!cycle) {
        this.finishAt(time + (at - from) * tickSeconds)
        return
      }
      jump(at, cycle.start)
    }
  }

  /** Remembers a note until it is heard, so that the screen can show it. */
  private readonly expect = ({ track, note, part }: ScheduledNote, time: number, seconds: number) => {
    const { pitch, velocity } = note
    this.upcomingHits.push({ time, trackId: track.id, noteId: note.id, pitch, velocity, part, seconds })
  }

  private scheduleClicks(rig: Rig, project: Project, time: number, from: number, to: number): void {
    if (!this.state.metronome) return
    for (const { offset, accent } of collectClicks(project, from, to)) {
      const source = new AudioBufferSourceNode(rig.ctx, {
        buffer: accent ? rig.clicks.accent : rig.clicks.normal,
      })
      source.connect(rig.clicks.output)
      source.start(time + offset * secondsPerTick(rig.clock.bpm))
    }
  }

  /** The position that belongs to a tick of the clock. */
  private positionAt(tick: number): number {
    if (this.state.mode === 'pattern') return tick % (this.loopTicks || 1)
    const { shift } = this.jumps.findLast((jump) => jump.at <= tick) ?? this.jumps[0]!
    return Math.max(0, tick - shift)
  }

  /** The end with loop off: stop the clock but let the tails ring. */
  private finishAt(time: number): void {
    if (!this.rig || this.endTimer !== null) return
    const wait = Math.max(0, time - this.rig.ctx.currentTime) * 1000
    this.endTimer = setTimeout(() => {
      this.endTimer = null
      this.rig?.clock.stop()
      this.pausedAt = this.state.mode === 'song' ? this.cue : 0
      this.scheduledUntil = 0
      this.setState({ status: 'stopped', recording: false })
      this.keepAwake(3)
    }, wait)
  }

  private clearEnd(): void {
    if (this.endTimer !== null) clearTimeout(this.endTimer)
    this.endTimer = null
  }

  // Playing by hand

  /** Plays a track right now, for as long as the hit says. */
  strike(trackId: string, hit: HandHit): void {
    const track = this.project && findTrack(this.project, trackId)
    if (!track) return
    this.whenReady(track, hit.pitch, (rig) => {
      const { pitch, velocity, repeat = 1, duration = 0 } = hit
      const seconds = Math.max((duration / repeat) * secondsPerTick(rig.clock.bpm), TAP)
      const spacing = (duration / repeat) * secondsPerTick(rig.clock.bpm)
      const now = rig.ctx.currentTime
      for (let part = 0; part < repeat; part++) {
        const time = now + part * spacing
        if (rig.graph.play(track, hit, time, seconds)) {
          this.upcomingHits.push({ time, trackId, noteId: '', pitch, velocity, part, seconds })
        }
      }
      this.keepAwake(2 + duration * secondsPerTick(rig.clock.bpm))
    })
  }

  /** Holds a key down until `release` is called. */
  press(trackId: string, touch: Pick<Note, 'pitch' | 'velocity'>): Press | null {
    const track = this.project && findTrack(this.project, trackId)
    if (!track) return null
    let voice: Voice | null = null
    let released = false
    const start = (rig: Rig) => {
      const time = rig.ctx.currentTime
      // Let go while the sound was still loading: a short note is better than none.
      voice = rig.graph.play(track, touch, time, released ? TAP : null)
      if (voice) this.upcomingHits.push({ time, trackId, noteId: '', ...touch, part: 0, seconds: TAP })
      this.keepAwake(2)
    }
    this.whenReady(track, touch.pitch, start)
    const pressedAt = performance.now()
    return {
      strike: this.heardPosition(),
      release: () => {
        released = true
        const { rig } = this
        if (!rig) return 0
        voice?.release(rig.ctx.currentTime)
        this.keepAwake(2)
        return (performance.now() - pressedAt) / 1000 / secondsPerTick(rig.clock.bpm)
      },
    }
  }

  /**
   * At once if the track can sound. The very first hit has to wait for the audio
   * system and its sound.
   */
  private whenReady(track: Track, pitch: number, run: (rig: Rig) => void): void {
    const { rig } = this
    if (rig?.ctx.state === 'running' && rig.graph.isReady(track)) {
      // A song that faded out left its fader down, and nobody would hear the hand.
      if (this.project && this.state.status !== 'playing') rig.graph.rest(this.project)
      run(rig)
      return
    }
    void this.unlock().then(async (ok) => {
      if (!ok || !this.rig) return
      if (track.instrument.type === 'sampler') await this.rig.bank.loadFor(track.instrument.soundId, pitch)
      if (this.rig.graph.isReady(track)) run(this.rig)
    })
  }

  /**
   * Where the player hears the pattern right now. They react to the speakers,
   * not to the clock. Null in the song, which nothing is recorded into.
   */
  private heardPosition(): Strike | null {
    const { rig } = this
    if (!rig || this.state.status !== 'playing' || this.state.mode === 'song') return null
    const absolute = rig.clock.tickAt(rig.ctx.currentTime - this.outputLatency)
    return { tick: absolute % this.loopTicks, absolute }
  }

  /**
   * A note recorded slightly early is quantised into the near future and would
   * sound twice: once by hand, once from the pattern. This drops the second one.
   */
  skipOnce(noteId: string, absoluteTick: number): void {
    if (absoluteTick >= this.scheduledUntil) this.skipped.set(noteId, absoluteTick)
  }

  private takeSkip(noteId: string, tick: number): boolean {
    const skipped = this.skipped.get(noteId)
    // The note may have been left out in that pass because of its chance.
    if (skipped === undefined || tick < skipped - 1) return false
    this.skipped.delete(noteId)
    return tick < skipped + 1
  }

  async audition(soundId: string): Promise<void> {
    if (!(await this.unlock()) || !this.rig) return
    await this.prepare(this.rig.bank, soundId)
    this.rig.graph.audition(soundId, this.rig.ctx.currentTime)
    this.keepAwake(3)
  }

  private async prepare(bank: SampleBank, soundId: string): Promise<void> {
    const sound = findSound(soundId)
    if (sound && sound.source.kind !== 'preset') await bank.loadZoneFor(soundId, sound.rootPitch)
  }

  /** The details of a sample have changed, so its audio has to be placed anew. */
  refreshSound(soundId: string): void {
    this.rig?.bank.forget(soundId)
    if (this.project && this.rig) void this.rig.bank.loadAll(samplesOf(this.project))
  }

  /** Audio of a sound for looking at it. Works without a running context. */
  async bufferOf(soundId: string): Promise<AudioBuffer> {
    const bank = this.rig?.bank ?? new SampleBank(44100, this.read)
    const sound = findSound(soundId)
    const pitch = sound?.rootPitch ?? 60
    await bank.loadZoneFor(soundId, pitch)
    const zone = bank.peek(soundId, pitch)
    if (!zone) throw new Error(`${soundId} has no audio`)
    return zone.buffer
  }

  /** Plays sounds one after the other, `gap` seconds apart. */
  async auditionRow(soundIds: readonly string[], gap: number): Promise<void> {
    if (!(await this.unlock()) || !this.rig) return
    const { bank, ctx, graph } = this.rig
    await Promise.all(soundIds.map((id) => this.prepare(bank, id)))
    const now = ctx.currentTime
    soundIds.forEach((soundId, i) => graph.audition(soundId, now + i * gap))
    this.keepAwake(3)
  }

  // What the UI may look at

  /**
   * One animation loop for the whole app. Subscribers get the position that is
   * audible right now and write it to the DOM themselves, without React.
   */
  onFrame(listener: (frame: Frame) => void): () => void {
    this.frameListeners.add(listener)
    // Also when nothing moves, it wants to know once where things are.
    this.runFrames()
    return () => this.frameListeners.delete(listener)
  }

  /** The mixer, as long as there is something to hear in it. */
  private get mixer() {
    return this.rig?.ctx.state === 'running' ? this.rig.graph.mixer : null
  }

  /** Level of what leaves the speakers, or of one channel of the mixer. */
  readMeter(channelId?: string): MeterReading {
    if (channelId !== undefined) return this.mixer?.readMeter(channelId) ?? SILENT
    return this.mixer ? this.rig!.meter.read() : SILENT
  }

  /** Decibels per frequency band behind the effects of a channel. False if there is nothing. */
  readSpectrum(channelId: string, into: Float32Array<ArrayBuffer>): boolean {
    return this.mixer?.readSpectrum(channelId, into) ?? false
  }

  /** By how many decibels a compressor or a limiter turns down right now. */
  readReduction(channelId: string, effectId: string): number {
    return this.mixer?.readReduction(channelId, effectId) ?? 0
  }

  get info(): { sampleRate: number; latencyMs: number } | null {
    if (!this.rig) return null
    const { ctx } = this.rig
    return {
      sampleRate: ctx.sampleRate,
      latencyMs: (ctx.baseLatency + this.outputLatency) * 1000,
    }
  }

  private get outputLatency(): number {
    // Safari has no outputLatency.
    return this.rig?.ctx.outputLatency ?? 0
  }

  private keepAwake(seconds: number): void {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + seconds * 1000)
    this.runFrames()
  }

  private runFrames(): void {
    if (!this.frameRequest) this.frameRequest = requestAnimationFrame(this.frame)
  }

  private frame = (now: number): void => {
    this.frameRequest = 0
    const { rig, project, pattern } = this
    const playing = this.state.status === 'playing'
    const heardTime = rig ? rig.ctx.currentTime - this.outputLatency : 0
    const hits = this.upcomingHits.filter((hit) => hit.time <= heardTime)
    if (hits.length) this.upcomingHits = this.upcomingHits.filter((hit) => hit.time > heardTime)

    let position = this.pausedAt
    if (playing && rig) {
      const heard = rig.clock.tickAt(heardTime)
      position = this.positionAt(heard)
      // Old jumps are over once a later one has been heard.
      while (this.jumps.length > 1 && this.jumps[1]!.at <= heard) this.jumps.shift()
    }
    const isSong = this.state.mode === 'song'
    const frame: Frame = {
      playing,
      song: isSong ? position : null,
      tick: !isSong ? position : project && pattern ? patternPosition(project, pattern.id, position) : null,
      hits,
    }
    for (const listener of this.frameListeners) listener(frame)
    if (now - this.tidiedAt > 1000) {
      this.tidiedAt = now
      rig?.graph.mixer.tidy()
      // Echoes and rooms go on after everything has stopped, and so do the meters.
      const { left, right } = this.readMeter()
      if (Math.max(left, right) > INAUDIBLE_DB) this.keepAwake(3)
    }
    if (playing || this.upcomingHits.length || now < this.awakeUntil) this.runFrames()
    // The knobs stay where the song left them until its last echo is gone.
    else if (rig && project) rig.graph.rest(project)
  }
}
