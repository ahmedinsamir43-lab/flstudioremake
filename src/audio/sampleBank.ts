import type { Project } from '../core/schema'
import { findSound } from '../library/catalog'

/** The sounds a project needs as samples. Synthesizers need none. */
export const samplesOf = (project: Project): string[] =>
  project.tracks.flatMap(({ instrument }) =>
    instrument.type === 'sampler' ? [instrument.soundId] : [],
  )

export type SampleErrorHandler = (soundId: string, error: unknown) => void

/**
 * Turns sound ids into AudioBuffers and keeps them. Buffers are independent of
 * an AudioContext, so live playback, waveforms and offline rendering share them.
 */
export class SampleBank {
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>()

  constructor(
    readonly sampleRate: number,
    private readonly onError: SampleErrorHandler = () => {},
  ) {}

  /** The buffer if it is ready. Safe to call on the scheduling path. */
  peek(soundId: string): AudioBuffer | undefined {
    return this.buffers.get(soundId)
  }

  /** Loads a sound once. A failed sound resolves to null and may be retried. */
  load(soundId: string): Promise<AudioBuffer | null> {
    const ready = this.buffers.get(soundId)
    if (ready) return Promise.resolve(ready)
    const running = this.pending.get(soundId)
    if (running) return running

    const task = this.decode(soundId)
      .then((buffer) => {
        this.buffers.set(soundId, buffer)
        return buffer
      })
      .catch((error: unknown) => {
        this.onError(soundId, error)
        return null
      })
      .finally(() => this.pending.delete(soundId))
    this.pending.set(soundId, task)
    return task
  }

  async loadAll(soundIds: Iterable<string>): Promise<void> {
    await Promise.all([...new Set(soundIds)].map((id) => this.load(id)))
  }

  private async decode(soundId: string): Promise<AudioBuffer> {
    const sound = findSound(soundId)
    if (!sound) throw new Error(`Unknown sound: ${soundId}`)
    if (sound.source.kind !== 'code') throw new Error(`${soundId} is not a sample`)
    // Give the audio thread and the UI room between two rendered sounds.
    await Promise.resolve()
    const data = sound.source.render(this.sampleRate)
    const buffer = new AudioBuffer({ length: data.length, sampleRate: this.sampleRate })
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
    return buffer
  }
}
