import type { Project } from '../core/schema'
import { findSound } from '../library/catalog'
import { renderZone } from './renderer'

/** The sounds a project needs as samples. Synthesizers need none. */
export const samplesOf = (project: Project): string[] =>
  project.tracks.flatMap(({ instrument }) =>
    instrument.type === 'sampler' ? [instrument.soundId] : [],
  )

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

/**
 * Turns sound ids into AudioBuffers and keeps them. Buffers are independent of
 * an AudioContext, so live playback, waveforms and offline rendering share them.
 */
export class SampleBank {
  private readonly zones = new Map<string, Zone[]>()
  private readonly pending = new Map<string, Promise<void>>()

  constructor(
    readonly sampleRate: number,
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
    const zones = sound?.source.kind === 'code' ? sound.source.zones : [0]
    const home = sound?.rootPitch ?? 0
    // From the middle of the keyboard outwards, because that is what is played first.
    const order = [...zones].sort((a, b) => Math.abs(a - home) - Math.abs(b - home))
    await Promise.all(order.map((root) => this.loadZone(soundId, root)))
  }

  /** Only the zone for one note, to listen to a sound. */
  async loadZoneFor(soundId: string, pitch: number): Promise<void> {
    const source = findSound(soundId)?.source
    if (source?.kind !== 'code') return this.load(soundId)
    const root = nearest(source.zones, (zone) => Math.abs(zone - pitch))!
    await this.loadZone(soundId, root)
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

  private async render(soundId: string, root: number): Promise<Zone> {
    const { sampleRate } = this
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
