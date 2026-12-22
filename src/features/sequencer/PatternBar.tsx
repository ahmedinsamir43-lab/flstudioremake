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

export function PatternBar({ project, pattern }: { project: Project; pattern: Pattern }) {
  const barSteps = stepsPerBar(project.timeSignature)
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel pr-3 pl-2">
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
                'flex h-10 max-w-52 shrink-0 -outline-offset-2 items-center gap-2.5 rounded-md pr-3 pl-1.5 transition-colors',
                active ? 'bg-raised text-ink' : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
              )}
            >
              <PatternPrint
                tracks={project.tracks}
                timeSignature={project.timeSignature}
                pattern={item}
                className="h-7 w-12 shrink-0 rounded-xs bg-well"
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
        <span className="text-sm text-ink-3 max-sm:hidden">Steps</span>
        <Segmented
          label="Pattern length in steps"
          value={pattern.bars}
          onChange={(bars) => edit('pattern length', (p) => setPatternBars(p, pattern.id, bars))}
          options={[1, 2, 4].map((bars) => ({
            value: bars,
            label: String(bars * barSteps),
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
