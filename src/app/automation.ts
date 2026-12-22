import { addRow, putClips } from '../core/arrangement'
import {
  automationAt,
  createAutomationClip,
  sameTarget,
  switchOn,
  targetLabel,
} from '../core/automation'
import { newId } from '../core/id'
import type { AutomationTarget, Project } from '../core/schema'
import { clipEnd, songTicks } from '../core/song'
import { ticksPerBar } from '../core/timing'
import { edit, useProject } from '../state/projectStore'
import { selectClips, setSong } from '../state/songStore'
import { announce } from '../ui/hint'
import { openView } from './keyActions'
import { engine } from './services'

/** Knobs that the song moves: how they get a clip, and how the screen follows them. */

/** A row with room for a curve: one that has curves already, or an empty one below the music. */
function rowFor(project: Project, start: number, end: number): string | null {
  const { rows, clips } = project.arrangement
  const on = (rowId: string) => clips.filter((c) => c.rowId === rowId)
  // The first row is for music, also while there is none.
  const lastUsed = Math.max(0, rows.findLastIndex((row) => on(row.id).length))
  const isFree = (rowId: string) =>
    on(rowId).every((c) => c.type === 'automation' && (c.start >= end || clipEnd(project, c) <= start))
  const shared = rows.find((row) => on(row.id).length && isFree(row.id))
  return (shared ?? rows.find((row, i) => i > lastUsed && isFree(row.id)))?.id ?? null
}

/** Gives a knob a curve over the loop or the whole song, and shows it. */
export function automate(target: AutomationTarget): void {
  const { project } = useProject.getState()
  if (!project) return
  const { clips, loop } = project.arrangement
  const known = clips.find((c) => c.type === 'automation' && sameTarget(c.target, target))
  if (known) {
    show(known.id, known.rowId)
    announce(`${targetLabel(project, target)} has a curve already`)
    return
  }
  const { start, end } = loop ?? {
    start: 0,
    end: songTicks(project) || 8 * ticksPerBar(project.timeSignature),
  }
  const id = newId()
  let rowId = rowFor(project, start, end)
  edit('automation', (p) => {
    let next = p
    if (!rowId) {
      const added = addRow(p)
      if (!added) return p
      next = added.project
      rowId = added.row.id
    }
    return putClips(switchOn(next, target), [{ ...createAutomationClip(p, target, rowId, start, end - start), id }])
  })
  if (!rowId) {
    announce('There is no room for another row')
    return
  }
  show(id, rowId)
  announce('Drag the line up or down. Every place you drag gets a point')
}

function show(clipId: string, rowId: string): void {
  openView('song')
  selectClips([clipId])
  setSong({ rowId })
}

/** Calls back with every picture: where the song has a knob right now, or null if it does not. */
export type Follow = (draw: (value: number | null) => void) => () => void

const follow =
  (target: AutomationTarget): Follow =>
  (draw) =>
    engine.onFrame(({ playing, song }) => {
      const { project } = useProject.getState()
      draw(playing && song !== null && project ? automationAt(project, target, song) : null)
    })

/** What a knob needs to be moved by the song: a way to follow it, and an entry in its menu. */
export const automatable = (target: AutomationTarget, isMoved: boolean) => ({
  follow: isMoved ? follow(target) : undefined,
  menu: [
    {
      label: isMoved ? 'Show its curve in the song' : 'Automate in the song',
      onSelect: () => automate(target),
    },
  ],
})
