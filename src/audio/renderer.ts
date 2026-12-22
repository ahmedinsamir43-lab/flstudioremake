import { findSound, type Rendered } from '../library/catalog'
import type { RenderAnswer, RenderJob } from './render.worker'

interface Waiting {
  job: RenderJob
  resolve: (rendered: Rendered) => void
  reject: (error: Error) => void
}

/** A piano takes half a second to calculate. Two at a time leave room for everything else. */
const WORKERS = 2

let workers: Worker[] | null = null
let jobs = 0
const waiting = new Map<number, Waiting>()

function renderHere({ soundId, root, sampleRate }: RenderJob): Rendered {
  const source = findSound(soundId)?.source
  if (source?.kind !== 'code') throw new Error(`${soundId} is not rendered from code`)
  return source.render(sampleRate, root)
}

const settle = ({ job, resolve, reject }: Waiting) => {
  try {
    resolve(renderHere(job))
  } catch (error) {
    reject(error instanceof Error ? error : new Error(String(error)))
  }
}

/** A worker that cannot start, in a locked down browser for example, is no reason for silence. */
function giveUp(event: ErrorEvent): void {
  console.warn('Sounds are calculated on the main thread', event.message)
  for (const worker of workers ?? []) worker.terminate()
  workers = []
  const left = [...waiting.values()]
  waiting.clear()
  left.forEach(settle)
}

function start(): Worker[] {
  if (typeof Worker === 'undefined') return []
  return Array.from({ length: WORKERS }, () => {
    const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<RenderAnswer>) => {
      const answered = waiting.get(data.id)
      if (!answered) return
      waiting.delete(data.id)
      if ('rendered' in data) answered.resolve(data.rendered)
      else answered.reject(new Error(data.error))
    }
    worker.onerror = giveUp
    return worker
  })
}

/** Calculates one zone of a sound, away from the main thread where that works. */
export function renderZone(soundId: string, root: number, sampleRate: number): Promise<Rendered> {
  workers ??= start()
  const id = ++jobs
  const job: RenderJob = { id, soundId, root, sampleRate }
  const worker = workers[id % Math.max(1, workers.length)]
  return new Promise((resolve, reject) => {
    if (worker) {
      waiting.set(id, { job, resolve, reject })
      worker.postMessage(job)
    } else settle({ job, resolve, reject })
  })
}
