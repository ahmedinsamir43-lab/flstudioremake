import { create } from 'zustand'
import { bounce, type Take } from '../audio/bounce'
import { encodeTake, zipFiles, type Encoding } from '../audio/encode'
import { SampleBank, samplesOf } from '../audio/sampleBank'
import { findPattern } from '../core/commands'
import { rateOf, type ExportSettings } from '../core/exportSettings'
import type { Project } from '../core/schema'
import { isSongEmpty, songTicks } from '../core/song'
import { stemProject, type Range, type Stem } from '../core/stems'
import { patternTicks, ticksToSeconds } from '../core/timing'
import { findSound } from '../library/catalog'
import { useProject } from '../state/projectStore'
import { download, fileName } from '../storage/download'
import { midiOf } from './midiFiles'
import { engine, sampleRepository } from './services'

/** From the project to a file on the disk of the user. */

export type Part = 'song' | 'loop' | 'pattern'

/** Null if there is nothing of that kind in the project. */
export function rangeOf(project: Project, part: Part, patternId: string | null): Range | null {
  if (part === 'pattern') {
    const pattern = findPattern(project, patternId)
    return pattern ? { pattern } : null
  }
  if (isSongEmpty(project)) return null
  if (part === 'song') return { from: 0, to: songTicks(project) }
  const { loop } = project.arrangement
  return loop && { from: loop.start, to: loop.end }
}

export const secondsOf = (project: Project, range: Range): number =>
  ticksToSeconds(
    'pattern' in range ? patternTicks(range.pattern, project.timeSignature) : range.to - range.from,
    project.bpm,
  )

/** What is in a file, to look at. */
export interface Sound {
  name: string
  /** Null for a mix. */
  channelId: string | null
  seconds: number
  peak: number
  peaks: readonly number[]
}

export interface ExportResult {
  name: string
  file: Blob
  /** One for each file in a ZIP, and none for MIDI. */
  sounds: readonly Sound[]
  /** Sounds that could not be found. The file goes without them. */
  missing: readonly string[]
}

interface ExportState {
  /** `share` counts from 0 to 1. */
  running: { step: string; share: number } | null
  result: ExportResult | null
  problem: string | null
}

const IDLE: ExportState = { running: null, result: null, problem: null }
export const useExport = create<ExportState>()(() => IDLE)

let work: AbortController | null = null

export function cancelExport(): void {
  work?.abort()
  work = null
  useExport.setState(IDLE)
}

export const saveResult = ({ name, file }: ExportResult) => download(name, file)

/** Something the user can do something about. */
class ExportError extends Error {}

const NOTHING_HEARD = 'Nothing can be heard there, so there is no file'
/** The quietest a file with 16 bits can hold. */
const FAINTEST = 2 ** -16
const COLUMNS = 240

function peaksOf({ channels }: Take): number[] {
  const size = channels[0].length / COLUMNS
  return Array.from({ length: COLUMNS }, (_, column) => {
    let peak = 0
    for (const data of channels) {
      const end = Math.min(data.length, Math.ceil((column + 1) * size))
      for (let i = Math.floor(column * size); i < end; i++) peak = Math.max(peak, Math.abs(data[i]!))
    }
    return peak
  })
}

const nameOf = (project: Project, part: Part, range: Range) =>
  [project.name, 'pattern' in range ? range.pattern.name : part === 'loop' ? 'loop' : ''].join(' ').trim()

