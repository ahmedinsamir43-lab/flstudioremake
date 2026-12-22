import type { SampleInfo } from '../core/samples'
import { clamp } from '../core/timing'
import { colorOf, DRUM_PITCH, type Sound } from './catalog'

/** How a sample of the user appears in the library. */
export function soundOf(sample: SampleInfo): Sound {
  const { id, name, category, pack, tags, pitched, root, key, bpm, seconds, peaks } = sample
  // A loop that starts again has to stop the last round, and so has an 808.
  const mono =
    category === '808' || category === 'Sub bass' || category === 'Loops' || category === 'Vocals'
  return {
    id,
    name,
    group: 'own',
    category,
    character: pack,
    tags,
    key,
    bpm,
    pitched,
    rootPitch: pitched ? clamp(Math.round(root), 0, 127) : DRUM_PITCH,
    color: colorOf(category),
    manner: { mono },
    source: { kind: 'stored', root: pitched ? root : DRUM_PITCH, seconds, peaks },
  }
}
