import { memo } from 'react'
import type { Pattern, TimeSignature, Track } from '../../core/schema'
import { patternTicks } from '../../core/timing'
import { heatLevel } from '../../ui/heat'

interface Props {
  tracks: readonly Track[]
  timeSignature: TimeSignature
  pattern: Pattern
  className?: string
}

/**
 * The fingerprint of a beat: its real notes, one row per track that plays. Used
 * wherever a project or pattern has to be recognised at a glance. Takes only what
 * it needs of the project, so an edit redraws one print and not all of them.
 */
export const PatternPrint = memo(function PatternPrint(props: Props) {
  const { tracks, timeSignature, pattern, className } = props
  const length = patternTicks(pattern, timeSignature)
  const lanes = tracks
    .map((track) => (pattern.lanes[track.id] ?? []).filter((note) => note.start < length))
    .filter((notes) => notes.length > 0)
  const rows = Math.max(lanes.length, 4)
  return (
    <svg
      viewBox={`0 0 ${length} ${rows * 10}`}
      preserveAspectRatio="none"
      className={className}
      aria-hidden
    >
      {lanes.map((notes, row) =>
        notes.flatMap((note) => {
          const width = note.duration / note.repeat
          return Array.from({ length: note.repeat }, (_, part) => (
            <rect
              key={`${note.id}-${part}`}
              x={note.start + part * width}
              y={row * 10 + 1.2}
              width={width * 0.86}
              height="7.6"
              fill={`var(--heat-${heatLevel(note.velocity)})`}
            />
          ))
        }),
      )}
    </svg>
  )
})
