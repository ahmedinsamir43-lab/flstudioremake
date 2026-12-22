import type { Quirks } from './quirks'

/** Time constant for parameter moves. Fast to the ear, slow enough not to zip. */
const SMOOTH = 0.008

/**
 * Sets audio parameters without clicks, and only when they have to go somewhere
 * else. The first value of a parameter is there at once.
 */
export class Mover {
  private readonly goals = new WeakMap<AudioParam, number>()
  /** When the last move of a parameter begins. */
  private readonly moves = new WeakMap<AudioParam, number>()
  /** Set while automation hands over what happens a little later. */
  private time: number | null = null
  private readonly isLive: boolean

  constructor(private readonly ctx: BaseAudioContext) {
    this.isLive = isLive(ctx)
  }

  readonly to: Move = (param, value) => {
    const goal = this.goals.get(param)
    if (goal === value) return
    this.goals.set(param, value)
    if (goal === undefined || (!this.isLive && this.time === null)) {
      param.value = value
      return
    }
    const at = this.time ?? this.ctx.currentTime
    // What was planned for later must not undo what is wanted now.
    if ((this.moves.get(param) ?? 0) > at) param.cancelScheduledValues(at)
    param.setTargetAtTime(value, at, SMOOTH)
    this.moves.set(param, at)
  }

  /** Whatever `fn` moves begins to move at `time`. */
  at(time: number, fn: () => void): void {
    this.time = time
    try {
      fn()
    } finally {
      this.time = null
    }
  }
}

export const isLive = (ctx: BaseAudioContext) => !(ctx instanceof OfflineAudioContext)

export type Move = (param: AudioParam, value: number) => void

/** What an effect needs from around it. */
export interface UnitContext {
  ctx: BaseAudioContext
  move: Move
  /** Worklets need a secure context. Without them two effects let the sound through as it is. */
  hasWorklets: boolean
  quirks: Quirks
}

/** The audio nodes of one effect. */
export interface Unit {
  input: AudioNode
  output: AudioNode
  /** Seconds by which it is late. Others are delayed by the same, see mixerGraph.ts. */
  latency?: number
  /** Listens here if another channel makes it act. */
  key?: { node: AudioNode; input: number }
  /** Carries by how much it turns down right now, as a gain from 0 to 1. */
  reduction?: { node: AudioNode; output: number }
  apply(params: Readonly<Record<string, number>>, bpm: number, keyed: boolean): void
  /** Ends oscillators. The rest goes with its last connection. */
  stop?(): void
}

/** Mono comes in as stereo, and stays as loud. */
export const twoSided = { channelCount: 2, channelCountMode: 'explicit' } as const

export const stereo = (ctx: BaseAudioContext, gain = 1) => new GainNode(ctx, { gain, ...twoSided })

/** Q as a filter with a cutoff wants it, in decibels at the cutoff. */
export const resonanceDb = (q: number) => 20 * Math.log10(q)

/**
 * The untouched signal next to the changed one. Up to the middle of the knob
 * the original stays as loud as it is, so an echo adds something and takes
 * nothing away.
 */
export class Blend {
  readonly input: GainNode
  readonly output: GainNode
  private readonly dry: GainNode
  private readonly wet: GainNode

  constructor(ctx: BaseAudioContext) {
    this.input = stereo(ctx)
    this.output = stereo(ctx)
    this.dry = stereo(ctx)
    this.wet = stereo(ctx)
    this.input.connect(this.dry).connect(this.output)
  }

  /** Puts a chain of nodes between the input and the wet side. */
  around(first: AudioNode, last: AudioNode = first): this {
    this.input.connect(first)
    last.connect(this.wet).connect(this.output)
    return this
  }

  mix(move: Move, mix: number, trim = 1): void {
    move(this.dry.gain, Math.min(1, 2 - 2 * mix))
    move(this.wet.gain, Math.min(1, 2 * mix) * trim)
  }
}
