import { memo } from 'react'
import { describeNote } from '../../app/rollActions'
import type { Note, Project } from '../../core/schema'

interface Props {
  id: string
  notes: readonly Note[]
  project: Project
  end: number
  selection: ReadonlySet<string>
}

/** A canvas says nothing to a screen reader, so the notes are here in words as well. */
export const NoteList = memo(function NoteList({ id, notes, project, end, selection }: Props) {
  const inOrder = notes
    .filter((n) => n.start < end)
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  return (
    <ul id={id} aria-label="Notes" className="sr-only">
      {inOrder.map((note) => (
        <li key={note.id} data-selected={selection.has(note.id) ? '' : undefined}>
          {describeNote(note, project)}
        </li>
      ))}
    </ul>
  )
})
