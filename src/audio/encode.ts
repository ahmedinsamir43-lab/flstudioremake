import { encodeId3, type Id3Tag } from '../core/id3'
import { wavFrames, wavHeader, type BitDepth } from '../core/wav'
import { crc32, zipFrame, ZIP_MAX, type ZipEntry } from '../core/zip'
import type { Take } from './bounce'

/** Turns rendered audio into files, in small steps, so that the page goes on answering. */

export type Encoding = { type: 'wav'; depth: BitDepth } | { type: 'mp3'; kbps: number }

export interface Work {
  /** From 0 to 1. */
  onProgress?: (share: number) => void
  signal?: AbortSignal
}

/** Milliseconds of work between two breaks. */
const STRETCH = 20

/** Calls `step` for one second of audio after the other. */
async function inSteps(
  frames: number,
  size: number,
  { onProgress, signal }: Work,
  step: (from: number, to: number) => void,
): Promise<void> {
  let since = performance.now()
  for (let from = 0; from < frames; from += size) {
    step(from, Math.min(frames, from + size))
    if (performance.now() - since < STRETCH) continue
    onProgress?.(from / frames)
    await new Promise((resolve) => setTimeout(resolve))
    signal?.throwIfAborted()
    since = performance.now()
  }
}

export async function encodeTake(take: Take, encoding: Encoding, tag: Id3Tag, work: Work = {}): Promise<Blob> {
  const { channels, sampleRate } = take
  const frames = channels[0].length
  const parts: BlobPart[] = []
  if (encoding.type === 'wav') {
    const write = wavFrames(channels, encoding.depth)
    parts.push(wavHeader(channels.length, frames, sampleRate, encoding.depth))
    await inSteps(frames, sampleRate, work, (from, to) => parts.push(write(from, to)))
    return new Blob(parts, { type: 'audio/wav' })
  }
  // Only who asks for an MP3 has to load the encoder.
  const { createMp3Encoder } = await import('./mp3')
  const encoder = await createMp3Encoder(sampleRate, encoding.kbps)
  parts.push(encodeId3(tag))
  await inSteps(frames, sampleRate, work, (from, to) =>
    parts.push(encoder.encode(channels.map((data) => data.subarray(from, to)))),
  )
  parts.push(encoder.finish())
  return new Blob(parts, { type: 'audio/mpeg' })
}

/** One file out of many. */
export async function zipFiles(files: readonly { name: string; blob: Blob }[], work: Work = {}): Promise<Blob> {
  const total = files.reduce((sum, { blob }) => sum + blob.size, 0)
  if (total > ZIP_MAX * 0.99) throw new RangeError('The files are too large for one ZIP')
  const entries: ZipEntry[] = []
  for (const { name, blob } of files) {
    let crc = 0
    for (let at = 0; at < blob.size; at += 2 ** 22) {
      crc = crc32(new Uint8Array(await blob.slice(at, at + 2 ** 22).arrayBuffer()), crc)
      work.signal?.throwIfAborted()
    }
    entries.push({ name, size: blob.size, crc })
  }
  const { heads, end } = zipFrame(entries, new Date())
  return new Blob([...files.flatMap(({ blob }, i) => [heads[i]!, blob]), end], { type: 'application/zip' })
}
