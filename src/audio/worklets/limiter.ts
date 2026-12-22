/** What the master is limited to. */
export const CEILING_DB = -0.3
export const RELEASE = 0.08
/** Seconds by which everything is late. */
export const LOOK_AHEAD = 0.003

export const lookAheadSamples = (sampleRate: number) => Math.max(1, Math.round(sampleRate * LOOK_AHEAD))

/**
 * Look-ahead peak limiter for a stereo bus.
 *
 * The signal is delayed by a few milliseconds, so the gain can move down before
 * a peak arrives instead of after it. The steps guarantee the ceiling:
 *
 * 1. the gain each sample needs to stay under the ceiling
 * 2. the lowest of those over the look-ahead, which holds it until the peak is out
 * 3. a slow way back up
 * 4. a moving average as long as the look-ahead, which turns steps into slopes.
 *    Every value it averages is low enough for the sample that leaves the delay.
 *
 * Plain TypeScript without any audio API, so it can be tested in Node.
 */
export class Limiter {
  /** Delay in samples that the look-ahead costs. */
  readonly latency: number
  private ceiling = 1
  private release = 0
  private readonly current: [number, number] = [NaN, NaN]
  private readonly left: Float32Array
  private readonly right: Float32Array
  private position = 0

  // Sliding minimum as a monotonic queue: values rise from head to tail.
  private readonly queueGain: Float64Array
  private readonly queueTime: Float64Array
  private head = 0
  private size = 0
  private time = 0

  private envelope = 1
  private readonly averaged: Float64Array
  private sum: number

  constructor(private readonly sampleRate: number) {
    const length = lookAheadSamples(sampleRate)
    this.latency = length
    this.set(CEILING_DB, RELEASE)
    this.left = new Float32Array(length)
    this.right = new Float32Array(length)
    this.queueGain = new Float64Array(length + 1)
    this.queueTime = new Float64Array(length + 1)
    this.averaged = new Float64Array(length).fill(1)
    this.sum = length
  }

  /** The ceiling in decibels and the way back up in seconds. */
  set(ceilingDb: number, release: number): void {
    if (this.current[0] === ceilingDb && this.current[1] === release) return
    this.current[0] = ceilingDb
    this.current[1] = release
    this.ceiling = 10 ** (ceilingDb / 20)
    this.release = 1 - Math.exp(-1 / (this.sampleRate * release))
  }

  /** Reads and writes blocks of the same length. In and out may be the same arrays. */
  process(
    inLeft: Float32Array,
    inRight: Float32Array,
    outLeft: Float32Array,
    outRight: Float32Array,
    reduction?: Float32Array,
  ): void {
    const { latency, ceiling, queueGain, queueTime } = this
    const capacity = latency + 1
    for (let i = 0; i < inLeft.length; i++) {
      const l = inLeft[i]!
      const r = inRight[i]!
      const peak = Math.max(Math.abs(l), Math.abs(r))
      const needed = peak > ceiling ? ceiling / peak : 1

      while (this.size > 0 && queueGain[(this.head + this.size - 1) % capacity]! >= needed) {
        this.size--
      }
      if (this.size > 0 && queueTime[this.head]! < this.time - latency) {
        this.head = (this.head + 1) % capacity
        this.size--
      }
      const tail = (this.head + this.size) % capacity
      queueGain[tail] = needed
      queueTime[tail] = this.time
      this.size++
      this.time++

      const lowest = queueGain[this.head]!
      this.envelope =
        lowest < this.envelope ? lowest : this.envelope + (lowest - this.envelope) * this.release

      const at = this.position
      this.sum += this.envelope - this.averaged[at]!
      this.averaged[at] = this.envelope
      const gain = this.sum / latency

      const delayedLeft = this.left[at]!
      const delayedRight = this.right[at]!
      this.left[at] = l
      this.right[at] = r
      outLeft[i] = delayedLeft * gain
      outRight[i] = delayedRight * gain
      if (reduction) reduction[i] = gain
      this.position = (at + 1) % latency
    }
  }
}
