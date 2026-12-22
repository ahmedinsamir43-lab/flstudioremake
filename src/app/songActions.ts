import {
  addRow,
  addSection,
  CLIP_MIN,
  createAudioClip,
  createPatternClip,
  layOutPatterns,
  makeUnique,
  moveClips,
  putClips,
  removeClips,
  resizeClips,
  setLoop,
  splitClips,
} from '../core/arrangement'
import { hasKnob, targetLabel } from '../core/automation'
import { findPattern } from '../core/commands'
import { newId } from '../core/id'
import type { Clip, PatternClip, Project, TrackColor } from '../core/schema'
import { clipEnd, clipLength, findClip, songTicks } from '../core/song'
import { clamp, positionAt, ticksPerBar } from '../core/timing'
import { findSound, type Sound } from '../library/catalog'
import { edit, selectActivePattern, selectPattern, tryOut, useProject } from '../state/projectStore'
import { selectClips, setSong, useSong } from '../state/songStore'
import { showToast } from '../state/toastStore'
import { useView } from '../state/viewStore'
import { announce } from '../ui/hint'
import { addSoundAsTrack } from './actions'
import { openView } from './keyActions'
import { snapTicks } from './rollActions'
import { editSample } from './samples'
import { engine } from './services'

/** What the user can do in the arrangement. Keys, buttons and drops all end up here. */

interface SongContext {
  project: Project
  /** Distance of the grid lines in ticks, 1 without a grid. */
  snap: number
  /** The row the keyboard works on. */
  rowId: string
  selected: readonly Clip[]
}

export function songContext(): SongContext | null {
  const { project } = useProject.getState()
  if (!project) return null
  const { selection, rowId, snap } = useSong.getState()
  const { rows, clips } = project.arrangement
  return {
    project,
    snap: snapTicks(snap, project.timeSignature),
    rowId: (rows.find((r) => r.id === rowId) ?? rows[0])!.id,
    selected: clips.filter((c) => selection.has(c.id)),
  }
}

export const count = (n: number) => (n === 1 ? '1 clip' : `${n} clips`)
const barOf = (tick: number, project: Project) => positionAt(tick, project.timeSignature).bar
const idsOf = (clips: readonly Clip[]) => new Set(clips.map((c) => c.id))

/** In words, for the hint line and for screen readers. */
export function clipLabel(clip: Clip, project: Project): string {
  const row = project.arrangement.rows.find((r) => r.id === clip.rowId)?.name ?? ''
  const from = barOf(clip.start, project)
  const to = barOf(clipEnd(project, clip) - 1, project)
  return `${nameOf(clip, project)} on ${row}, ${from === to ? `bar ${from}` : `bars ${from} to ${to}`}`
}

export const nameOf = (clip: Clip, project: Project): string =>
  clip.type === 'pattern'
    ? (findPattern(project, clip.patternId)?.name ?? '')
    : clip.type === 'audio'
      ? (findSound(clip.soundId)?.name ?? 'Missing sample')
      : targetLabel(project, clip.target)

// Placing

/** Ticks from `start` to the next clip on the row. */
function roomOn(project: Project, rowId: string, start: number): number {
  const next = project.arrangement.clips.filter((c) => c.rowId === rowId && c.start >= start)
  return Math.min(Infinity, ...next.map((c) => c.start - start))
}

/** Puts a pattern on a row. It gets shorter rather than covering the next clip. */
export function placePattern(
  patternId: string,
  rowId: string,
  start: number,
  mergeKey = newId(),
): PatternClip | null {
  const { project } = useProject.getState()
  const pattern = project && findPattern(project, patternId)
  if (!pattern) return null
  // The line of the grid may lie within a clip that does not end on one. Then it goes behind that.
  const under = project.arrangement.clips.find(
    (c) => c.rowId === rowId && c.start < start && clipEnd(project, c) > start,
  )
  const clip = createPatternClip(project, pattern, rowId, under ? clipEnd(project, under) : start)
  clip.length = Math.min(clip.length, roomOn(project, rowId, clip.start) || clip.length)
  tryOut('place pattern', (p) => putClips(p, [clip]), mergeKey)
  setSong({ rowId })
  return clip
}

