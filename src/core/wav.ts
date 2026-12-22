/** Writes WAV files. Reading them is left to the browser, which knows far more formats. */

export const BIT_DEPTHS = [16, 24, 32] as const
/** 32 is floating point, the others are whole numbers. */
export type BitDepth = (typeof BIT_DEPTHS)[number]

/** Noise in the last bit, so a quiet tail fades out instead of breaking up. */
function dither(): () => number {
  let state = 0x2f6e2b1
  const next = () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 2 ** 32
  }
  return () => next() - next()
}

export function encodeWav(
  channels: readonly Float32Array[],
  sampleRate: number,
  depth: BitDepth = 24,
): Uint8Array<ArrayBuffer> {
  const frames = channels[0]?.length ?? 0
  const bytes = depth / 8
  const block = bytes * channels.length
  const isFloat = depth === 32
  const size = frames * block
  const file = new Uint8Array(44 + size)
  const view = new DataView(file.buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) file[at + i] = value.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + size, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, isFloat ? 3 : 1, true)
  view.setUint16(22, channels.length, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * block, true)
  view.setUint16(32, block, true)
  view.setUint16(34, depth, true)
  text(36, 'data')
  view.setUint32(40, size, true)

  const top = 2 ** (depth - 1)
  const noise = dither()
  let at = 44
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      const value = channel[frame]!
      if (isFloat) view.setFloat32(at, value, true)
      else {
        const whole = Math.round(value * top + (depth === 16 && value !== 0 ? noise() : 0))
        const clipped = Math.max(-top, Math.min(top - 1, whole))
        if (depth === 16) view.setInt16(at, clipped, true)
        else {
          view.setUint16(at, clipped & 0xffff, true)
          view.setInt8(at + 2, clipped >> 16)
        }
      }
      at += bytes
    }
  }
  return file
}
