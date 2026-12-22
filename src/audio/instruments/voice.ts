import type { Instrument, Note } from '../../core/schema'

/** What an instrument needs to know to play one note. */
export interface Touch extends Pick<Note, 'pitch' | 'velocity'> {
  /** Context time in seconds. */
  at: number
  /** How long the key is held, or null while nobody knows yet. */
  seconds: number | null
}

/**
 * One sounding note of any instrument. The graph connects `output`, decides who
 * cuts whom, and forgets the voice when `ended` calls.
 */
export interface Voice {
  readonly output: AudioNode
  readonly startsAt: number
  /** When the last sample is due. Infinity for a key that is still held. */
  readonly endsAt: number
  /** The key goes up. The sound may ring on, depending on the instrument. */
  release(at: number): void
  /** Silence within a few milliseconds, for chokes and the stop button. */
  cut(at: number): void
  /** Follows a knob while the note sounds. */
  update?(instrument: Instrument): void
}

/** Fast enough to sound immediate, slow enough not to click. */
const CUT = 0.006
/** Times the constant of an exponential fade, after which nothing is heard. */
const TAIL = 7

/**
 * The end of a voice. Release and cut both pull the same gain to zero, so they
 * can come in any order, now or in the future, and never have to take back an
 * automation. That matters because Firefox cannot hold a value in mid-ramp.
 */
export class Fader {
  readonly node: GainNode
  private end: number

  constructor(
    ctx: BaseAudioContext,
    private readonly sources: readonly AudioScheduledSourceNode[],
    end = Infinity,
  ) {
    this.node = new GainNode(ctx)
    this.end = end
  }

  get endsAt(): number {
    return this.end
  }

  fade(at: number, constant: number): void {
    const end = at + constant * TAIL
    if (end >= this.end) return
    this.node.gain.setTargetAtTime(0, at, constant)
    this.end = end
    for (const source of this.sources) source.stop(end)
  }

  cut(at: number): void {
    this.fade(at, CUT)
  }
}
