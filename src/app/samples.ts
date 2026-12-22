import { create } from 'zustand'
import { toMono } from '../audio/decode'
import { soundIdsOf } from '../core/commands'
import type { SampleDetails, SampleInfo } from '../core/samples'
import type { Project } from '../core/schema'
import { setOwnSounds } from '../library/catalog'
import { soundOf } from '../library/ownSounds'
import { detectPitch } from '../library/pitch'
import { useProject } from '../state/projectStore'
import { showToast } from '../state/toastStore'
import type { StoredSample } from '../storage/sampleRepository'
import { engine, kitRepository, repository, sampleRepository } from './services'

/** Recordings that the user brought along. How they get here is in importSamples.ts. */

interface SampleState {
  samples: readonly SampleInfo[]
  /** While files are being read: how many are done, and of how many. */
  progress: { done: number; total: number } | null
  /** The sample whose details are open. */
  editing: string | null
}

export const useSamples = create<SampleState>(() => ({ samples: [], progress: null, editing: null }))
export const editSample = (id: string | null) => useSamples.setState({ editing: id })

function publish(samples: readonly SampleInfo[]): void {
  useSamples.setState({ samples })
  const inOrder = (a: SampleInfo, b: SampleInfo) =>
    a.category.localeCompare(b.category) || a.name.localeCompare(b.name, undefined, { numeric: true })
  setOwnSounds([...samples].sort(inOrder).map(soundOf))
}

/** Has to be through before a project opens, or its sounds would be missing. */
export const samplesReady: Promise<void> = sampleRepository
  .list()
  .then(publish)
  .catch((error: unknown) => console.error('Could not read the samples', error))

// Details

export async function updateSample(id: string, details: Partial<SampleDetails>): Promise<void> {
  const { samples } = useSamples.getState()
  const current = samples.find((sample) => sample.id === id)
  if (!current) return
  const next = { ...current, ...details }
  publish(samples.map((sample) => (sample.id === id ? next : sample)))
  if (next.pitched !== current.pitched || next.root !== current.root) engine.refreshSound(id)
  try {
    await sampleRepository.update(next)
  } catch (error) {
    console.error('Could not store the details of a sample', error)
    showToast('The details could not be saved', { tone: 'error' })
  }
}

/** Listens for the note a sample plays and takes it as its root. */
export async function detectRoot(id: string): Promise<boolean> {
  try {
    const buffer = await engine.bufferOf(id)
    const pitch = detectPitch(toMono(buffer), buffer.sampleRate)
    if (pitch === null) return false
    await updateSample(id, { pitched: true, root: Math.round(pitch * 100) / 100 })
    return true
  } catch (error) {
    console.error('Could not listen to the sample', error)
    return false
  }
}

const uses = (project: Project, id: string) => soundIdsOf(project).has(id)

/** Names of all projects and kits that would lose a sound. */
async function usersOf(id: string): Promise<string[]> {
  const { project } = useProject.getState()
  const [projects, kits] = await Promise.all([repository.list(), kitRepository.list()])
  // What is open may be ahead of what is stored.
  const stored = projects.map((entry) => entry.project).filter((p) => p.id !== project?.id)
  return [
    ...[...(project ? [project] : []), ...stored].filter((p) => uses(p, id)).map((p) => p.name),
    ...kits.filter((entry) => uses(entry.project, id)).map((entry) => `the kit ${entry.project.name}`),
  ]
}

export async function deleteSample(id: string): Promise<boolean> {
  const { samples } = useSamples.getState()
  const info = samples.find((sample) => sample.id === id)
  if (!info) return false
  const users = await usersOf(id)
  if (users.length) {
    const rest = users.length > 1 ? ` and ${users.length - 1} more` : ''
    showToast(`${info.name} is used in ${users[0]}${rest}. Choose another sound there first`, {
      tone: 'error',
    })
    return false
  }
  const data = await sampleRepository.read(id)
  await sampleRepository.remove([id])
  publish(useSamples.getState().samples.filter((sample) => sample.id !== id))
  showToast(`Deleted ${info.name}`, {
    action: {
      label: 'Undo',
      run: () =>
        void sampleRepository
          .add([{ info, data }])
          .then(() => publish([...useSamples.getState().samples, info])),
    },
  })
  return true
}

// Project files

/** The samples a project needs, with their audio, for its file. */
export async function samplesFor(project: Project): Promise<StoredSample[]> {
  const needed = soundIdsOf(project)
  const infos = useSamples.getState().samples.filter((sample) => needed.has(sample.id))
  return Promise.all(infos.map(async (info) => ({ info, data: await sampleRepository.read(info.id) })))
}

/** Stores samples, except those that are here already. */
export async function addSamples(entries: readonly StoredSample[]): Promise<void> {
  await samplesReady
  const known = new Set(useSamples.getState().samples.map((sample) => sample.id))
  const fresh = entries.filter(({ info }) => !known.has(info.id) && known.add(info.id))
  if (!fresh.length) return
  await sampleRepository.add(fresh)
  publish([...useSamples.getState().samples, ...fresh.map(({ info }) => info)])
}
