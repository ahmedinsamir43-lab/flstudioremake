import type { SamplerInstrument } from '../core/schema'
import type { GroupId, Rendered } from './catalog'
import * as held from './dsp/held'
import * as struck from './dsp/struck'

/**
 * Real instruments, calculated from how they work: strings and bars from their
 * modes, bowed and blown ones from their wave and their body. Every zone is
 * rendered at its own pitch, so a low note is a low note and not a slow high one.
 */

export interface InstrumentEntry {
  id: string
  name: string
  group: GroupId
  category: string
  character: string
  rootPitch: number
  zones: readonly number[]
  render: (sampleRate: number, root: number) => Rendered
  manner: Pick<SamplerInstrument, 'mono' | 'gate' | 'envelope'>
}

type Naming = readonly [id: string, name: string, character: string]
type Range = readonly [lowest: number, highest: number, step: number]

const span = ([lowest, highest, step]: Range) =>
  Array.from({ length: Math.floor((highest - lowest) / step) + 1 }, (_, i) => lowest + i * step)

/** The zone in the middle of the keyboard is the one the library plays. */
const homeOf = (zones: readonly number[], home: number) =>
  zones.reduce((best, zone) => (Math.abs(zone - home) < Math.abs(best - home) ? zone : best))

/** The recording brings its own attack and decay, only the end is up to the key. */
const fading = (release = 0.15) => ({ attack: 0.001, decay: 0.3, sustain: 1, release })

interface Habits {
  /** Where the instrument feels at home. */
  home: number
  range: Range
  /** Seconds to die away after the key. Left out, notes ring to their end. */
  release?: number
}

/** Plucked and struck. They fade by themselves, and a chord rings together. */
const ringing =
  (category: string, group: GroupId = 'band') =>
  (
    [id, name, character]: Naming,
    { home, range, release }: Habits,
    render: (sr: number, root: number) => Float32Array,
  ): InstrumentEntry => {
    const zones = span(range)
    return {
      id,
      name,
      character,
      category,
      group,
      zones,
      rootPitch: homeOf(zones, home),
      render: (sr, root) => ({ data: render(sr, root) }),
      manner: { mono: false, gate: release !== undefined, envelope: fading(release) },
    }
  }

/** Bowed, blown and sung. They last as long as the key is down. */
const lasting =
  (category: string) =>
  (
    [id, name, character]: Naming,
    { home, range, release = 0.3 }: Habits,
    render: (sr: number, root: number) => Rendered,
  ): InstrumentEntry => {
    const zones = span(range)
    return {
      id,
      name,
      character,
      category,
      group: 'band',
      zones,
      render,
      rootPitch: homeOf(zones, home),
      manner: { mono: false, gate: true, envelope: fading(release) },
    }
  }

const piano = ringing('Piano')
const guitar = ringing('Guitars')
const strings = lasting('Strings')
const bows = ringing('Strings')
const brass = lasting('Brass')
const wood = lasting('Woodwinds')
const mallet = ringing('Mallets')
const harps = ringing('Harps')
const organ = lasting('Organs')
const voice = lasting('Voices')
const electricBass = ringing('Electric bass', 'bass')
const acousticBass = ringing('Acoustic bass', 'bass')

