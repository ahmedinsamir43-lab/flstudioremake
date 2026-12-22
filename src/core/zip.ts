/**
 * Writes ZIP files. Without compression, because audio hardly gets smaller by it,
 * and so the content can stay in blobs that the browser keeps out of memory.
 */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

/** Goes on from an earlier result, so that a file can be read in pieces. */
export function crc32(bytes: Uint8Array, before = 0): number {
  let crc = ~before
  for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  return ~crc >>> 0
}

export interface ZipEntry {
  name: string
  /** In bytes. */
  size: number
  crc: number
}

/** The format counts in 32 bits. */
export const ZIP_MAX = 2 ** 32 - 1

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
/** Names are UTF-8. */
const FLAGS = 0x0800

/** What goes in front of every file, and what goes behind the last one. */
export function zipFrame(
  entries: readonly ZipEntry[],
  date: Date,
): { heads: Uint8Array<ArrayBuffer>[]; end: Uint8Array<ArrayBuffer> } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const text = new TextEncoder()

  /** Numbers of two or four bytes, one after the other, and a name behind them. */
  const block = (fields: readonly (readonly [bytes: 2 | 4, value: number])[], name = new Uint8Array()) => {
    const length = fields.reduce((sum, [bytes]) => sum + bytes, 0)
    const out = new Uint8Array(length + name.length)
    const view = new DataView(out.buffer)
    let at = 0
    for (const [bytes, value] of fields) {
      if (bytes === 2) view.setUint16(at, value, true)
      else view.setUint32(at, value, true)
      at += bytes
    }
    out.set(name, length)
    return out
  }

  const heads: Uint8Array<ArrayBuffer>[] = []
  const directory: Uint8Array<ArrayBuffer>[] = []
  let at = 0
  for (const { name, size, crc } of entries) {
    const bytes = text.encode(name)
    // Version, flags, method, time, sizes and lengths stand the same way in both places.
    const shared = [
      [2, 20],
      [2, FLAGS],
      [2, 0],
      [2, time],
      [2, day],
      [4, crc],
      [4, size],
      [4, size],
      [2, bytes.length],
      [2, 0],
    ] as const
    const head = block([[4, LOCAL], ...shared], bytes)
    heads.push(head)
    directory.push(block([[4, CENTRAL], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]], bytes))
    at += head.length + size
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0)
  const tail = block([
    [4, END],
    [2, 0],
    [2, 0],
    [2, entries.length],
    [2, entries.length],
    [4, size],
    [4, at],
    [2, 0],
  ])
  const end = new Uint8Array(size + tail.length)
  let to = 0
  for (const part of [...directory, tail]) {
    end.set(part, to)
    to += part.length
  }
  return { heads, end }
}
