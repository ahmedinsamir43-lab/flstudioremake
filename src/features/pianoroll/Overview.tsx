import { memo, useRef } from 'react'
import type { Note, Pattern, Project, Track } from '../../core/schema'
import { patternTicks, ticksPerBar } from '../../core/timing'
import { trackStyle } from '../../ui/force'
import { NoteMarks } from '../sequencer/PatternPrint'
import { confine, KEYS_WIDTH } from './viewport'
import { setViewport, useViewport } from './viewportStore'

const HEIGHT = 26

/** The whole pattern in one strip. The frame is what the piano roll shows, and can be dragged. */
export function Overview(props: { project: Project; pattern: Pattern; track: Track }) {
  const { project, pattern, track } = props
  const view = useViewport()
  const drag = useRef<number | null>(null)
  const end = patternTicks(pattern, project.timeSignature)
  const notes = pattern.lanes[track.id] ?? []
  const share = Math.min(1, view.width / view.scale / end)
  const left = view.left / end

  const scrollTo = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return
    const box = event.currentTarget.getBoundingClientRect()
    const at = (event.clientX - box.left) / box.width - drag.current
    setViewport(confine({ ...view, left: at * end }, end))
  }
  return (
    <div className="flex shrink-0 border-b border-line bg-ground pr-3">
      <div className="shrink-0" style={{ width: KEYS_WIDTH }} />
      <div
        className="relative my-1 min-w-0 flex-1 touch-none overflow-hidden rounded-xs bg-well"
        style={{ height: HEIGHT, ...trackStyle(track.color) }}
        data-hint="The whole pattern. Drag the frame to scroll"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          const box = event.currentTarget.getBoundingClientRect()
          const at = (event.clientX - box.left) / box.width
          drag.current = at >= left && at <= left + share ? at - left : share / 2
          scrollTo(event)
        }}
        onPointerMove={scrollTo}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <Print notes={notes} end={end} bar={ticksPerBar(project.timeSignature)} />
        <div
          className="absolute inset-y-0 rounded-xs border border-ink-3 bg-playhead"
          style={{ left: `${left * 100}%`, width: `${share * 100}%` }}
        />
      </div>
    </div>
  )
}

const Print = memo(function Print(props: { notes: readonly Note[]; end: number; bar: number }) {
  const { notes, end, bar } = props
  return (
    <svg
      viewBox={`0 0 ${end} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="absolute inset-0 size-full"
      aria-hidden
    >
      {Array.from({ length: Math.max(0, Math.round(end / bar) - 1) }, (_, i) => (
        <rect key={i} x={(i + 1) * bar} y="0" width={end / 1200} height={HEIGHT} fill="var(--pad-alt)" />
      ))}
      <NoteMarks notes={notes.filter((n) => n.start < end)} height={HEIGHT} />
    </svg>
  )
})
