import { decodeAudio, peaksOfBuffer, toMono } from '../audio/decode'
import { newId } from '../core/id'
import { OWN_PREFIX, PEAK_COLUMNS, type SampleInfo } from '../core/samples'
import { findSound } from '../library/catalog'
import { describeSample } from '../library/describe'
import { detectPitch } from '../library/pitch'
import { useProject } from '../state/projectStore'
import { showToast } from '../state/toastStore'
import type { StoredSample } from '../storage/sampleRepository'
import { announce } from '../ui/hint'
import { addSoundAsTrack, assignSound, openFile, projectFileIn } from './actions'
import { midiFileIn, readMidi } from './midiFiles'
import { addSamples, useSamples } from './samples'
import { placeSounds } from './songActions'

/** Files from the disk of the user on their way into the library. */

const AUDIO = /\.(wav|wave|mp3|ogg|oga|opus|flac|m4a|aac|aif|aiff|webm)$/i
export const AUDIO_TYPES = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff'
const isAudio = (file: File) => AUDIO.test(file.name) || /^audio\/(?!midi|mid|x-midi)/.test(file.type)

/** Ten minutes of stereo take 200 MB of memory once they are decoded. */
const SECONDS_MAX = 600
const BYTES_MAX = 150 * 2 ** 20
/** More than this at once is a sample pack and not meant to become tracks. */
const TRACKS_AT_ONCE = 8
const ANALYSIS_RATE = 44100
/** Pitch is only looked for in single notes, a song would give a random one. */
const NOTE_SECONDS = 12

export interface Found {
  file: File
  /** Folders on the way to the file, the outermost first. */
  folders: readonly string[]
}

const readFolder = (folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => {
  const reader = folder.createReader()
  const all: FileSystemEntry[] = []
  // It hands out a hundred at a time until there are none left.
  const next = (): Promise<FileSystemEntry[]> =>
    new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject)).then(
      (some) => {
        all.push(...some)
        return some.length ? next() : all
      },
    )
  return next()
}

async function walk(entry: FileSystemEntry, folders: readonly string[]): Promise<Found[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    )
    return [{ file, folders }]
  }
  const inside = await readFolder(entry as FileSystemDirectoryEntry)
  return (await Promise.all(inside.map((e) => walk(e, [...folders, entry.name])))).flat()
}

/** Everything that was dropped, folders included. Has to be called inside the drop event. */
export async function filesIn(data: DataTransfer): Promise<Found[]> {
  const entries = [...data.items].flatMap((item) => item.webkitGetAsEntry() ?? [])
  const files = [...data.files]
  if (!entries.some((entry) => entry.isDirectory)) return files.map((file) => ({ file, folders: [] }))
  return (await Promise.all(entries.map((entry) => walk(entry, [])))).flat()
}

const audioIn = (found: readonly Found[]) => found.filter(({ file }) => isAudio(file))
/** Files that are not samples but something else this app can open. */
export const holdsOther = (data: DataTransfer) =>
  midiFileIn(data.files) !== undefined || projectFileIn(data.files) !== undefined

