import { memo } from 'react'
import type { Note, Pattern, TimeSignature, Track } from '../../core/schema'
import { patternTicks } from '../../core/timing'
import { forceShare, trackStyle } from '../../ui/force'

interface Props {
  tracks: readonly Track[]
  timeSignature: TimeSignature
  pattern: Pattern
  className?: string
}

const ROW = 10

/**
 * The fingerprint of a beat: its real notes in the colours of their tracks, one
 * row per track that plays. Used wherever a project or pattern has to be
 * recognised at a glance. Takes only what it needs of the project, so an edit
 * redraws one print and not all of them.
 */
export const PatternPrint = memo(function PatternPrint(props: Props) {
  const { tracks, timeSignature, pattern, className } = props
  const length = patternTicks(pattern, timeSignature)
  const lanes = tracks
    .map((track) => ({
      track,
      notes: (pattern.lanes[track.id] ?? []).filter((note) => note.start < length),
    }))
    .filter(({ notes }) => notes.length > 0)
  const rows = Math.max(lanes.length, 4)
  return (
    <svg
      viewBox={`0 0 ${length} ${rows * ROW}`}
      preserveAspectRatio="none"
      className={className}
      aria-hidden
    >
      {lanes.map(({ track, notes }, row) => (
        <g key={track.id} style={trackStyle(track.color)} transform={`translate(0 ${row * ROW})`}>
          <NoteMarks notes={notes} height={ROW} />
        </g>
      ))}
    </svg>
  )
})

/** The notes of one track within `height`, high notes on top. One pitch fills the row. */
export function NoteMarks({ notes, height }: { notes: readonly Note[]; height: number }) {
  const pitches = notes.map((n) => n.pitch)
  const top = Math.max(...pitches)
  const range = top - Math.min(...pitches)
  const inner = height * 0.76
  const size = range === 0 ? inner : Math.max(inner / (range + 1), inner / 7)
  return notes.flatMap((note) => {
    const width = note.duration / note.repeat
    const y = height * 0.12 + (range === 0 ? 0 : ((top - note.pitch) / range) * (inner - size))
    return Array.from({ length: note.repeat }, (_, part) => (
      <rect
        key={`${note.id}-${part}`}
        x={note.start + part * width}
        y={y}
        width={Math.max(8, width - 14)}
        height={size}
        fill="var(--track)"
        opacity={forceShare(note.velocity)}
      />
    ))
  })
}
