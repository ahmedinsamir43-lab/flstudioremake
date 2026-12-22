import { useState } from 'react'
import { useCompact } from '../../app/hooks'
import { useProject } from '../../state/projectStore'
import { updateSettings, useSettings } from '../../state/settingsStore'
import { LibraryPanel } from '../library/LibraryPanel'
import { SettingsDialog } from '../settings/SettingsDialog'
import { TransportBar } from '../transport/TransportBar'
import { ProjectDialog } from './ProjectDialog'
import { StatusBar } from './StatusBar'
import { TopBar } from './TopBar'
import { VIEWS, type ViewId } from './views'

/** The frame every editor lives in. */
export function Workspace() {
  const project = useProject((s) => s.project)
  const compact = useCompact()
  const pinned = useSettings((s) => s.libraryOpen)
  const [drawer, setDrawer] = useState(false)
  const libraryOpen = compact ? drawer : pinned
  const [view, setView] = useState<ViewId>('beat')
  const [dialog, setDialog] = useState<'details' | 'settings' | null>(null)
  if (!project) return null

  const active = VIEWS.find((v) => v.id === view)
  const Stage = active?.ready ? active.component : null

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar
        project={project}
        view={view}
        libraryOpen={libraryOpen}
        onLibrary={() =>
          compact ? setDrawer(!drawer) : updateSettings({ libraryOpen: !pinned })
        }
        onView={setView}
        onDetails={() => setDialog('details')}
        onSettings={() => setDialog('settings')}
      />
      <div className="relative flex min-h-0 flex-1">
        {libraryOpen && (
          <aside
            aria-label="Sound library"
            className="w-66 shrink-0 border-r border-line-strong bg-panel max-wide:absolute max-wide:inset-y-0 max-wide:left-0 max-wide:z-30"
          >
            <LibraryPanel />
          </aside>
        )}
        <main className="flex min-w-0 flex-1">{Stage && <Stage />}</main>
      </div>
      <TransportBar project={project} />
      <StatusBar />
      {dialog === 'details' && <ProjectDialog project={project} onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  )
}
