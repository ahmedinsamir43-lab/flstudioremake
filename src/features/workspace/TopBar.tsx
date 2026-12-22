import { PanelLeft, Redo2, Settings2, Undo2 } from 'lucide-react'
import { duplicateProject, redoEdit, saveNow, saveToFile, undoEdit } from '../../app/actions'
import { navigate } from '../../app/route'
import { updateProject } from '../../core/commands'
import { keyLabel } from '../../core/music'
import type { Project } from '../../core/schema'
import { edit, useProject, type SaveStatus } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { Menu } from '../../ui/Menu'
import { Mark } from '../../ui/Wordmark'
import { VIEWS, type ViewId } from './views'

const SAVE_LABEL: Record<SaveStatus, string> = {
  saved: 'Saved',
  dirty: 'Saving',
  saving: 'Saving',
  failed: 'Not saved',
}

interface Props {
  project: Project
  view: ViewId
  libraryOpen: boolean
  onView: (view: ViewId) => void
  onLibrary: () => void
  onDetails: () => void
  onSettings: () => void
}

export function TopBar(props: Props) {
  const { project, view, libraryOpen, onView, onLibrary, onDetails, onSettings } = props
  const saveStatus = useProject((s) => s.saveStatus)
  const canUndo = useProject((s) => s.past.length > 0)
  const canRedo = useProject((s) => s.future.length > 0)

  return (
    <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-x-4 border-b border-line-strong bg-panel px-3 max-wide:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex h-13 min-w-0 items-center gap-1">
        <IconButton
          label="All projects"
          hint="Back to all projects. This one is saved"
          onClick={() => navigate({ name: 'home' })}
        >
          <Mark size={18} />
        </IconButton>
        <IconButton
          label="Sound library"
          hint={libraryOpen ? 'Hide the sound library' : 'Show the sound library'}
          aria-pressed={libraryOpen}
          onClick={onLibrary}
        >
          <PanelLeft size={18} strokeWidth={1.75} />
        </IconButton>
        <EditableText
          value={project.name}
          label="Project name"
          className="ml-2 max-w-72 font-medium"
          onCommit={(name) => edit('project name', (p) => updateProject(p, { name }))}
        />
        <Button
          variant="quiet"
          className="h-8! shrink-0 px-2! text-ink-3! max-sm:hidden"
          data-hint="Key and time signature of this project"
          onClick={onDetails}
        >
          {keyLabel(project.key)}, {project.timeSignature.beats}/{project.timeSignature.unit}
        </Button>
        <span
          className={cx('shrink-0 text-sm max-sm:ml-1', saveStatus === 'failed' ? 'text-record' : 'text-ink-3')}
          data-save-status={saveStatus}
          data-hint="Every change is saved in this browser. Use File to get a copy on your disk"
        >
          {SAVE_LABEL[saveStatus]}
        </span>
      </div>

      <nav
        aria-label="Views"
        className="flex items-center gap-1 max-wide:order-last max-wide:col-span-2 max-wide:-mx-1 max-wide:overflow-x-auto max-wide:border-t max-wide:border-line"
      >
        {VIEWS.map((item) => {
          const active = item.id === view
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              aria-disabled={!item.ready}
              data-hint={item.hint}
              onClick={() => item.ready && onView(item.id)}
              className={cx(
                'relative h-13 px-3.5 text-sm whitespace-nowrap transition-colors max-wide:h-10',
                active
                  ? 'font-medium text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t-xs after:bg-accent'
                  : item.ready
                    ? 'text-ink-2 hover:text-ink'
                    : 'text-ink-3 opacity-60',
              )}
            >
              {item.label}
            </button>
          )
        })}
      </nav>

      <div className="flex items-center justify-end gap-1">
        <IconButton label="Undo" hint="Undo (Ctrl Z)" disabled={!canUndo} onClick={undoEdit}>
          <Undo2 size={18} strokeWidth={1.75} />
        </IconButton>
        <IconButton label="Redo" hint="Redo (Ctrl Shift Z)" disabled={!canRedo} onClick={redoEdit}>
          <Redo2 size={18} strokeWidth={1.75} />
        </IconButton>
        <Menu
          align="end"
          items={[
            { label: 'Save now', shortcut: 'Ctrl S', onSelect: () => void saveNow() },
            { label: 'Save to a file', onSelect: saveToFile },
            {
              label: 'Duplicate project',
              onSelect: () =>
                void duplicateProject(project).then((copy) =>
                  navigate({ name: 'project', id: copy.id }),
                ),
            },
            { label: 'Project details', onSelect: onDetails },
            { label: 'All projects', onSelect: () => navigate({ name: 'home' }) },
          ]}
          trigger={(props) => (
            <Button variant="quiet" className="h-8!" {...props}>
              File
            </Button>
          )}
        />
        <IconButton label="Settings" onClick={onSettings}>
          <Settings2 size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
    </header>
  )
}
