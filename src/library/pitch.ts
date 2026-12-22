/** Finds out which note a recording plays. */

const LOWEST = 28
/** Enough for the highest pitch, and few enough samples to be quick. */
const RATE = 22050
const WINDOW = 0.09
/** How alike two periods have to be. Drums and chords stay below. */
const CLARITY = 0.86

/** Halves the rate until it is near enough, with a simple average against aliasing. */
function slower(data: Float32Array, rate: number): { data: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(rate / RATE))
  if (factor === 1) return { data, rate }
  const out = new Float32Array(Math.floor(data.length / factor))
  for (let i = 0; i < out.length; i++) {
    let sum = 0
    for (let j = 0; j < factor; j++) sum += data[i * factor + j]!
    out[i] = sum / factor
  }
  return { data: out, rate: rate / factor }
}

/** The first strong period of a window, after McLeod: 1 would be a perfect repetition. */
function periodAt(
  data: Float32Array,
  from: number,
  window: number,
  longest: number,
): number | null {
  const likeness = new Float32Array(longest + 2)
  for (let lag = 1; lag <= longest + 1; lag++) {
    let [product, energy] = [0, 0]
    for (let i = from; i < from + window; i++) {
      const [a, b] = [data[i]!, data[i + lag]!]
      product += a * b
      energy += a * a + b * b
    }
    likeness[lag] = energy > 0 ? (2 * product) / energy : 0
  }
  const peaks: { period: number; height: number }[] = []
  // The descent from lag zero is no period, however alike it looks.
  let lag = 1
  while (lag <= longest && likeness[lag]! > 0) lag++
  for (; lag <= longest; lag++) {
    const [left, here, right] = [likeness[lag - 1]!, likeness[lag]!, likeness[lag + 1]!]
    if (here <= 0 || here < left || here <= right) continue
    // The top lies between two samples, which matters for high notes.
    const shift = (left - right) / (2 * (left - 2 * here + right))
    peaks.push({ period: lag + shift, height: here - ((left - right) * shift) / 4 })
  }
  const best = Math.max(0, ...peaks.map((peak) => peak.height))
  if (best < CLARITY) return null
  // Two periods are as alike as one, so the shortest that comes close is it.
  return peaks.find((peak) => peak.height >= best * 0.93)!.period
}

/** MIDI pitch with cents behind the point, or null for a sound without a clear one. */
export function detectPitch(samples: Float32Array, sampleRate: number): number | null {
  const { data, rate } = slower(samples, sampleRate)
  const longest = Math.ceil(rate / LOWEST)
  const window = Math.round(rate * WINDOW)
  const last = data.length - window - longest - 2
  if (last <= 0) return null
  let peak = 0
  for (const v of data) peak = Math.max(peak, Math.abs(v))
  if (peak < 0.001) return null

  const loudEnough = (from: number) => {
    let top = 0
    for (let i = from; i < from + window; i++) top = Math.max(top, Math.abs(data[i]!))
    return top > peak * 0.12
  }
  const found: number[] = []
  // An attack has no pitch yet, and a second in the note may have changed.
  const start = Math.min(last, Math.round(rate * 0.04))
  const end = Math.min(last, Math.round(rate * 1.6))
  const windows = 9
  for (let i = 0; i < windows; i++) {
    const from = Math.round(start + ((end - start) * i) / (windows - 1))
    if (!loudEnough(from)) continue
    const period = periodAt(data, from, window, longest)
    if (period) found.push(69 + 12 * Math.log2(rate / period / 440))
  }
  if (found.length < 3) return null
  const middle = [...found].sort((a, b) => a - b)[Math.floor(found.length / 2)]!
  const steady = found.filter((p) => Math.abs(p - middle) < 0.6)
  // A melody or a sweep goes through many pitches, none of which is its root.
  if (steady.length < found.length * 0.6) return null
  return steady.reduce((sum, p) => sum + p, 0) / steady.length
}
