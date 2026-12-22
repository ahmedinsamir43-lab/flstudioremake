import type { Project } from '../core/schema'
import { findSound, type Sound } from '../library/catalog'
import { decodeAudio } from './decode'
import { renderZone } from './renderer'

/** The sounds a project needs as samples. Synthesizers need none. */
export const samplesOf = (project: Project): string[] => [
  ...project.tracks.flatMap(({ instrument }) =>
    instrument.type === 'sampler' ? [instrument.soundId] : [],
  ),
  ...project.arrangement.clips.flatMap((clip) => (clip.type === 'audio' ? [clip.soundId] : [])),
]

/** Fetches the file of a sound that is not made from code. */
export type SampleReader = (soundId: string) => Promise<ArrayBuffer>

export type SampleErrorHandler = (soundId: string, error: unknown) => void

/** One recording of an instrument, and the pitch it was made at. */
export interface Zone {
  root: number
  buffer: AudioBuffer
  /** The part that repeats while a key is held, in seconds. */
  loop: { start: number; end: number } | null
}

const nearest = <T>(items: readonly T[], distance: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>(
    (best, item) => (best === undefined || distance(item) < distance(best) ? item : best),
    undefined,
  )

/** The pitches a sound has recordings of. A sound that is missing gets one, so that loading it can fail. */
function zonesOf(sound: Sound | undefined): readonly number[] {
  if (sound?.source.kind === 'code') return sound.source.zones
  return [sound?.source.kind === 'stored' ? sound.source.root : 0]
}

/**
 * Turns sound ids into AudioBuffers and keeps them. Buffers are independent of
 * an AudioContext, so live playback, waveforms and offline rendering share them.
 */
export class SampleBank {
  private readonly zones = new Map<string, Zone[]>()
  private readonly pending = new Map<string, Promise<void>>()

  constructor(
    readonly sampleRate: number,
    private readonly read: SampleReader,
    private readonly onError: SampleErrorHandler = () => {},
  ) {}

  /**
   * The recording closest to a pitch, out of those that are ready. Safe to call
   * on the scheduling path.
   */
  peek(soundId: string, pitch: number): Zone | undefined {
    const zones = this.zones.get(soundId)
    return zones && nearest(zones, ({ root }) => Math.abs(root - pitch))
  }

  /** Loads a sound once, with all its zones. One that failed may be tried again. */
  async load(soundId: string): Promise<void> {
    const sound = findSound(soundId)
    const home = sound?.rootPitch ?? 0
    const zones = zonesOf(sound)
    // From the middle of the keyboard outwards, because that is what is played first.
    const order = [...zones].sort((a, b) => Math.abs(a - home) - Math.abs(b - home))
    await Promise.all(order.map((root) => this.loadZone(soundId, root)))
  }

  /** Only the zone for one note, to listen to a sound. */
  async loadZoneFor(soundId: string, pitch: number): Promise<void> {
    await this.loadZone(soundId, nearest(zonesOf(findSound(soundId)), (zone) => Math.abs(zone - pitch))!)
  }

  /** What one note needs right now. The rest goes on loading behind it. */
  async loadFor(soundId: string, pitch: number): Promise<void> {
    await this.loadZoneFor(soundId, pitch)
    void this.load(soundId)
  }

  async loadAll(soundIds: Iterable<string>): Promise<void> {
    await Promise.all([...new Set(soundIds)].map((id) => this.load(id)))
  }

  private loadZone(soundId: string, root: number): Promise<void> {
    if (this.zones.get(soundId)?.some((zone) => zone.root === root)) return Promise.resolve()
    const key = `${soundId}@${root}`
    const running = this.pending.get(key)
    if (running) return running
    const task = this.render(soundId, root)
      .then((zone) => {
        const known = this.zones.get(soundId)
        if (known) known.push(zone)
        else this.zones.set(soundId, [zone])
      })
      .catch((error: unknown) => this.onError(soundId, error))
      .finally(() => this.pending.delete(key))
    this.pending.set(key, task)
    return task
  }

  /** After its details have changed. Notes that sound go on with what they have. */
  forget(soundId: string): void {
    this.zones.delete(soundId)
  }

  private async render(soundId: string, root: number): Promise<Zone> {
    const { sampleRate } = this
    const source = findSound(soundId)?.source
    if (source?.kind === 'stored') {
      return { root: source.root, buffer: await decodeAudio(await this.read(soundId), sampleRate), loop: null }
    }
    const { data, loop } = await renderZone(soundId, root, sampleRate)
    const buffer = new AudioBuffer({ length: data.length, sampleRate })
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
    return {
      root,
      buffer,
      loop: loop ? { start: loop[0] / sampleRate, end: loop[1] / sampleRate } : null,
    }
  }
}
