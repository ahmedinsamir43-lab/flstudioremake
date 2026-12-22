import { createEncoder } from 'wasm-media-encoders'
import wasm from 'wasm-media-encoders/wasm/mp3?url'

/** LAME, compiled to WebAssembly. Its license is in public/licenses/lame.txt. */
export async function createMp3Encoder(sampleRate: number, kbps: number) {
  const encoder = await createEncoder('audio/mpeg', new URL(wasm, document.baseURI).href)
  // Both rates, or it would choose a lower one for a low bitrate.
  encoder.configure({ sampleRate, outputSampleRate: sampleRate as 44100, channels: 2, bitrate: kbps as 320 })
  // What it returns lies in its own memory and is overwritten by the next call.
  return {
    encode: (channels: Float32Array[]): Uint8Array<ArrayBuffer> => new Uint8Array(encoder.encode(channels)),
    finish: (): Uint8Array<ArrayBuffer> => new Uint8Array(encoder.finalize()),
  }
}
