import './toneSetup'
import { Context, getTransport, now, setContext } from 'tone'
import { PPQ } from '../core/schema'

/** Length of one scheduling window: a 32nd note. */
export const WINDOW_TICKS = PPQ / 8

/**
 * Tone.js wraps the 3D listener of every context, also when nobody uses it. In
 * Firefox the listener has no such parameters and Tone.js fails to start, so it
 * gets some that are connected to nothing.
 */
function completeListener(ctx: AudioContext): void {
  for (const vector of ['position', 'forward', 'up']) {
    for (const axis of ['X', 'Y', 'Z']) {
      const name = vector + axis
      if (name in ctx.listener) continue
      Object.defineProperty(ctx.listener, name, { value: new ConstantSourceNode(ctx).offset })
    }
  }
}

/** Called ahead of time for the ticks [from, to), which begin at `time`. */
export type WindowHandler = (time: number, from: number, to: number) => void

/**
 * The master clock. A thin wrapper around the Tone.js transport, which wakes up
 * from a worker about 100 ms ahead of the audio clock. It is the only place in
 * the code base that knows about Tone.js.
 */
export class Clock {
  private readonly transport
  private startedAt = { time: 0, tick: 0 }

  constructor(
    ctx: AudioContext,
    private readonly onWindow: WindowHandler,
  ) {
    completeListener(ctx)
    setContext(new Context(ctx))
    this.transport = getTransport()
    this.transport.PPQ = PPQ
    this.transport.scheduleRepeat((time) => {
      const from = Math.round(this.transport.getTicksAtTime(time) / WINDOW_TICKS) * WINDOW_TICKS
      onWindow(time, from, from + WINDOW_TICKS)
    }, `${WINDOW_TICKS}i`)
  }

  set bpm(value: number) {
    if (this.transport.bpm.value !== value) this.transport.bpm.value = value
  }

  get bpm(): number {
    return this.transport.bpm.value
  }

  /** Starts from a tick. Between two windows, the rest of the first one is sent here. */
  start(tick: number): void {
    // Not earlier than Tone's now(), which is the audio clock plus look-ahead.
    // Tone has already processed everything before it, and an earlier start is
    // dropped without a warning, together with the first beat.
    const time = now()
    const position = Math.max(0, Math.round(tick))
    this.startedAt = { time, tick: position }
    this.transport.start(time, `${position}i`)
    const nextWindow = Math.ceil(position / WINDOW_TICKS) * WINDOW_TICKS
    if (nextWindow > position) this.onWindow(time, position, nextWindow)
  }

  /** The caller keeps the position and passes it to {@link start} to resume. */
  stop(): void {
    this.transport.stop()
  }

  /** Transport position in ticks at a context time. */
  tickAt(time: number): number {
    if (time <= this.startedAt.time) return this.startedAt.tick
    return Math.max(this.startedAt.tick, this.transport.getTicksAtTime(time))
  }
}
