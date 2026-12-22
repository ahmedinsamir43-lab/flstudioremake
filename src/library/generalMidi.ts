import type { Track } from '../core/schema'
import { categories, findSound, type Sound } from './catalog'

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

/** A sound that suits a part, judged by how low it is and whether it plays chords. */
export function soundForPart(
  notes: readonly { start: number; duration: number; pitch: number }[],
): Sound {
  const average = notes.reduce((sum, n) => sum + n.pitch, 0) / Math.max(1, notes.length)
  const starts = new Set(notes.map((n) => n.start)).size
  const hasChords = notes.length > starts * 1.4
  const pick = (category: string) =>
    categories.find((node) => node.group === 'synth' && node.category === category)!.sounds[0]!
  if (average < 48 && !hasChords) return pick('Basses')
  return pick(hasChords || average < 72 ? 'Keys' : 'Plucks')
}
