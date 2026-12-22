import { useEffect, useState } from 'react'
import { useCompact } from '../../app/hooks'
import { takeDrop } from '../../app/importSamples'
import { usePendingMidi } from '../../app/midiFiles'
import { followView } from '../../app/transport'
import { useProject } from '../../state/projectStore'
import { updateSettings, useSettings } from '../../state/settingsStore'
import { setView, useView } from '../../state/viewStore'
import { ContextMenu } from '../../ui/ContextMenu'
import { AssistantDialog } from '../assistant/AssistantDialog'
import { SuggestionBar } from '../assistant/SuggestionBar'
import { ExportDialog } from '../export/ExportDialog'
import { LibraryPanel } from '../library/LibraryPanel'
import { SettingsDialog } from '../settings/SettingsDialog'
import { MidiImportDialog } from './MidiImportDialog'
import { ProjectDialog } from './ProjectDialog'
import { ShortcutsDialog } from './ShortcutsDialog'
import { StatusBar } from './StatusBar'
import { TopBar } from './TopBar'
import { VIEWS } from './views'

/** The frame every editor lives in. */
export function Workspace() {
  const project = useProject((s) => s.project)
  const compact = useCompact()
  const pinned = useSettings((s) => s.libraryOpen)
  const [drawer, setDrawer] = useState(false)
  const libraryOpen = compact ? drawer : pinned
  const view = useView((s) => s.view)
  const shortcuts = useView((s) => s.shortcuts)
  const exporting = useView((s) => s.exporting)
  const asking = useView((s) => s.asking)
  const [dialog, setDialog] = useState<'details' | 'settings' | null>(null)
  const midi = usePendingMidi((s) => s.file)
  useEffect(() => followView(view), [view])
  // The dashboard plays patterns.
  useEffect(() => () => followView('beat'), [])
  if (!project) return null

  const Stage = VIEWS.find((v) => v.id === view)?.component

  return (
    <div
      className="flex h-full flex-col overflow-hidden"
      onDragOver={(event) => {
        // Only files. Sounds from the library have their own places to land.
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        takeDrop(event.dataTransfer, { kind: 'tracks' })
      }}
    >
      <TopBar
        project={project}
        libraryOpen={libraryOpen}
        onLibrary={() =>
          compact ? setDrawer(!drawer) : updateSettings({ libraryOpen: !pinned })
        }
        onDetails={() => setDialog('details')}
        onSettings={() => setDialog('settings')}
      />
      <SuggestionBar />
      <div className="relative flex min-h-0 flex-1">
        {libraryOpen && (
          <aside
            aria-label="Sound library"
            className="w-60 shrink-0 border-r border-line-strong bg-panel max-wide:absolute max-wide:inset-y-0 max-wide:left-0 max-wide:z-30"
          >
            <LibraryPanel />
          </aside>
        )}
        <main className="flex min-w-0 flex-1">{Stage && <Stage />}</main>
      </div>
      <StatusBar />
      <ContextMenu />
      {dialog === 'details' && <ProjectDialog project={project} onClose={() => setDialog(null)} />}
      {midi && <MidiImportDialog file={midi} project={project} />}
      {exporting && <ExportDialog project={project} onClose={() => setView({ exporting: false })} />}
      {asking && <AssistantDialog onClose={() => setView({ asking: false })} />}
      {shortcuts && <ShortcutsDialog onClose={() => setView({ shortcuts: false })} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  )
}
