import { useMemo, useRef } from 'react'
import { addSoundAsTrack } from '../../app/actions'
import type { Note } from '../../core/schema'
import { isAudible } from '../../core/sequence'
import { selectActivePattern, selectActiveTrack, useProject } from '../../state/projectStore'
import { cx } from '../../ui/cx'
import { useSoundDrop } from '../library/dragSound'
import { columnOf, gridFor, HEAD_WIDTH, type Grid } from './geometry'
import { LaneEditor } from './LaneEditor'
import { PatternBar } from './PatternBar'
import { TrackRow } from './TrackRow'
import { usePlayhead } from './usePlayhead'

const NO_NOTES: readonly Note[] = []

export function Sequencer() {
  const project = useProject((s) => s.project)
  const pattern = useProject(selectActivePattern)
  const track = useProject(selectActiveTrack)
  const root = useRef<HTMLDivElement>(null)
  usePlayhead(root, project?.swing ?? 50, true)
  const drop = useSoundDrop(addSoundAsTrack)

  const bars = pattern?.bars
  const signature = project?.timeSignature
  const grid = useMemo(
    () => (pattern && signature ? gridFor(pattern, signature) : null),
    // Only the length matters, not every edit inside the pattern.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bars, signature],
  )
  if (!project || !pattern || !grid) return null

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PatternBar project={project} pattern={pattern} />
      <div
        className="min-h-0 flex-1 overflow-auto"
        style={{ scrollPaddingLeft: HEAD_WIDTH + 12, scrollPaddingRight: 24 }}
      >
        <div
          ref={root}
          className="relative flex min-h-full flex-col"
          style={{ minWidth: HEAD_WIDTH + grid.minWidth + 24 }}
        >
          <Ruler grid={grid} />
          <div className="relative py-1" data-rows>
            <Playhead />
            {project.tracks.map((item, index) => (
              <TrackRow
                key={item.id}
                track={item}
                index={index}
                notes={pattern.lanes[item.id] ?? NO_NOTES}
                grid={grid}
                selected={item.id === track?.id}
                silent={!isAudible(project, item)}
              />
            ))}
          </div>
          <div className="flex flex-1" {...drop.handlers}>
            <div
              className={cx(
                'sticky left-0 flex min-h-12 flex-1 items-start px-3 pt-3 text-sm transition-colors',
                drop.over ? 'bg-accent text-on-accent' : 'text-ink-3',
              )}
            >
              <span className="sticky left-3">
                {drop.over ? 'Drop to add a track' : 'Drag a sound here to add a track'}
              </span>
            </div>
          </div>
          {track && (
            <LaneEditor
              project={project}
              track={track}
              notes={pattern.lanes[track.id] ?? NO_NOTES}
              grid={grid}
            />
          )}
        </div>
      </div>
    </div>
  )
}

/** Light bar over the current column. Moved by usePlayhead. */
export function Playhead({ left = HEAD_WIDTH }: { left?: number }) {
  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 z-[1]" style={{ left }}>
      <div data-playhead className="absolute inset-y-0 left-0 rounded-sm bg-playhead opacity-0" />
    </div>
  )
}

export function Ruler({ grid, headWidth = HEAD_WIDTH }: { grid: Grid; headWidth?: number }) {
  return (
    <div className="sticky top-0 z-20 flex h-7 shrink-0 border-b border-line bg-ground">
      <div
        className="sticky left-0 z-10 shrink-0 border-r border-line bg-ground"
        style={{ width: headWidth }}
      />
      <div
        data-ruler
        className="relative grid flex-1 items-end gap-x-[3px] px-3 pb-1"
        style={{ gridTemplateColumns: grid.template }}
      >
        {Array.from({ length: grid.steps }, (_, step) => {
          const isBeat = step % grid.pulse === 0
          const bar = Math.floor(step / grid.bar) + 1
          const beat = Math.floor((step % grid.bar) / grid.pulse) + 1
          return (
            <div
              key={step}
              data-step={step}
              className="group relative h-5 text-ink-3 data-current:text-ink"
              style={{ gridColumn: columnOf(step, grid) }}
            >
              {isBeat && (
                <span className="tabular absolute bottom-1 left-0 font-stamp text-sm leading-none whitespace-nowrap">
                  {grid.steps > grid.bar ? `${bar}.${beat}` : beat}
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-line-strong group-data-current:h-[3px] group-data-current:bg-ink" />
            </div>
          )
        })}
      </div>
    </div>
  )
}
