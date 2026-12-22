import type { Track } from '../core/schema'
import type { Role } from '../core/tools'
import { findSound } from './catalog'

const ROLES: Record<string, Role> = {
  Kicks: 'kick',
  Snares: 'snare',
  Claps: 'clap',
  Rims: 'percussion',
  'Hi-hats': 'hat',
  Cymbals: 'cymbal',
  Percussion: 'percussion',
  '808': 'bass',
  'Sub bass': 'bass',
  'Synth bass': 'bass',
  'Electric bass': 'bass',
  'Acoustic bass': 'bass',
  Basses: 'bass',
}

/** What a track does in a beat, going by its sound. */
export function roleOf(track: Track): Role {
  const sound = findSound(track.instrument.soundId)
  if (!sound) return 'other'
  if (sound.category === 'Hi-hats' && sound.character.startsWith('open')) return 'open'
  return ROLES[sound.category] ?? (sound.pitched ? 'melody' : 'other')
}
