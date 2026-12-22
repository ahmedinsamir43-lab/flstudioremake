import { Copy, Ellipsis, Plus } from 'lucide-react'
import { copyPattern, deletePattern, emptyPattern, newPattern } from '../../app/actions'
import { renamePattern, setPatternBars } from '../../core/commands'
import type { Pattern, Project } from '../../core/schema'
import { stepsPerBar } from '../../core/timing'
import { edit, selectPattern } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { Menu } from '../../ui/Menu'
import { PatternPrint } from './PatternPrint'

interface Props {
  project: Project
  pattern: Pattern
  /** What the length is counted in. */
  unit?: 'steps' | 'bars'
}

/** The usual lengths, plus whatever an imported pattern brought along. */
const lengthsWith = (bars: number) => [...new Set([1, 2, 4, 8, bars])].sort((a, b) => a - b)

export function PatternBar({ project, pattern, unit = 'steps' }: Props) {
  const barSteps = stepsPerBar(project.timeSignature)
  return (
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
              data-hint={`${item.name}. Double-click the name to rename`}
              onClick={() => selectPattern(item.id)}
              onKeyDown={(event) => event.key === 'Enter' && selectPattern(item.id)}
              className={cx(
                // The bar scrolls and would cut off an outline that sits outside.
                'flex h-8 max-w-52 shrink-0 -outline-offset-2 items-center gap-2 rounded-md pr-2.5 pl-1 transition-colors',
                active ? 'bg-raised text-ink' : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
              )}
            >
              <PatternPrint
                tracks={project.tracks}
                timeSignature={project.timeSignature}
                pattern={item}
                className="h-6 w-11 shrink-0 rounded-xs bg-well"
              />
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
        trigger={(props) => (
          <IconButton label="More for this pattern" {...props}>
            <Ellipsis size={16} strokeWidth={1.75} />
          </IconButton>
        )}
      />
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
  )
}
