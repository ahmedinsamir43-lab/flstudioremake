export interface CompressorSettings {
  /** Decibels. */
  threshold: number
  ratio: number
  knee: number
  /** Seconds. */
  attack: number
  release: number
  /** Decibels on top. */
  gain: number
  /** Share of the compressed signal, 0 to 1. */
  mix: number
}

const FLOOR = 1e-6
const DB = 20 / Math.LN10

/** Decibels by which a steady level is turned down. Also what the picture of a compressor shows. */
export function reductionAt(
  level: number,
  { threshold, ratio, knee }: Pick<CompressorSettings, 'threshold' | 'ratio' | 'knee'>,
): number {
  const over = level - threshold
  const slope = 1 - 1 / ratio
  if (2 * over <= -knee) return 0
  if (2 * over < knee) return (slope * (over + knee / 2) ** 2) / (2 * knee)
  return slope * over
}

/**
 * A compressor that can listen to another signal than the one it turns down.
 * The one that browsers have cannot, and it adds loudness of its own.
 *
 * Both sides are turned down together, or a loud hit on the left would pull the
 * whole mix to the right. The level is smoothed in decibels: first the way back,
 * then the way down, so a peak within a loud passage does not let go early.
 *
 * Plain TypeScript without any audio API, so it can be tested in Node.
 */
export class Compressor {
  private slow = 0
  private smooth = 0
  /** The last gain, to glide to the next one. */
  private makeup: number | null = null

  constructor(private readonly sampleRate: number) {}

  /** `reduction` receives by how much each sample was turned down, as a gain. */
  process(
    input: readonly [Float32Array, Float32Array],
    key: readonly [Float32Array, Float32Array],
    output: readonly [Float32Array, Float32Array],
    reduction: Float32Array | undefined,
    settings: CompressorSettings,
  ): void {
    const { attack, release, gain, mix } = settings
    const down = Math.exp(-1 / (this.sampleRate * attack))
    const back = Math.exp(-1 / (this.sampleRate * release))
    const goal = Math.exp(gain / DB)
    let makeup = this.makeup ?? goal
    // Taking logarithms is most of the work, and quiet sound does not need them.
    const quiet = Math.max(FLOOR, Math.exp((settings.threshold - settings.knee / 2) / DB))
    const size = input[0].length
    const step = (goal - makeup) / size
    this.makeup = goal

    for (let i = 0; i < size; i++) {
      const peak = Math.max(Math.abs(key[0][i]!), Math.abs(key[1][i]!))
      const wanted = peak <= quiet ? 0 : reductionAt(DB * Math.log(peak), settings)
      this.slow = Math.max(wanted, back * this.slow + (1 - back) * wanted)
      this.smooth = down * this.smooth + (1 - down) * this.slow
      const turned = this.smooth < 0.001 ? 1 : Math.exp(-this.smooth / DB)
      makeup += step
      const total = 1 - mix + turned * makeup * mix
      if (reduction) reduction[i] = turned
      output[0][i] = input[0][i]! * total
      output[1][i] = input[1][i]! * total
    }
  }
}
