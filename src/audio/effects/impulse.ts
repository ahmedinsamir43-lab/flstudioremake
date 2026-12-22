export interface Room {
  /** Seconds until the tail is 60 dB down. */
  decay: number
  /** From a closet to a hall, 0 to 1. */
  size: number
  /** Hertz above which the walls swallow the sound. */
  damp: number
  /** 0 is mono, 1 is as wide as it gets. */
  width: number
}

/** The same room every time, so that an export sounds like playback. */
function noise(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0
    return state / 2 ** 31
  }
}

/** Seconds in which the treble of the tail has to fall further behind the rest. */
const STEP = 32

/**
 * Calculates how a room answers a click, for a ConvolverNode: a few clear
 * reflections first, then a tail of noise that thins out and gets darker,
 * because walls take the treble first.
 */
export function impulse(
  sampleRate: number,
  { decay, size, damp, width }: Room,
): [Float32Array, Float32Array] {
  const length = Math.max(256, Math.ceil(sampleRate * (decay * 1.05 + 0.03)))
  const fade = Math.min(length / 4, sampleRate * 0.05)
  const sides = [7, 101].map((seed) => {
    const random = noise(seed)
    const out = new Float32Array(length)

    // It takes a moment until the reflections are so dense that they become a tail.
    const build = 0.004 + size * 0.05
    const fall = -Math.log(1000) / (decay * sampleRate)
    let low = 0
    let coefficient = 0
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate
      if (i % STEP === 0) {
        const cutoff = Math.max(250, damp * 2 ** ((-2.5 * t) / decay))
        coefficient = 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate)
      }
      low += (random() - low) * coefficient
      out[i] = low * Math.exp(fall * i) * (1 - Math.exp(-t / build))
    }

    // Reflections of the nearest walls.
    const early = 10
    let at = 0.003 + size * 0.008
    for (let n = 0; n < early; n++) {
      const sample = Math.round(at * sampleRate)
      const level = 0.9 * 0.78 ** n * Math.exp(fall * sample)
      if (sample + 1 < length) {
        out[sample]! += random() > 0 ? level : -level
        // Softened by the wall, so it is a reflection and not a tick.
        out[sample + 1]! += out[sample]! * 0.5
      }
      at += (0.002 + size * 0.011) * (1 + 0.5 * random())
    }
    for (let i = 0; i < fade; i++) out[length - 1 - i]! *= i / fade
    return out
  }) as [Float32Array, Float32Array]

  const [left, right] = sides
  for (let i = 0; i < length; i++) {
    const middle = (left[i]! + right[i]!) / 2
    const side = ((left[i]! - right[i]!) / 2) * width
    left[i] = middle + side
    right[i] = middle - side
  }
  return sides
}
