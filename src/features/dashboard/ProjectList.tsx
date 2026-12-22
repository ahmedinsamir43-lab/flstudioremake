import { Ellipsis } from 'lucide-react'
import { deleteProject, duplicateProject } from '../../app/actions'
import { navigate } from '../../app/route'
import { findPattern } from '../../core/commands'
import { keyLabel } from '../../core/music'
import type { Project } from '../../core/schema'
import { downloadProject } from '../../storage/projectFile'
import type { StoredProject } from '../../storage/projectRepository'
import { IconButton } from '../../ui/Button'
import { Menu } from '../../ui/Menu'
import { PatternPrint } from '../sequencer/PatternPrint'
import { formatDate } from '../workspace/ProjectFields'

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

function formatAge(time: number): string {
  const minutes = Math.round((time - Date.now()) / 60_000)
  if (minutes > -1) return 'just now'
  if (minutes > -60) return relative.format(minutes, 'minute')
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour')
  if (minutes > -60 * 24 * 7) return relative.format(Math.round(minutes / 1440), 'day')
  return formatDate(time)
}

/** The pattern with the most notes says more about a song than its intro. */
const busiestPattern = (project: Project) =>
  project.patterns.reduce((best, pattern) => {
    const count = (p: typeof pattern) => Object.values(p.lanes).reduce((n, notes) => n + notes.length, 0)
    return count(pattern) > count(best) ? pattern : best
  })

interface StripProps {
  project: Project
  patternId?: string | null
  meta: string
  onOpen: () => void
  children?: React.ReactNode
}

export function ProjectStrip({ project, patternId, meta, onOpen, children }: StripProps) {
  const pattern = findPattern(project, patternId ?? null) ?? busiestPattern(project)
  return (
    <li className="group relative flex items-center gap-3 rounded-lg p-2 pr-2 transition-colors hover:bg-panel">
      <PatternPrint
        tracks={project.tracks}
        timeSignature={project.timeSignature}
        pattern={pattern}
        className="h-14 w-28 shrink-0 rounded-sm bg-well"
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          // Covers the whole strip, so everything but the menu opens it.
          className="block max-w-full truncate text-left font-medium after:absolute after:inset-0 after:rounded-lg"
        >
          {project.name}
        </button>
        <p className="truncate text-sm text-ink-2">
          {project.bpm} BPM, {keyLabel(project.key)}
        </p>
        <p className="truncate text-xs text-ink-3">{meta}</p>
      </div>
      {children && <div className="relative z-10">{children}</div>}
    </li>
  )
}

export function RecentProjects(props: { entries: readonly StoredProject[]; onChange: () => void }) {
  const { entries, onChange } = props
  return (
    <ul className="-mx-2 flex flex-col gap-0.5">
      {entries.map((entry) => {
        const { project, session, updatedAt } = entry
        return (
          <ProjectStrip
            key={project.id}
            project={project}
            patternId={session.patternId}
            meta={`Edited ${formatAge(updatedAt)}, created ${formatDate(project.createdAt)}`}
            onOpen={() => navigate({ name: 'project', id: project.id })}
          >
            <Menu
              align="end"
              items={[
                { label: 'Open', onSelect: () => navigate({ name: 'project', id: project.id }) },
                { label: 'Duplicate', onSelect: () => void duplicateProject(project).then(onChange) },
                { label: 'Save to a file', onSelect: () => downloadProject(project) },
                {
                  label: 'Delete',
                  danger: true,
                  onSelect: () => void deleteProject(entry, onChange),
                },
              ]}
              trigger={(menuProps) => (
                <IconButton label={`More for ${project.name}`} {...menuProps}>
                  <Ellipsis size={16} strokeWidth={1.75} />
                </IconButton>
              )}
            />
          </ProjectStrip>
        )
      })}
    </ul>
  )
}
