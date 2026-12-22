import { FileDown, MessageSquareText, PanelLeft, Redo2, Settings2, Undo2 } from 'lucide-react'
import { useRef } from 'react'
import { openAssistant } from '../../app/assistant'
import { duplicateProject, redoEdit, saveNow, saveToFile, undoEdit } from '../../app/actions'
import { pickSamples } from '../../app/importSamples'
import { exportPattern, MIDI_TYPES, readMidi } from '../../app/midiFiles'
import { openView } from '../../app/keyActions'
import { navigate } from '../../app/route'
import { updateProject } from '../../core/commands'
import { keyLabel } from '../../core/music'
import type { Project } from '../../core/schema'
import { edit, useProject, type SaveStatus } from '../../state/projectStore'
import { setView, useView } from '../../state/viewStore'
import { Button, IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { Menu } from '../../ui/Menu'
import { Mark } from '../../ui/Wordmark'
import { MasterOutput } from '../transport/MasterOutput'
import { TransportBar } from '../transport/TransportBar'
import { VIEWS } from './views'

const SAVE_LABEL: Record<SaveStatus, string> = {
  saved: 'Saved',
  dirty: 'Saving',
  saving: 'Saving',
  failed: 'Not saved',
}

interface Props {
  project: Project
  libraryOpen: boolean
  onLibrary: () => void
  onDetails: () => void
  onSettings: () => void
}

/**
 * Everything that concerns the whole song, in two rows: the machine that plays
 * it, and below that which part of it is on the bench.
 */
export function TopBar(props: Props) {
  const { project, onSettings } = props
  return (
    <header className="shrink-0 border-b border-line-strong">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-4 bg-bar px-2 max-xl:grid-cols-[auto_1fr_auto] max-wide:grid-cols-[1fr_auto]">
        <FileControls {...props} />
        <TransportBar project={project} />
        <div className="flex items-center justify-end gap-2">
          <MasterOutput project={project} />
          <IconButton label="Settings" onClick={onSettings}>
            <Settings2 size={18} strokeWidth={1.75} />
          </IconButton>
        </div>
      </div>
      <ViewTabs {...props} />
    </header>
  )
}

function FileControls({ project, onDetails }: Props) {
  const canUndo = useProject((s) => s.past.length > 0)
  const canRedo = useProject((s) => s.future.length > 0)
  const picker = useRef<HTMLInputElement>(null)
  return (
    <div className="flex h-14 min-w-0 items-center gap-0.5">
      <IconButton
        label="All projects"
        hint="Back to all projects. This one is saved"
        onClick={() => navigate({ name: 'home' })}
      >
        <Mark size={18} />
      </IconButton>
      <Menu
        items={[
          { label: 'New project', onSelect: () => navigate({ name: 'home' }) },
          { label: 'Save now', shortcut: 'Ctrl S', onSelect: () => void saveNow() },
          { label: 'Save to a file', onSelect: () => void saveToFile() },
          {
            label: 'Duplicate project',
            onSelect: () =>
              void duplicateProject(project).then((copy) => navigate({ name: 'project', id: copy.id })),
          },
          { label: 'Project details', onSelect: onDetails },
          { label: 'Import samples', onSelect: () => pickSamples({ kind: 'tracks' }) },
          { label: 'Import a MIDI file', onSelect: () => picker.current?.click() },
          { label: 'Export the pattern as MIDI', onSelect: exportPattern },
          { label: 'Export', shortcut: 'Ctrl E', onSelect: () => setView({ exporting: true }) },
          {
            label: 'Keyboard shortcuts',
            shortcut: '?',
            onSelect: () => setView({ shortcuts: true }),
          },
          { label: 'All projects', onSelect: () => navigate({ name: 'home' }) },
        ]}
        trigger={(menu) => (
          <Button variant="quiet" className="h-8! px-2.5!" {...menu}>
            File
          </Button>
        )}
      />
      <input
        ref={picker}
        type="file"
        hidden
        accept={MIDI_TYPES}
        data-midi-picker
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void readMidi(file)
        }}
      />
      <IconButton label="Undo" hint="Undo (Ctrl Z)" disabled={!canUndo} onClick={undoEdit}>
        <Undo2 size={18} strokeWidth={1.75} />
      </IconButton>
      <IconButton label="Redo" hint="Redo (Ctrl Shift Z)" disabled={!canRedo} onClick={redoEdit}>
        <Redo2 size={18} strokeWidth={1.75} />
      </IconButton>
    </div>
  )
}

function ViewTabs({ project, libraryOpen, onLibrary, onDetails }: Props) {
  const saveStatus = useProject((s) => s.saveStatus)
  const view = useView((s) => s.view)
  return (
    <div className="flex h-10 items-center gap-1 border-t border-line bg-panel px-2">
      <IconButton
        label="Sound library"
        hint={libraryOpen ? 'Hide the sound library' : 'Show the sound library'}
        aria-pressed={libraryOpen}
        onClick={onLibrary}
      >
        <PanelLeft size={18} strokeWidth={1.75} />
      </IconButton>
      <nav aria-label="Views" className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
        {VIEWS.map((item) => {
          const active = item.id === view
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              data-hint={item.hint}
              onClick={() => openView(item.id)}
              className={cx(
                'relative h-10 px-3 text-sm whitespace-nowrap transition-colors -outline-offset-2',
                active
                  ? 'font-medium text-ink after:absolute after:inset-x-2.5 after:bottom-0 after:h-[3px] after:rounded-t-xs after:bg-accent'
                  : 'text-ink-2 hover:text-ink',
              )}
            >
              {item.label}
            </button>
          )
        })}
      </nav>
      <div className="ml-auto flex min-w-0 items-center gap-1 pl-4 max-sm:shrink-0 max-sm:gap-0 max-sm:pl-1">
        <EditableText
          value={project.name}
          label="Project name"
          className="max-w-72 text-sm font-medium max-sm:hidden"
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
          className={cx(
            'w-16 shrink-0 pr-1 text-right text-sm max-sm:w-12',
            saveStatus === 'failed' ? 'text-record' : 'text-ink-3',
          )}
          data-save-status={saveStatus}
          data-hint="Every change is saved in this browser. Use File to get a copy on your disk"
        >
          {SAVE_LABEL[saveStatus]}
        </span>
        <Button
          variant="quiet"
          aria-label="Ask an AI"
          className="h-8! shrink-0 px-2!"
          data-hint="Let the AI chat you already use write notes for this song. No key and no extra cost"
          onClick={openAssistant}
        >
          <MessageSquareText size={16} strokeWidth={1.75} />
          <span className="max-md:hidden">Ask an AI</span>
        </Button>
        <Button
          variant="quiet"
          aria-label="Export"
          className="h-8! shrink-0 px-2!"
          data-hint="Make a file out of it: WAV, MP3, MIDI, or every channel on its own"
          onClick={() => setView({ exporting: true })}
        >
          <FileDown size={16} strokeWidth={1.75} />
          <span className="max-md:hidden">Export</span>
        </Button>
      </div>
    </div>
  )
}