/** Writes the open pattern at the playhead and moves on, so a song can be typed in. */
export function placeAtPlayhead(): void {
  const context = songContext()
  const pattern = selectActivePattern(useProject.getState())
  if (!context || !pattern) return
  const at = Math.floor(engine.songPosition / context.snap) * context.snap
  const clip = placePattern(pattern.id, context.rowId, at)
  if (!clip) return
  if (engine.getState().status !== 'playing') engine.seek(at + clipLength(context.project, clip))
  announce(`Placed ${pattern.name} at bar ${barOf(at, context.project)}`)
}

/** One-shots and samples become clips. Instruments have no sound of their own without notes. */
const isRecording = ({ source }: Sound) =>
  source.kind === 'stored' || (source.kind === 'code' && source.zones.length === 1)

/** Lays recordings below each other, so that stems start together. */
export async function placeSounds(
  soundIds: readonly string[],
  rowId: string | null,
  start: number,
): Promise<void> {
  const { project } = useProject.getState()
  const sounds = soundIds.flatMap((id) => findSound(id) ?? [])
  if (!project || !sounds.length) return
  const lengths = await Promise.all(
    sounds.map((sound) =>
      isRecording(sound) ? engine.bufferOf(sound.id).then((b) => b.duration) : null,
    ),
  ).catch((error: unknown) => {
    console.error('Could not read a sound for the arrangement', error)
    showToast('The sound could not be read', { tone: 'error' })
    return []
  })
  if (useProject.getState().project?.id !== project.id) return
  const placed: string[] = []
  const key = `sounds-${newId()}`
  sounds.forEach((sound, i) => {
    const seconds = lengths[i]
    if (seconds === undefined) return
    if (seconds === null) {
      addSoundAsTrack(sound)
      announce(`${sound.name} is an instrument, so it became a track. Write notes for it in a pattern`)
      return
    }
    edit(
      'place audio',
      (p) => {
        const { rows } = p.arrangement
        const first =
          rowId === null
            ? rows.length
            : Math.max(
                0,
                rows.findIndex((r) => r.id === rowId),
              )
        const added = first + i < rows.length ? null : addRow(p, sound.name)
        const row = added?.row ?? rows[Math.min(first + i, rows.length - 1)]!
        const clip = createAudioClip(sound.id, seconds, row.id, start)
        placed.push(clip.id)
        return putClips(added?.project ?? p, [clip])
      },
      key,
    )
  })
  if (placed.length) selectClips(placed)
}

/** All patterns behind each other, as a start. */
export function layOut(): void {
  const context = songContext()
  if (context) edit('lay out patterns', (p) => layOutPatterns(p, p.arrangement.rows[0]!.id))
}

export function newRow(): string | null {
  let created: string | null = null
  edit('add row', (p) => {
    const result = addRow(p)
    created = result?.row.id ?? null
    return result?.project ?? p
  })
  if (created) setSong({ rowId: created })
  return created
}

export function newSection(kind: { name: string; color: TrackColor; bars: number }): void {
  edit('add section', (p) => addSection(p, kind).project)
}

// Selection

/** The rows on which something is selected. */
export function selectedRowIds(): string[] {
  const { project, selected } = songContext() ?? {}
  const used = new Set(selected?.map((c) => c.rowId))
  return project?.arrangement.rows.flatMap((r) => (used.has(r.id) ? [r.id] : [])) ?? []
}

export const selectAllClips = () =>
  selectClips(songContext()?.project.arrangement.clips.map((c) => c.id) ?? [])

