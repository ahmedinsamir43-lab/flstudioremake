/** The tag at the start of an MP3 file: what it is called, and how fast it goes. */

export interface Id3Tag {
  title: string
  bpm: number
}

/** ID3v2.3, which every player and every DAW reads. */
export function encodeId3({ title, bpm }: Id3Tag): Uint8Array<ArrayBuffer> {
  const frames = [
    ['TIT2', title],
    ['TBPM', String(Math.round(bpm))],
    ['TSSE', 'BEATFORGE'],
  ].map(([id, value]) => frame(id!, value!))
  const size = frames.reduce((sum, f) => sum + f.length, 0)
  const tag = new Uint8Array(10 + size)
  // Seven bits per byte, so that no player mistakes the size for the start of the music.
  tag.set([...ascii('ID3'), 3, 0, 0, ...[21, 14, 7, 0].map((shift) => (size >> shift) & 0x7f)])
  let at = 10
  for (const part of frames) {
    tag.set(part, at)
    at += part.length
  }
  return tag
}

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0))

function frame(id: string, value: string): Uint8Array {
  const out = new Uint8Array(10 + 3 + value.length * 2)
  const view = new DataView(out.buffer)
  out.set(ascii(id))
  view.setUint32(4, out.length - 10)
  // UTF-16 with a mark for the order of its bytes.
  out[10] = 1
  view.setUint16(11, 0xfeff, true)
  for (let i = 0; i < value.length; i++) view.setUint16(13 + i * 2, value.charCodeAt(i), true)
  return out
}