/** Writes one file, or with stems a ZIP with one file for each. The project may change meanwhile. */
export async function startExport(
  part: Part,
  settings: ExportSettings,
  stems: readonly Stem[] | null,
): Promise<void> {
  const { project, patternId } = useProject.getState()
  const range = project && rangeOf(project, part, patternId)
  if (!range) return
  cancelExport()
  const controller = (work = new AbortController())
  const { signal } = controller
  const say = (step: string, share: number) => {
    if (work === controller) useExport.setState({ running: { step, share }, result: null, problem: null })
  }
  // Both at once would only make the music stutter.
  engine.pause()
  say('Loading the sounds', 0)
  try {
    const result = await write(project, range, nameOf(project, part, range), settings, stems, say, signal)
    if (work !== controller) return
    useExport.setState({ running: null, result, problem: null })
    saveResult(result)
  } catch (error) {
    if (work !== controller) return
    if (!(error instanceof ExportError)) console.error('The export failed', error)
    const problem =
      error instanceof ExportError
        ? error.message
        : error instanceof RangeError
          ? 'The file would be too large. Try a shorter range or fewer files at once'
          : 'The export did not work. Try it once more, or with a shorter range'
    useExport.setState({ running: null, result: null, problem })
  } finally {
    if (work === controller) work = null
  }
}

async function write(
  project: Project,
  range: Range,
  title: string,
  settings: ExportSettings,
  stems: readonly Stem[] | null,
  say: (step: string, share: number) => void,
  signal: AbortSignal,
): Promise<ExportResult> {
  if (settings.format === 'midi') {
    const file = midiOf(project, range)
    if (!file) throw new ExportError('There are no notes there, so there is no file')
    return { name: fileName(title, '.mid'), file, sounds: [], missing: [] }
  }
  const extension = `.${settings.format}`
  const encoding: Encoding =
    settings.format === 'wav'
      ? { type: 'wav', depth: settings.depth }
      : { type: 'mp3', kbps: settings.kbps }
  const sampleRate = rateOf(settings)
  const missing = new Set<string>()
  // One for all stems, or every sound would be computed again for each of them.
  const bank = new SampleBank(
    sampleRate,
    (id) => sampleRepository.read(id),
    (id) => missing.add(findSound(id)?.name ?? 'a sample'),
  )
  await bank.loadAll(samplesOf(project))
  signal.throwIfAborted()

  /** Rendering takes most of the time, the rest is for writing. */
  const make = async (of: Project, name: string, step: string, from: number, share: number) => {
    const onProgress = (done: number) => say(step, from + done * 0.85 * share)
    onProgress(0)
    const take = await bounce(of, range, settings.ending, { sampleRate, bank, signal, onProgress })
    if (take.peak < FAINTEST) return null
    const blob = await encodeTake(take, encoding, { title: name, bpm: project.bpm }, {
      signal,
      onProgress: (done) => say(step, from + (0.85 + done * 0.15) * share),
    })
    return { take, blob }
  }
  const soundOf = (take: Take, name: string, channelId: string | null): Sound => ({
    name,
    channelId,
    seconds: take.channels[0].length / sampleRate,
    peak: take.peak,
    peaks: peaksOf(take),
  })

  if (!stems) {
    const made = await make(project, title, settings.format === 'mp3' ? 'Mixing for MP3' : 'Mixing', 0, 1)
    if (!made) throw new ExportError(NOTHING_HEARD)
    return {
      name: fileName(title, extension),
      file: made.blob,
      sounds: [soundOf(made.take, title, null)],
      missing: [...missing],
    }
  }

  const files: { name: string; blob: Blob }[] = []
  const sounds: Sound[] = []
  for (const [i, stem] of stems.entries()) {
    const step = `${stem.name}, ${i + 1} of ${stems.length}`
    const made = await make(stemProject(project, stem.channelId), stem.name, step, i / stems.length, 1 / stems.length)
    if (!made) continue
    // Numbered, so that they keep the order of the mixer.
    const number = String(files.length + 1).padStart(2, '0')
    files.push({ name: fileName(`${number} ${stem.name}`, extension), blob: made.blob })
    sounds.push(soundOf(made.take, stem.name, stem.channelId))
  }
  if (!files.length) throw new ExportError(NOTHING_HEARD)
  say('Packing', 1)
  const file = await zipFiles(files, { signal })
  return { name: fileName(`${title} stems`, '.zip'), file, sounds, missing: [...missing] }
}
