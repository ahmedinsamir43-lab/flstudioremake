import type { SampleDetails } from '../core/samples'
import { NAME_MAX, type MusicalKey } from '../core/schema'
import { DRUM_PITCH } from './catalog'

/**
 * Sample packs say in their file names what they contain, like
 * `808_Bounce_F#_140bpm.wav`. This reads it, so nobody has to sort by hand.
 */

/** First match wins, so the special comes before the general. */
const KINDS: readonly (readonly [words: RegExp, category: string, pitched: boolean])[] = [
  [/\b(loops?|breaks?|breakbeat|top ?line|melod(y|ies))\b/, 'Loops', false],
  [/\b(vox|vocals?|voices?|adlibs?|acapella|chants?|phrase)\b/, 'Vocals', false],
  [/\b(808s?)\b/, '808', true],
  [/\b(kicks?|bd|kik|bass ?drum)\b/, 'Kicks', false],
  [/\b(snares?|sd|snr)\b/, 'Snares', false],
  [/\b(claps?|snaps?)\b/, 'Claps', false],
  [/\b(hi ?hats?|hats?|hh|oh|ch|open ?hat|closed ?hat)\b/, 'Hi-hats', false],
  [/\b(rims?|rimshots?|side ?stick)\b/, 'Rims', false],
  [/\b(crash|ride|cymbals?|splash|china)\b/, 'Cymbals', false],
  [
    /\b(percs?|percussion|congas?|bongos?|shakers?|toms?|tamb(ourine)?|cowbell|triangle|claves?|djembe|tabla)\b/,
    'Percussion',
    false,
  ],
  [/\b(risers?|uplifters?|build ?ups?)\b/, 'Risers', false],
  [/\b(impacts?|booms?|hits?|downlifters?)\b/, 'Impacts', false],
  [/\b(sweeps?|transitions?|whoosh|swoosh)\b/, 'Transitions', false],
  [/\b(fx|sfx|foley|textures?|ambien(t|ce)|noise|atmos?|vinyl)\b/, 'Textures', false],
  [/\b(subs?)\b/, 'Sub bass', true],
  [/\b(bass(es)?|reese)\b/, 'Basses', true],
  [/\b(guitars?|gtr)\b/, 'Guitars', true],
  [/\b(pianos?)\b/, 'Piano', true],
  [/\b(keys?|rhodes|wurli|epiano|organ|clav)\b/, 'Keys', true],
  [/\b(pads?|drones?)\b/, 'Pads', true],
  [/\b(strings?|violins?|cello|orchestra)\b/, 'Strings', true],
  [/\b(brass|trumpets?|horns?|trombone)\b/, 'Brass', true],
  [/\b(flutes?|sax(ophone)?|clarinet)\b/, 'Woodwinds', true],
  [/\b(bells?|mallets?|kalimba|marimba|vibes)\b/, 'Bells', true],
  [/\b(plucks?|harp)\b/, 'Plucks', true],
  [/\b(leads?|synths?|arps?)\b/, 'Leads', true],
  [/\b(stabs?|chords?)\b/, 'Stabs', true],
]
/** Longer than this and without a name, it is more likely a loop than a hit. */
const LOOP_SECONDS = 3.2

/** What the app offers for sorting samples. */
export const SAMPLE_CATEGORIES: readonly string[] = [
  ...new Set([...KINDS.map(([, category]) => category), 'One-shots']),
].sort((a, b) => a.localeCompare(b))

const PITCH_CLASS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const pitchClass = (letter: string, sign = '') =>
  (PITCH_CLASS[letter.toLowerCase()]! + (/[#♯s]/.test(sign) ? 1 : /[b♭]/.test(sign) ? -1 : 0) + 12) % 12

/**
 * `F#m`, `Cmin`, `Bb`, `G major`. A letter alone is only a key when it is upper
 * case and the sound is musical. `Kick A` is just the first of several kicks.
 */
function keyIn(words: readonly string[], isMusical: boolean): MusicalKey | null {
  for (const [i, word] of words.entries()) {
    const match = /^([A-Ga-g])([#♯b♭]?)(maj|major|min|minor|m|M)?$/.exec(word)
    if (!match) continue
    const [, letter = '', sign = '', quality = ''] = match
    const next = words[i + 1]?.toLowerCase() ?? ''
    const said = quality || (/^(maj|major|min|minor)$/.test(next) ? next : '')
    if (!said && !sign && !(isMusical && letter === letter.toUpperCase())) continue
    return {
      root: pitchClass(letter, sign),
      scale: said === 'M' || said.toLowerCase().startsWith('maj') ? 'major' : 'minor',
    }
  }
  return null
}

/** `C2` or `F#1`, with C4 in the middle of the piano. */
function rootIn(words: readonly string[]): number | null {
  for (const word of words) {
    const match = /^([A-Ga-g])([#♯b♭]?)(-?[0-8])$/.exec(word)
    if (match) return pitchClass(match[1]!, match[2]) + (Number(match[3]) + 1) * 12
  }
  return null
}

function tempoIn(words: readonly string[], isLoop: boolean): number | null {
  for (const [i, word] of words.entries()) {
    const match = /^(\d{2,3})(bpm)?$/i.exec(word)
    if (!match) continue
    const bpm = Number(match[1])
    const isSaid = match[2] !== undefined || /^bpm$/i.test(words[i + 1] ?? '')
    if (bpm >= 50 && bpm <= 220 && (isSaid || (isLoop && word !== '808'))) return bpm
  }
  return null
}

const nearest = (pitchClass: number, to: number) => to + ((((pitchClass - to) % 12) + 18) % 12) - 6

interface Heard {
  seconds: number
  /** From detectPitch. */
  pitch: number | null
}

/** Details for a new sample, from its file name, its folders and what it sounds like. */
export function describeSample(
  fileName: string,
  folders: readonly string[],
  heard: Heard,
): SampleDetails {
  const stem = fileName.replace(/\.[a-z0-9]{2,5}$/i, '')
  const split = (text: string) => text.split(/[\s_\-.()[\]]+/).filter(Boolean)
  const words = split(stem)
  const plain = (text: string) =>
    split(text.replace(/([a-z])([A-Z])/g, '$1 $2'))
      .join(' ')
      .toLowerCase()
      .replace(/([a-z])\d+\b/g, '$1')
  // The name knows best. Folders help when it says nothing, the innermost first.
  const kind = [stem, ...[...folders].reverse()]
    .map((text) => KINDS.find(([pattern]) => pattern.test(plain(text))))
    .find((found) => found !== undefined)
  const isLong = heard.seconds > LOOP_SECONDS
  const category = kind?.[1] ?? (isLong ? 'Loops' : 'One-shots')
  const isLoop = category === 'Loops'
  const pitched = kind ? kind[2] : !isLong && heard.pitch !== null

  const key = keyIn(words, pitched || isLoop)
  const said = rootIn(words)
  const heardFits =
    heard.pitch !== null && (said === null || Math.abs(((heard.pitch - said + 6) % 12) - 6) < 1.2)
  const root = !pitched
    ? DRUM_PITCH
    : heardFits
      ? heard.pitch!
      : (said ?? (key ? nearest(key.root, 60) : DRUM_PITCH))
  return {
    name: words.join(' ').slice(0, NAME_MAX).trim() || 'Sample',
    category,
    tags: [],
    license: '',
    pitched,
    root: Math.round(root * 100) / 100,
    key: key ?? (said !== null && isLoop ? { root: ((said % 12) + 12) % 12, scale: 'minor' } : null),
    bpm: tempoIn(words, isLoop),
  }
}