export function deleteClips(): void {
  const { selected } = songContext() ?? { selected: [] }
  if (!selected.length) return
  edit('delete clips', (p) => removeClips(p, idsOf(selected)))
  selectClips([])
  announce(`Deleted ${count(selected.length)}`)
}

/** Repeats the selection right behind itself. */
export function duplicateClips(): void {
  const context = songContext()
  if (!context?.selected.length) return
  const { project, selected } = context
  const start = Math.min(...selected.map((c) => c.start))
  const end = Math.max(...selected.map((c) => clipEnd(project, c)))
  // Recordings are rarely exactly as long as their bars.
  const length = Math.max(1, Math.round((end - start) / context.snap)) * context.snap
  const copies = selected.map((c) => ({ ...c, id: newId(), start: c.start + length }))
  edit('duplicate clips', (p) => putClips(p, copies))
  selectClips(copies.map((c) => c.id))
}

let clipboard: { clips: readonly Clip[]; start: number } | null = null

export function copySelectedClips(): void {
  const { selected } = songContext() ?? { selected: [] }
  if (!selected.length) return
  clipboard = { clips: selected, start: Math.min(...selected.map((c) => c.start)) }
  announce(`Copied ${count(selected.length)}`)
}

export function cutSelectedClips(): void {
  copySelectedClips()
  deleteClips()
}

/** Pastes at the playhead, on the rows the clips came from. */
export function pasteClips(): void {
  const context = songContext()
  if (!context) return
  if (!clipboard) {
    announce('Copy some clips first')
    return
  }
  const at = Math.floor(engine.songPosition / context.snap) * context.snap
  const { rows } = context.project.arrangement
  const { clips, start } = clipboard
  const isKnown = (c: Clip) =>
    c.type === 'pattern'
      ? findPattern(context.project, c.patternId) !== undefined
      : c.type === 'audio' || hasKnob(context.project, c)
  const usable = clips.filter(isKnown)
  const copies = usable.map((c) => ({
    ...c,
    id: newId(),
    start: at + c.start - start,
    rowId: rows.some((r) => r.id === c.rowId) ? c.rowId : context.rowId,
  }))
  if (!copies.length) {
    announce('What the copied clips play is not in this project')
    return
  }
  edit('paste clips', (p) => putClips(p, copies))
  selectClips(copies.map((c) => c.id))
  announce(`Pasted ${count(copies.length)} at bar ${barOf(at, context.project)}`)
}

/** Cuts the selected clips at the playhead, or all that lie there. */
export function splitAtPlayhead(): void {
  const context = songContext()
  if (!context) return
  const { project, selected } = context
  const ids = idsOf(selected.length ? selected : project.arrangement.clips)
  const before = useProject.getState().project
  edit('split clips', (p) => splitClips(p, ids, Math.round(engine.songPosition)))
  if (useProject.getState().project === before) announce('No clip lies under the playhead')
}

export function giveOwnPattern(): void {
  const { selected } = songContext() ?? { selected: [] }
  let created: string | undefined
  edit('own pattern', (p) => {
    const result = makeUnique(p, idsOf(selected))
    created = result.patternIds[0]
    return result.project
  })
  if (!created) return
  selectPattern(created)
  announce('These clips have a pattern of their own now')
}

export function loopSelection(): void {
  const context = songContext()
  if (!context) return
  const { project, selected } = context
  const bar = ticksPerBar(project.timeSignature)
  if (!selected.length) {
    edit('loop', (p) => setLoop(p, null))
    announce('The whole song repeats')
    return
  }
  const start = Math.floor(Math.min(...selected.map((c) => c.start)) / bar) * bar
  const end = Math.ceil(Math.max(...selected.map((c) => clipEnd(project, c))) / bar) * bar
  edit('loop', (p) => setLoop(p, { start, end }))
  engine.setLoop(true)
}

// Keyboard

/**
 * Several presses of one key are one move from where the clips were before the
 * first. Otherwise they would eat what they only pass over.
 */
