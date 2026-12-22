const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** Short random id. 12 characters of base 36 are about 62 bits. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  let out = ''
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length]
  return out
}
