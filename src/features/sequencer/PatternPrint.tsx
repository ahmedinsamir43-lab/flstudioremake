import { memo } from 'react'
import { stepOfNote } from '../../core/commands'
import type { Pattern, Project } from '../../core/schema'
import { patternSteps } from '../../core/timing'
import { heatLevel } from '../../ui/heat'

interface Props {
  project: Project
  pattern: Pattern
  className?: string
}

/**
 * The fingerprint of a beat: its real notes, one row per track that plays. Used
 * wherever a project or pattern has to be recognised at a glance.
 */
export const PatternPrint = memo(function PatternPrint({ project, pattern, className }: Props) {
  const steps = patternSteps(pattern, project.timeSignature)
  const lanes = project.tracks
    .map((track) => pattern.lanes[track.id] ?? [])
    .filter((notes) => notes.length > 0)
  const rows = Math.max(lanes.length, 4)
  return (
    <svg
      viewBox={`0 0 ${steps * 10} ${rows * 10}`}
      preserveAspectRatio="none"
      className={className}
      aria-hidden
    >
      {lanes.map((notes, row) =>
        notes.map((note) => {
          const step = stepOfNote(note)
          return step < steps ? (
            <rect
              key={note.id}
              x={step * 10 + 0.6}
              y={row * 10 + 1.2}
              width="8.8"
              height="7.6"
              fill={`var(--heat-${heatLevel(note.velocity)})`}
            />
          ) : null
        }),
      )}
    </svg>
  )
})
