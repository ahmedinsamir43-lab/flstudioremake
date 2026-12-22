import { sampleSchema, type SampleInfo } from '../core/samples'
import { once, type Database } from './database'

/** The recordings of the user. A cloud backend can implement the same methods. */
export interface SampleRepository {
  list(): Promise<SampleInfo[]>
  /** The file as it was imported, still compressed if it was. */
  read(id: string): Promise<ArrayBuffer>
  add(entries: readonly StoredSample[]): Promise<void>
  update(info: SampleInfo): Promise<void>
  remove(ids: readonly string[]): Promise<void>
}

export interface StoredSample {
  info: SampleInfo
  data: ArrayBuffer
}

export class SampleMissingError extends Error {
  override name = 'SampleMissingError'
}

export class LocalSampleRepository implements SampleRepository {
  private readonly connect

  constructor(open: () => Promise<Database>) {
    this.connect = once(open)
  }

  async list(): Promise<SampleInfo[]> {
    const records = await (await this.connect()).getAll('samples')
    return records.flatMap((record) => {
      const result = sampleSchema.safeParse(record)
      // One broken entry must not hide the others.
      if (!result.success) console.error('Skipped a sample that could not be read', result.error)
      return result.success ? [result.data] : []
    })
  }

  async read(id: string): Promise<ArrayBuffer> {
    const record = await (await this.connect()).get('sampleData', id)
    if (!record) throw new SampleMissingError(`No audio for ${id}`)
    return record.data
  }

  /** All or nothing, so there is never a sample without its audio. */
  async add(entries: readonly StoredSample[]): Promise<void> {
    const tx = (await this.connect()).transaction(['samples', 'sampleData'], 'readwrite')
    await Promise.all([
      ...entries.flatMap(({ info, data }) => [
        tx.objectStore('samples').put(info),
        tx.objectStore('sampleData').put({ id: info.id, data }),
      ]),
      tx.done,
    ])
  }

  async update(info: SampleInfo): Promise<void> {
    await (await this.connect()).put('samples', info)
  }

  async remove(ids: readonly string[]): Promise<void> {
    const tx = (await this.connect()).transaction(['samples', 'sampleData'], 'readwrite')
    await Promise.all([
      ...ids.flatMap((id) => [
        tx.objectStore('samples').delete(id),
        tx.objectStore('sampleData').delete(id),
      ]),
      tx.done,
    ])
  }
}
