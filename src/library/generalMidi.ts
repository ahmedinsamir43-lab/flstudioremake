import type { Track } from '../core/schema'
import { findSound, getLibrary, type Sound } from './catalog'

/**
 * Which key means which drum on MIDI channel 10, as the General MIDI standard
 * lays them out. Several keys share one of our sounds.
 */
const DRUM_KEYS: readonly { keys: readonly number[]; soundId: string }[] = [
  { keys: [36, 35], soundId: 'factory.kick.anvil' },
  { keys: [38, 40], soundId: 'factory.snare.rivet' },
  { keys: [39], soundId: 'factory.clap.crew' },
  { keys: [37], soundId: 'factory.rim.nail' },
  { keys: [42, 44], soundId: 'factory.hat.needle' },
  { keys: [46], soundId: 'factory.hat.sizzle' },
  { keys: [49, 52, 55, 57], soundId: 'factory.cymbal.crash' },
  { keys: [51, 53, 59], soundId: 'factory.cymbal.ride' },
  { keys: [41, 43, 45, 47, 48, 50], soundId: 'factory.perc.floor' },
  { keys: [56], soundId: 'factory.perc.bell' },
  { keys: [62, 63, 60], soundId: 'factory.perc.skin-high' },
  { keys: [61, 64], soundId: 'factory.perc.skin-low' },
]
const ANY_PERCUSSION = { keys: [70], soundId: 'factory.perc.grain' }

export const drumSound = (key: number): Sound =>
  findSound((DRUM_KEYS.find(({ keys }) => keys.includes(key)) ?? ANY_PERCUSSION).soundId)!

const isOpen = (sound: Sound) => sound.character.startsWith('open')
const ofOneKind = (a: Sound, b: Sound) => a.category === b.category && isOpen(a) === isOpen(b)

/** The key other programs expect for a track, or null if it plays melodies. */
export function drumKeyOf(track: Track): number | null {
  const sound = findSound(track.instrument.soundId)
  if (!sound) return ANY_PERCUSSION.keys[0]!
  if (sound.pitched) return null
  const entry =
    DRUM_KEYS.find(({ soundId }) => soundId === sound.id) ??
    DRUM_KEYS.find(
      ({ soundId }) => sound.category !== 'Percussion' && ofOneKind(findSound(soundId)!, sound),
    )
  return (entry ?? ANY_PERCUSSION).keys[0]!
}

/** The track of a kit that a drum of a MIDI file belongs on. */
export function trackForDrum(tracks: readonly Track[], sound: Sound): Track | undefined {
  const sounds = tracks.map((track) => ({ track, own: findSound(track.instrument.soundId) }))
  return (
    sounds.find(({ own }) => own?.id === sound.id) ??
    sounds.find(
      ({ own }) => own && !own.pitched && own.category !== 'Percussion' && ofOneKind(own, sound),
    )
  )?.track
}

/** The first program of each run, and the sound for all of them up to the next one. */
const PROGRAMS: readonly (readonly [first: number, soundId: string])[] = [
  [0, 'factory.piano.grand'],
  [4, 'factory.keys.tine'],
  [6, 'factory.piano.harpsichord'],
  [7, 'factory.synth.clavis'],
  [8, 'factory.bell.music-box'],
  [11, 'factory.mallet.vibraphone'],
  [12, 'factory.mallet.marimba'],
  [14, 'factory.bell.struck'],
  [15, 'factory.harp.koto'],
  [16, 'factory.organ.drawbar'],
  [19, 'factory.organ.church'],
  [21, 'factory.organ.accordion'],
  [24, 'factory.guitar.nylon'],
  [25, 'factory.guitar.steel'],
  [26, 'factory.guitar.clean'],
  [28, 'factory.guitar.muted'],
  [29, 'factory.guitar.crunch'],
  [30, 'factory.guitar.lead'],
  [31, 'factory.guitar.clean'],
  [32, 'factory.bass.upright'],
  [33, 'factory.bass.finger'],
  [34, 'factory.bass.picked'],
  [35, 'factory.bass.finger'],
  [36, 'factory.bass.slap'],
  [38, 'factory.synth.undertow'],
  [40, 'factory.strings.violin'],
  [42, 'factory.strings.cello'],
  [44, 'factory.strings.section'],
  [45, 'factory.synth.pizz'],
  [46, 'factory.harp.concert'],
  [47, 'factory.strings.section'],
  [52, 'factory.voice.aah'],
  [53, 'factory.voice.ooh'],
  [55, 'factory.brass.section'],
  [56, 'factory.brass.trumpet'],
  [57, 'factory.brass.trombone'],
  [59, 'factory.brass.muted'],
  [60, 'factory.brass.horn'],
  [61, 'factory.brass.section'],
  [64, 'factory.wood.sax'],
  [68, 'factory.wood.clarinet'],
  [72, 'factory.wood.flute'],
  [75, 'factory.wood.pan-flute'],
  [80, 'factory.synth.arc'],
  [88, 'factory.synth.slow-heat'],
  [104, 'factory.harp.koto'],
  [105, 'factory.guitar.ukulele'],
  [106, 'factory.harp.koto'],
  [108, 'factory.mallet.kalimba'],
  [109, 'factory.organ.accordion'],
  [110, 'factory.strings.violin'],
  [111, 'factory.wood.sax'],
  [112, 'factory.bell.struck'],
  [114, 'factory.mallet.steel-pan'],
]
/** Drums and noises as an instrument of their own. Nothing here comes close. */
const FIRST_NOISE = 115

const soundOfProgram = (program: number) =>
  program < FIRST_NOISE
    ? findSound(PROGRAMS.findLast(([first]) => first <= program)?.[1] ?? '')
    : undefined

/** Categories without an instrument of their own in the list above. */
const PROGRAM_OF_CATEGORY: Record<string, number> = {
  '808': 38,
  'Sub bass': 38,
  'Synth bass': 38,
  Basses: 38,
  'Electric bass': 33,
  'Electric piano': 4,
  Keys: 4,
  Bells: 14,
  Plucks: 24,
  Pads: 89,
  Leads: 81,
  Strings: 48,
  Guitars: 25,
}

/** The number other programs know the instrument of a track by. */
export function programOf(track: Track): number {
  const { soundId } = track.instrument
  const own = PROGRAMS.find(([, id]) => id === soundId)
  return own?.[0] ?? PROGRAM_OF_CATEGORY[findSound(soundId)?.category ?? ''] ?? 0
}

/**
 * A sound that suits a part: the instrument the file asks for, or else one
 * judged by how low the part is and whether it plays chords.
 */
export function soundForPart(
  notes: readonly { start: number; duration: number; pitch: number }[],
  program?: number,
): Sound {
  const asked = program === undefined ? undefined : soundOfProgram(program)
  if (asked) return asked
  const average = notes.reduce((sum, n) => sum + n.pitch, 0) / Math.max(1, notes.length)
  const starts = new Set(notes.map((n) => n.start)).size
  const hasChords = notes.length > starts * 1.4
  const pick = (category: string) =>
    getLibrary().categories.find((node) => node.group === 'synth' && node.category === category)!.sounds[0]!
  if (average < 48 && !hasChords) return pick('Basses')
  return pick(hasChords || average < 72 ? 'Keys' : 'Plucks')
}