interface Run {
  key: string
  selection: ReadonlySet<string>
  /** How things were at the start. */
  origin: readonly Clip[]
  ticks: number
  rows: number
}
const runs: { move: Run | null; stretch: Run | null } = { move: null, stretch: null }

function runOf(kind: keyof typeof runs, selected: readonly Clip[]): Run {
  const { selection } = useSong.getState()
  const known = runs[kind]
  if (known?.selection === selection && known.key === useProject.getState().mergeKey) return known
  const run = { key: `${kind}-${newId()}`, selection, origin: selected, ticks: 0, rows: 0 }
  runs[kind] = run
  return run
}

/** Without a grid a 64th at a time. */
const stepOf = ({ snap }: Pick<SongContext, 'snap'>) => (snap === 1 ? CLIP_MIN : snap)
export const nudgeStep = () => stepOf(songContext() ?? { snap: 1 })

/** Moves the selected clips, or without a selection the playhead and the row it works on. */
export function nudgeClips(steps: number, rows: number): void {
  const context = songContext()
  if (!context) return
  const { project, selected, rowId } = context
  const by = stepOf(context)
  if (selected.length) {
    const run = runOf('move', selected)
    const order = project.arrangement.rows.map((r) => r.id)
    const places = run.origin.map((c) => order.indexOf(c.rowId))
    run.ticks = Math.max(run.ticks + steps * by, -Math.min(...run.origin.map((c) => c.start)))
    run.rows = clamp(run.rows + rows, -Math.min(...places), order.length - 1 - Math.max(...places))
    tryOut('move clips', (p) => moveClips(p, run.selection, run.ticks, run.rows), run.key)
    return
  }
  if (rows) {
    const order = project.arrangement.rows
    const next = order[order.findIndex((r) => r.id === rowId) + rows]
    if (next) setSong({ rowId: next.id })
  }
  if (steps) {
    const at = engine.songPosition / by
    engine.seek((steps > 0 ? Math.floor(at) + steps : Math.ceil(at) + steps) * by)
  }
}

export function stretchClips(steps: number): void {
  const context = songContext()
  if (!context?.selected.length) return
  const run = runOf('stretch', context.selected)
  const longest = Math.max(...run.origin.map((c) => clipLength(context.project, c)))
  run.ticks = Math.max(run.ticks + steps * stepOf(context), -longest)
  tryOut('clip length', (p) => resizeClips(p, run.selection, 'end', run.ticks), run.key)
}

/** Walks through the clips in the order in which they start. */
export function selectNextClip(by: 1 | -1): void {
  const context = songContext()
  if (!context) return
  const { project, selected } = context
  const order = project.arrangement.rows.map((r) => r.id)
  const clips = [...project.arrangement.clips].sort(
    (a, b) => a.start - b.start || order.indexOf(a.rowId) - order.indexOf(b.rowId),
  )
  if (!clips.length) return
  const at = selected.length
    ? clips.indexOf(selected.at(by === 1 ? -1 : 0)!)
    : by === 1
      ? -1
      : clips.length
  const next = clips[Math.min(clips.length - 1, Math.max(0, at + by))]!
  selectClips([next.id])
  setSong({ rowId: next.rowId })
  announce(clipLabel(next, project))
}

export function goToEdge(edge: 'start' | 'end'): void {
  const { project } = useProject.getState()
  if (project) engine.seek(edge === 'start' ? 0 : songTicks(project))
}

/** Opens what a clip plays, in the editor that was used last. */
export function openClip(id: string): void {
  const { project } = useProject.getState()
  const clip = project && findClip(project, id)
  if (!clip) return
  if (clip.type === 'pattern') {
    selectPattern(clip.patternId)
    openView(useView.getState().editor)
  } else if (clip.type === 'audio' && findSound(clip.soundId)?.group === 'own') editSample(clip.soundId)
}
