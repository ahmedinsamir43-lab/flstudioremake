/** Any audio file the browser knows, as samples at the given rate. */
export async function decodeAudio(data: ArrayBuffer, sampleRate: number): Promise<AudioBuffer> {
  // Decoding takes the bytes away from whoever gave them, so it gets a copy.
  return new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(data.slice(0))
}

/** Both sides added up, for measuring. */
export function toMono(buffer: AudioBuffer): Float32Array {
  const mono = buffer.getChannelData(0).slice()
  for (let channel = 1; channel < buffer.numberOfChannels; channel++) {
    const side = buffer.getChannelData(channel)
    for (let i = 0; i < mono.length; i++) mono[i]! += side[i]!
  }
  if (buffer.numberOfChannels > 1) {
    for (let i = 0; i < mono.length; i++) mono[i]! /= buffer.numberOfChannels
  }
  return mono
}

/** Loudest absolute value of all channels per column, between two shares of the buffer. */
export function peaksOfBuffer(buffer: AudioBuffer, columns: number, start = 0, end = 1): number[] {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  const from = start * buffer.length
  const size = ((end - start) * buffer.length) / columns
  return Array.from({ length: columns }, (_, column) => {
    const first = Math.floor(from + column * size)
    const last = Math.min(buffer.length, Math.max(first + 1, Math.ceil(from + (column + 1) * size)))
    let peak = 0
    for (const data of channels)
      for (let i = first; i < last; i++) peak = Math.max(peak, Math.abs(data[i]!))
    return peak
  })
}
