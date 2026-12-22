import { ChevronDown, Copy, Ellipsis, Plus } from 'lucide-react'
import { copyPattern, deletePattern, emptyPattern, newPattern } from '../../app/actions'
import { openTool, TOOL_NAMES } from '../../app/tools'
import { colorPattern, renamePattern, setPatternBars } from '../../core/commands'
import type { Pattern, Project } from '../../core/schema'
import type { ToolId } from '../../core/tools'
import { stepsPerBar } from '../../core/timing'
import { edit, selectPattern } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { ColorChoice } from '../../ui/ColorChoice'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { trackStyle } from '../../ui/force'
import { Menu } from '../../ui/Menu'
import { startPatternDrag } from '../arrangement/dragPattern'
import { PatternPrint } from './PatternPrint'
import { ToolBar } from './ToolBar'

interface Props {
  project: Project
  pattern: Pattern
  /** What the length is counted in. */
  unit?: 'steps' | 'bars'
  /** The patterns can be dragged into the arrangement. */
  draggable?: boolean
}

/** The usual lengths, plus whatever an imported pattern brought along. */
const lengthsWith = (bars: number) => [...new Set([1, 2, 4, 8, bars])].sort((a, b) => a - b)

const TOOL_HINTS: Record<ToolId, string> = {
  fill: 'Writes a drum fill into the end of the pattern',
  variation: 'Changes a few notes of a track, or of all of them',
  humanize: 'Moves notes a little off the grid and makes them uneven, as if played by hand',
  bassline: 'Writes a bassline to the chords and the kick of the pattern',
}

export function PatternBar({ project, pattern, unit = 'steps', draggable }: Props) {
  const barSteps = stepsPerBar(project.timeSignature)
  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-ground pr-2 pl-2">
        <div
          role="tablist"
          aria-label="Patterns"
          className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
        >
          {project.patterns.map((item) => {
            const active = item.id === pattern.id
            return (
              <div
                key={item.id}
                role="tab"
                tabIndex={0}
                aria-selected={active}
                draggable={draggable}
                onDragStart={(event) => startPatternDrag(event, item.id, item.name)}
                data-hint={
                  draggable
                    ? `${item.name}. Drag it onto a row, or choose it and click where it should play`
                    : `${item.name}. Double-click the name to rename`
                }
                onClick={() => selectPattern(item.id)}
                onKeyDown={(event) => event.key === 'Enter' && selectPattern(item.id)}
                className={cx(
                  // The bar scrolls and would cut off an outline that sits outside.
                  'flex h-8 max-w-52 shrink-0 -outline-offset-2 items-center gap-2 rounded-md pr-2.5 pl-1 transition-colors',
                  active ? 'bg-raised text-ink' : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
                )}
              >
                <span
                  className="flex shrink-0 overflow-hidden rounded-xs"
                  style={trackStyle(item.color)}
                >
                  <span className="w-1 bg-track" />
                  <PatternPrint
                    tracks={project.tracks}
                    timeSignature={project.timeSignature}
                    pattern={item}
                    className="h-6 w-10 bg-well"
                  />
                </span>
                <EditableText
                  value={item.name}
                  label="Pattern name"
                  className="text-sm"
                  onCommit={(name) => edit('pattern name', (p) => renamePattern(p, item.id, name))}
                />
              </div>
            )
          })}
        </div>
        <IconButton label="New pattern" hint="New empty pattern" onClick={newPattern}>
          <Plus size={16} strokeWidth={1.75} />
        </IconButton>
        <IconButton
          label="Duplicate pattern"
          hint="Duplicate this pattern to make a variation (Ctrl D)"
          onClick={copyPattern}
        >
          <Copy size={16} strokeWidth={1.75} />
        </IconButton>
        <Menu
          items={[
            {
              label: 'Clear all steps',
              disabled: !Object.values(pattern.lanes).some((notes) => notes.length),
              onSelect: emptyPattern,
            },
            {
              label: 'Delete pattern',
              danger: true,
              disabled: project.patterns.length < 2,
              onSelect: deletePattern,
            },
          ]}
          footer={
            <ColorChoice
              label="Pattern colour"
              value={pattern.color}
              onChange={(color) => edit('pattern colour', (p) => colorPattern(p, pattern.id, color))}
            />
          }
          trigger={(props) => (
            <IconButton label="More for this pattern" {...props}>
              <Ellipsis size={16} strokeWidth={1.75} />
            </IconButton>
          )}
        />
        {!draggable && (
          <Menu
            items={(Object.keys(TOOL_NAMES) as ToolId[]).map((id) => ({
              label: TOOL_NAMES[id],
              hint: TOOL_HINTS[id],
              onSelect: () => openTool(id),
            }))}
            trigger={(props) => (
              <Button
                variant="quiet"
                className="h-8! shrink-0 gap-1! px-2!"
                data-hint="Small helpers that write notes by fixed rules. You hear the result before you keep it"
                {...props}
              >
                Tools
                <ChevronDown size={14} strokeWidth={1.75} className="text-ink-3" />
              </Button>
            )}
          />
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2.5 pl-4">
          <span className="text-sm text-ink-3 max-sm:hidden">{unit === 'bars' ? 'Bars' : 'Steps'}</span>
          <Segmented
            label={`Pattern length in ${unit}`}
            value={pattern.bars}
            onChange={(bars) => edit('pattern length', (p) => setPatternBars(p, pattern.id, bars))}
            options={lengthsWith(pattern.bars).map((bars) => ({
              value: bars,
              label: String(unit === 'bars' ? bars : bars * barSteps),
              hint:
                bars > pattern.bars
                  ? `${bars} bars. Repeats what you have into the new bars`
                  : bars < pattern.bars
                    ? `${bars === 1 ? '1 bar' : `${bars} bars`}. Later steps are kept and come back when you go longer`
                    : `${bars === 1 ? '1 bar' : `${bars} bars`}`,
            }))}
          />
        </div>
      </div>
      {!draggable && <ToolBar />}
    </>
  )
}
