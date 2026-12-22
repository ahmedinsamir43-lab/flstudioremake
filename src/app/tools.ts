import { create } from 'zustand'
import { duplicatePattern, findPattern } from '../core/commands'
import { applyProposal } from '../core/proposal'
import type { Project } from '../core/schema'
import { runTool, ToolError, type ToolId, type ToolOptions } from '../core/tools'
import { findSound } from '../library/catalog'
import { roleOf } from '../library/roles'
import { edit, selectPattern, selectTrack, tryOut, useProject } from '../state/projectStore'
import { announce } from '../ui/hint'

/**
 * A tool shows what it would do right in the pattern, where it can be seen and
 * heard at once. Until the user keeps it, it can be taken back without a trace.
 */

export const TOOL_NAMES: Record<ToolId, string> = {
  fill: 'Fill',
  variation: 'Variation',
  humanize: 'Humanize',
  bassline: 'Bassline',
}

interface Run {
  id: ToolId
  /** Keeps its changes together in the history, and apart from those of the last run. */
  key: string
  patternId: string
  trackId: string | null
  seed: number
  /** The song without it. */
  base: Project
  /** The song with it, or null if the tool could not do anything. */
  result: Project | null
  /** What it did, or why it could not. */
  message: string
  /** The song without it is on the screen, to compare. */
  isBefore: boolean
}

interface ToolState {
  run: Run | null
  /** Stay as they were the next time. */
  options: ToolOptions
}

export const useTools = create<ToolState>()(() => ({
  run: null,
  options: {
    fill: { beats: 2 },
    variation: { amount: 1, scope: 'track' },
    humanize: { amount: 1, scope: 'all' },
    bassline: { rhythm: 'kick' },
  },
}))

let runs = 0
/** True while the change comes from here. */
let isOwn = false

/** Puts the song with or without the proposal on the screen. Without it, the history is as before. */
function show(run: Run, isBefore: boolean): void {
  isOwn = true
  const wanted = isBefore || !run.result ? run.base : run.result
  if (useProject.getState().project !== wanted)
    tryOut(TOOL_NAMES[run.id].toLowerCase(), () => wanted, run.key)
  isOwn = false
  useTools.setState({ run: { ...run, isBefore } })
}

function start(
  id: ToolId,
  from: Pick<Run, 'key' | 'base' | 'patternId' | 'trackId'>,
  seed: number,
): void {
  const { key, base, patternId, trackId } = from
  const pattern = findPattern(base, patternId)
  if (!pattern) return
  const run = { id, key, base, patternId, trackId, seed, isBefore: false }
  try {
    const context = { project: base, pattern, trackId, roleOf, findSound, seed }
    const proposal = runTool(id, context, useTools.getState().options[id])
    const result = applyProposal(base, proposal, findSound)
    show({ ...run, result, message: proposal.summary }, false)
    // The bass is rarely the track that is open, and the piano roll shows only one.
    if (id === 'bassline') {
      const lanes = findPattern(result, patternId)?.lanes ?? {}
      const written = result.tracks.find((t) => lanes[t.id] !== pattern.lanes[t.id])
      if (written) selectTrack(written.id)
    }
  } catch (error) {
    if (!(error instanceof ToolError)) throw error
    show({ ...run, result: null, message: error.message }, false)
  }
}

export function openTool(id: ToolId): void {
  discardTool()
  const { project: base, patternId, trackId } = useProject.getState()
  if (base && patternId)
    start(id, { key: `tool ${++runs}`, base, patternId, trackId }, Math.floor(Math.random() * 1e6))
}

export function setToolOptions<Id extends ToolId>(id: Id, patch: Partial<ToolOptions[Id]>): void {
  const { options, run } = useTools.getState()
  useTools.setState({ options: { ...options, [id]: { ...options[id], ...patch } } })
  if (run) start(id, run, run.seed)
}

/** The same tool, but the dice fall differently. */
export function throwAgain(): void {
  const { run } = useTools.getState()
  if (run) start(run.id, run, run.seed + 1)
}

export function compareTool(isBefore: boolean): void {
  const { run } = useTools.getState()
  if (run) show(run, isBefore)
}

const close = () => useTools.setState({ run: null })

export function discardTool(): void {
  const { run } = useTools.getState()
  if (!run) return
  show(run, true)
  if (run.trackId) selectTrack(run.trackId)
  close()
}

/** It is in the pattern already. This only makes sure that it is, and ends the comparison. */
export function keepTool(): void {
  const { run } = useTools.getState()
  if (!run?.result) return
  show(run, false)
  close()
  announce(`${TOOL_NAMES[run.id]} kept. Ctrl Z takes it back`)
}

/** Leaves the pattern as it was, and puts the proposal into a copy right behind it. */
export function keepToolAsPattern(): void {
  const { run } = useTools.getState()
  if (!run?.result) return
  const { base, result, patternId, id } = run
  const original = findPattern(base, patternId)!
  discardTool()
  const copied = duplicatePattern(result, patternId)
  if (!copied) return
  const patterns = copied.project.patterns.map((p) => (p.id === patternId ? original : p))
  edit(TOOL_NAMES[id].toLowerCase(), () => ({ ...copied.project, patterns }))
  selectPattern(copied.pattern.id)
  announce(`${copied.pattern.name} is a new pattern`)
}

// Whoever goes on working with a proposal has accepted it. The bar then only is in the way.
useProject.subscribe((now, before) => {
  const { run } = useTools.getState()
  if (!run || isOwn) return
  if (now.project !== before.project || now.patternId !== before.patternId) close()
})
