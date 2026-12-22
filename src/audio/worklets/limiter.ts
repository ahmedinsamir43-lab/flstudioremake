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
  private readonly release: number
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

  constructor(
    sampleRate: number,
    private readonly ceiling = 0.966, // -0.3 dBFS
    lookAheadSeconds = 0.003,
    releaseSeconds = 0.08,
  ) {
    const length = Math.max(1, Math.round(sampleRate * lookAheadSeconds))
    this.latency = length
    this.release = 1 - Math.exp(-1 / (sampleRate * releaseSeconds))
    this.left = new Float32Array(length)
    this.right = new Float32Array(length)
    this.queueGain = new Float64Array(length + 1)
    this.queueTime = new Float64Array(length + 1)
    this.averaged = new Float64Array(length).fill(1)
    this.sum = length
  }

  /** Reads and writes blocks of the same length. In and out may be the same arrays. */
  process(
    inLeft: Float32Array,
    inRight: Float32Array,
    outLeft: Float32Array,
    outRight: Float32Array,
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
      this.position = (at + 1) % latency
    }
  }
}