export const factoryInstruments: readonly InstrumentEntry[] = [
  electricBass(
    ['bass.picked', 'Picked', 'with a plectrum'],
    { home: 36, range: [28, 60, 4], release: 0.25 },
    struck.pickedBass,
  ),
  electricBass(
    ['bass.slap', 'Slap', 'funk, metallic'],
    { home: 36, range: [28, 60, 4], release: 0.2 },
    struck.slapBass,
  ),
  acousticBass(
    ['bass.upright', 'Upright', 'jazz, wooden'],
    { home: 36, range: [28, 60, 4], release: 0.3 },
    struck.uprightBass,
  ),

  piano(
    ['piano.grand', 'Grand Piano', 'full, clear'],
    { home: 60, range: [24, 104, 5], release: 0.45 },
    struck.grandPiano,
  ),
  piano(
    ['piano.felt', 'Felt Piano', 'soft, intimate'],
    { home: 60, range: [24, 99, 5], release: 0.6 },
    struck.feltPiano,
  ),
  piano(
    ['piano.harpsichord', 'Harpsichord', 'baroque, bright'],
    { home: 60, range: [30, 90, 5], release: 0.25 },
    struck.harpsichord,
  ),

  guitar(
    ['guitar.nylon', 'Nylon Guitar', 'acoustic, warm'],
    { home: 60, range: [40, 84, 4], release: 0.45 },
    struck.nylonGuitar,
  ),
  guitar(
    ['guitar.steel', 'Steel Guitar', 'acoustic, bright'],
    { home: 60, range: [40, 84, 4], release: 0.45 },
    struck.steelGuitar,
  ),
  guitar(
    ['guitar.twelve', 'Twelve String', 'acoustic, shimmering'],
    { home: 60, range: [40, 80, 5], release: 0.45 },
    struck.twelveString,
  ),
  guitar(
    ['guitar.ukulele', 'Ukulele', 'small, sunny'],
    { home: 67, range: [55, 87, 4], release: 0.35 },
    struck.ukulele,
  ),
  guitar(
    ['guitar.clean', 'Clean Electric', 'round, glassy'],
    { home: 60, range: [40, 84, 4], release: 0.35 },
    struck.cleanGuitar,
  ),
  guitar(
    ['guitar.muted', 'Palm Mute', 'electric, short'],
    { home: 52, range: [40, 76, 4] },
    struck.mutedGuitar,
  ),
  guitar(
    ['guitar.crunch', 'Crunch Electric', 'overdriven'],
    { home: 52, range: [40, 80, 5], release: 0.25 },
    struck.crunchGuitar,
  ),
  guitar(
    ['guitar.lead', 'Lead Electric', 'distorted, singing'],
    { home: 64, range: [40, 85, 5], release: 0.25 },
    struck.leadGuitar,
  ),
  guitar(
    ['guitar.power', 'Power Chord', 'distorted, root and fifth'],
    { home: 45, range: [35, 65, 5], release: 0.2 },
    struck.powerChord,
  ),

  strings(
    ['strings.violin', 'Violin', 'solo'],
    { home: 72, range: [55, 100, 5], release: 0.35 },
    held.violin,
  ),
  strings(
    ['strings.cello', 'Cello', 'solo, dark'],
    { home: 48, range: [36, 76, 5], release: 0.4 },
    held.cello,
  ),
  strings(
    ['strings.section', 'String Section', 'orchestra, wide'],
    { home: 60, range: [36, 96, 6], release: 0.8 },
    held.stringSection,
  ),
  bows(
    ['strings.spiccato', 'Spiccato', 'orchestra, short'],
    { home: 60, range: [36, 96, 6] },
    held.spiccato,
  ),

  brass(
    ['brass.trumpet', 'Trumpet', 'solo, bright'],
    { home: 67, range: [52, 87, 5], release: 0.2 },
    held.trumpet,
  ),
  brass(
    ['brass.muted', 'Muted Trumpet', 'thin, jazzy'],
    { home: 67, range: [52, 87, 5], release: 0.2 },
    held.mutedTrumpet,
  ),
  brass(
    ['brass.trombone', 'Trombone', 'solo, deep'],
    { home: 52, range: [36, 72, 6], release: 0.25 },
    held.trombone,
  ),
  brass(
    ['brass.horn', 'French Horn', 'round, distant'],
    { home: 55, range: [36, 78, 6], release: 0.4 },
    held.frenchHorn,
  ),
  brass(
    ['brass.section', 'Brass Section', 'hits and swells'],
    { home: 60, range: [40, 85, 5], release: 0.25 },
    held.brassSection,
  ),

  wood(['wood.flute', 'Flute', 'airy'], { home: 72, range: [59, 95, 6], release: 0.25 }, held.flute),
  wood(
    ['wood.clarinet', 'Clarinet', 'hollow, warm'],
    { home: 62, range: [50, 92, 6], release: 0.2 },
    held.clarinet,
  ),
  wood(
    ['wood.sax', 'Saxophone', 'smoky'],
    { home: 62, range: [44, 84, 5], release: 0.25 },
    held.saxophone,
  ),
  wood(
    ['wood.pan-flute', 'Pan Flute', 'breathy'],
    { home: 72, range: [59, 89, 6], release: 0.35 },
    held.panFlute,
  ),

  mallet(
    ['mallet.marimba', 'Marimba', 'wooden, soft'],
    { home: 60, range: [45, 93, 6] },
    struck.marimba,
  ),
  mallet(
    ['mallet.vibraphone', 'Vibraphone', 'metal, trembling'],
    { home: 65, range: [53, 89, 6] },
    struck.vibraphone,
  ),
  mallet(['mallet.kalimba', 'Kalimba', 'thumb piano'], { home: 72, range: [54, 90, 6] }, struck.kalimba),
  mallet(
    ['mallet.steel-pan', 'Steel Pan', 'caribbean'],
    { home: 67, range: [55, 91, 6] },
    struck.steelPan,
  ),

  harps(['harp.concert', 'Harp', 'soft, long'], { home: 65, range: [35, 95, 5] }, struck.harp),
  harps(['harp.koto', 'Koto', 'japanese, sharp'], { home: 62, range: [47, 87, 5] }, struck.koto),

  organ(
    ['organ.drawbar', 'Drawbar Organ', 'soul, rotating'],
    { home: 60, range: [36, 90, 6], release: 0.1 },
    held.drawbarOrgan,
  ),
  organ(
    ['organ.church', 'Church Organ', 'pipes, solemn'],
    { home: 60, range: [36, 90, 6], release: 0.6 },
    held.churchOrgan,
  ),
  organ(
    ['organ.accordion', 'Accordion', 'reeds, street'],
    { home: 62, range: [50, 86, 6], release: 0.2 },
    held.accordion,
  ),

  voice(
    ['voice.aah', 'Choir Aah', 'open'],
    { home: 60, range: [42, 82, 5], release: 0.7 },
    held.choirAah,
  ),
  voice(
    ['voice.ooh', 'Choir Ooh', 'closed, soft'],
    { home: 60, range: [42, 82, 5], release: 0.8 },
    held.choirOoh,
  ),
]