async function idFor(data: ArrayBuffer): Promise<string> {
  // Not there on plain http in a local network. Then the file is simply new every time.
  if (!('subtle' in crypto)) return OWN_PREFIX + newId()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return OWN_PREFIX + [...hash.subarray(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

class ImportError extends Error {
  override name = 'ImportError'
}

async function readSample({ file, folders }: Found): Promise<StoredSample> {
  if (file.size > BYTES_MAX) throw new ImportError(`${file.name} is larger than 150 MB`)
  const data = await file.arrayBuffer()
  const id = await idFor(data)
  const known = useSamples.getState().samples.find((sample) => sample.id === id)
  if (known) return { info: known, data }
  let buffer: AudioBuffer
  try {
    buffer = await decodeAudio(data, ANALYSIS_RATE)
  } catch {
    throw new ImportError(`This browser cannot read ${file.name}`)
  }
  if (buffer.duration > SECONDS_MAX) throw new ImportError(`${file.name} is longer than ten minutes`)
  const seconds = buffer.duration
  const pitch = seconds <= NOTE_SECONDS ? detectPitch(toMono(buffer), buffer.sampleRate) : null
  const columns = Math.min(PEAK_COLUMNS, buffer.length)
  const info: SampleInfo = {
    ...describeSample(file.name, folders, { seconds, pitch }),
    id,
    pack: (folders[0] ?? '').slice(0, 80).trim(),
    seconds,
    peaks: peaksOfBuffer(buffer, columns).map((p) => Math.round(p * 1000) / 1000),
    addedAt: Date.now(),
  }
  return { info, data }
}

let importing: Promise<unknown> = Promise.resolve()

/** Reads files into the library. Returns what is there now, also what was there before. */
async function takeIn(found: readonly Found[]): Promise<SampleInfo[]> {
  const audio = audioIn(found)
  const total = audio.length
  const taken: SampleInfo[] = []
  const problems: string[] = []
  useSamples.setState({ progress: { done: 0, total } })
  try {
    // In small groups: quick enough, and never a whole pack in memory.
    for (let i = 0; i < total; i += 4) {
      const results = await Promise.allSettled(audio.slice(i, i + 4).map(readSample))
      const read = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
      for (const r of results) {
        if (r.status === 'fulfilled') continue
        console.error('Could not import a sample', r.reason)
        problems.push(r.reason instanceof ImportError ? r.reason.message : 'A file could not be read')
      }
      await addSamples(read)
      taken.push(...read.map(({ info }) => info))
      useSamples.setState({ progress: { done: Math.min(total, i + 4), total } })
    }
  } catch (error) {
    console.error('Could not store the samples', error)
    problems.unshift('There is no room for these samples in this browser')
  } finally {
    useSamples.setState({ progress: null })
  }
  if (problems.length) {
    const rest = problems.length - 1
    showToast(rest ? `${problems[0]}, and ${rest} more` : problems[0]!, { tone: 'error' })
  }
  // Without this the browser may throw everything away when the disk gets full.
  if (taken.length) void navigator.storage?.persist?.()
  return taken
}

export type Purpose =
  | { kind: 'library' }
  | { kind: 'tracks' }
  | { kind: 'track'; id: string }
  /** Clips in the arrangement from this row down. Null is below the last one. */
  | { kind: 'clips'; rowId: string | null; tick: number }

/** Brings files into the library and, if they were dropped there, onto tracks. */
export async function importSamples(
  files: readonly Found[] | Promise<readonly Found[]>,
  purpose: Purpose = { kind: 'library' },
): Promise<void> {
  // One import after the other, so two drops cannot store the same file twice.
  const run = importing.then(async () => {
    const found = await files
    if (!audioIn(found).length) {
      showToast(found.length ? 'There is no audio in these files' : 'This folder is empty', {
        tone: 'error',
      })
      return
    }
    const taken = await takeIn(found)
    const [first] = taken
    if (!first) return
    if (purpose.kind === 'track') {
      const sound = findSound(first.id)
      if (sound) assignSound(purpose.id, sound)
    } else if (purpose.kind === 'clips') {
      await placeSounds(
        taken.map((sample) => sample.id),
        purpose.rowId,
        purpose.tick,
      )
    } else if (
      purpose.kind === 'tracks' &&
      useProject.getState().project &&
      taken.length <= TRACKS_AT_ONCE
    ) {
      for (const { id } of taken) addSoundAsTrack(findSound(id)!)
    }
    announce(
      taken.length === 1
        ? `${first.name} is in your samples under ${first.category}`
        : `${taken.length} samples are in the library under Your samples`,
    )
  })
  importing = run.catch((error: unknown) => {
    console.error('Import failed', error)
    showToast('The files could not be read', { tone: 'error' })
  })
  await importing
}

/** Files that were dropped on the window, whatever they are. */
export function takeDrop(data: DataTransfer, purpose: Purpose): void {
  const midi = midiFileIn(data.files)
  const project = projectFileIn(data.files)
  if (project) void openFile(project)
  else if (midi) void readMidi(midi)
  else void importSamples(filesIn(data), purpose)
}

/** Lets the user choose files. */
export function pickSamples(purpose?: Purpose): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.accept = AUDIO_TYPES
  input.onchange = () => {
    void importSamples(
      [...(input.files ?? [])].map((file) => ({ file, folders: [] })),
      purpose,
    )
  }
  input.click()
}
