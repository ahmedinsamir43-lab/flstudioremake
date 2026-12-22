import { useState } from 'react'
import { quantizeTrack } from '../../app/actions'
import { setChokeGroup } from '../../core/commands'
import { divisionFits, type LaneGrid } from '../../core/grid'
import {
  DIVISIONS,
  type Division,
  type Note,
  type Pattern,
  type Project,
  type Track,
} from '../../core/schema'
import { hasOffGridNotes, setDivision } from '../../core/steps'
import { findSound } from '../../library/catalog'
import { edit } from '../../state/projectStore'
import { Button } from '../../ui/Button'
import { Segmented, Select } from '../../ui/controls'
import { trackStyle } from '../../ui/force'
import { HEAD_WIDTH, type Grid } from './geometry'
import { Lane, LANE_MODES, type LaneModeId } from './Lane'
import { SoundPanel } from './SoundPanel'

const DIVISION_HINTS: Record<Division, string> = {
  '1/16': 'Grid of this track: four steps a beat',
  '1/32': 'Grid of this track: eight steps a beat',
  '1/8T': 'Grid of this track: triplets, three steps a beat',
  '1/16T': 'Grid of this track: fast triplets, six steps a beat',
}

/** `hats` is what the templates use. */
const CHOKE_GROUPS = [
  ['hats', 'Hats'],
  ['a', 'A'],
  ['b', 'B'],
  ['c', 'C'],
  ['d', 'D'],
] as const

interface Props {
  project: Project
  pattern: Pattern
  track: Track
  notes: readonly Note[]
  grid: Grid
  lane: LaneGrid
}

/** The selected track in detail: its sound on the left, its hits on the right. */
export function LaneEditor({ project, pattern, track, notes, grid, lane }: Props) {
  const [wantedMode, setMode] = useState<LaneModeId>('force')
  const pitched = findSound(track.instrument.soundId)?.pitched ?? false
  const mode = wantedMode === 'pitch' && !pitched ? 'force' : wantedMode
  const { beats, unit } = project.timeSignature

  return (
    <section
      aria-label={`${track.name} details`}
      className="sticky bottom-0 z-20 flex border-t border-line-strong bg-panel"
      style={trackStyle(track.color)}
    >
      <SoundPanel track={track} />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* As wide as the visible part, so it stays put when a long pattern is scrolled sideways. */}
        <div
          className="sticky flex h-11 items-center gap-3 overflow-x-auto [scrollbar-width:none]"
          style={{ left: HEAD_WIDTH + 12, marginLeft: 12, width: `calc(100cqw - ${HEAD_WIDTH + 24}px)` }}
        >
          <Segmented<LaneModeId>
            label="Lane"
            value={mode}
            onChange={setMode}
            options={LANE_MODES.map(({ id, label, hint }) =>
              id === 'pitch' && !pitched
                ? {
                    value: id,
                    label,
                    disabled: true,
                    hint: 'Drums have no pitch lane. Use Tune to change the whole track',
                  }
                : { value: id, label, hint },
            )}
          />
          <span className="min-w-0 flex-1" />
          {hasOffGridNotes(project, pattern, track.id) && (
            <Button
              variant="quiet"
              className="h-8! px-2.5!"
              data-hint={`Move every hit of ${track.name} to the grid (Q)`}
              onClick={() => quantizeTrack(track.id)}
            >
              Quantize
            </Button>
          )}
          <Segmented<Division>
            label="Grid"
            value={lane.division}
            onChange={(division) => edit('grid', (p) => setDivision(p, pattern.id, track.id, division))}
            options={DIVISIONS.map((division) => {
              const fits = divisionFits(division, project.timeSignature)
              return {
                value: division,
                label: division,
                disabled: !fits,
                hint: fits
                  ? DIVISION_HINTS[division]
                  : `Triplets of eighths do not fit into ${beats}/${unit}`,
              }
            })}
          />
          <label
            className="flex shrink-0 items-center gap-2 text-sm text-ink-3"
            data-hint="Tracks with the same choke cut each other off, like an open and a closed hi-hat"
          >
            Choke
            <Select
              label="Choke group"
              compact
              className="w-19"
              value={track.chokeGroup ?? ''}
              onChange={(event) => {
                const group = event.target.value || null
                edit('choke group', (p) => setChokeGroup(p, track.id, group))
              }}
            >
              <option value="">Off</option>
              {CHOKE_GROUPS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <Lane project={project} track={track} notes={notes} grid={grid} lane={lane} mode={mode} />
      </div>
    </section>
  )
}
