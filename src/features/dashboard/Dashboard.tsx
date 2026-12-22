import { FolderOpen, Library, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createAndOpen, openFile, projectFileIn } from '../../app/actions'
import { filesIn, importSamples } from '../../app/importSamples'
import { repository } from '../../app/services'
import { demos } from '../../content/demos'
import { buildProject } from '../../content/recipe'
import { FILE_EXTENSION } from '../../storage/projectFile'
import type { StoredProject } from '../../storage/projectRepository'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Wordmark } from '../../ui/Wordmark'
import { LibraryPanel } from '../library/LibraryPanel'
import { SettingsDialog } from '../settings/SettingsDialog'
import { Bench } from './Bench'
import { ProjectStrip, RecentProjects } from './ProjectList'

function suggestName(entries: readonly StoredProject[]): string {
  const taken = new Set(entries.map((e) => e.project.name))
  for (let n = 1; ; n++) if (!taken.has(`Beat ${n}`)) return `Beat ${n}`
}

export function Dashboard() {
  const [entries, setEntries] = useState<readonly StoredProject[] | null>(null)
  const [dialog, setDialog] = useState<'library' | 'settings' | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const demoProjects = useMemo(() => demos.map((recipe) => ({ recipe, project: buildProject(recipe) })), [])

  const refresh = useCallback(() => {
    repository.list().then(setEntries, (error: unknown) => {
      console.error('Could not list projects', error)
      setEntries([])
    })
  }, [])
  useEffect(refresh, [refresh])

  return (
    <div
      className="flex min-h-full flex-col"
      onDragOver={(event) => event.dataTransfer.types.includes('Files') && event.preventDefault()}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        const project = projectFileIn(event.dataTransfer.files)
        if (project) void openFile(project)
        else void importSamples(filesIn(event.dataTransfer))
      }}
    >
      <header className="flex h-16 shrink-0 items-center justify-between px-8 max-sm:px-4">
        <h1>
          <Wordmark />
        </h1>
        <nav aria-label="Start" className="flex items-center gap-1">
          <Button variant="quiet" onClick={() => fileInput.current?.click()}>
            <FolderOpen size={16} strokeWidth={1.75} />
            <span className="max-sm:sr-only">Open project</span>
          </Button>
          <Button variant="quiet" onClick={() => setDialog('library')}>
            <Library size={16} strokeWidth={1.75} />
            <span className="max-sm:sr-only">Sound library</span>
          </Button>
          <Button variant="quiet" onClick={() => setDialog('settings')}>
            <Settings2 size={16} strokeWidth={1.75} />
            <span className="max-sm:sr-only">Settings</span>
          </Button>
          <input
            ref={fileInput}
            type="file"
            aria-label="Open a project file"
            accept={`${FILE_EXTENSION},application/json`}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void openFile(file)
            }}
          />
        </nav>
      </header>

      <main className="mx-auto grid w-full max-w-[100rem] flex-1 grid-cols-[minmax(0,1fr)_22rem] items-start gap-9 px-8 pb-8 max-[1080px]:grid-cols-1 max-sm:px-4">
        {/* As tall as the window, and still there when a long list scrolls by. */}
        <div className="sticky top-4 h-[calc(100dvh-6rem)] max-h-[60rem] min-w-0 max-[1080px]:static max-sm:h-auto">
          <Bench suggestedName={suggestName(entries ?? [])} />
        </div>
        <div className="flex min-w-0 flex-col gap-8 pt-1">
          <section aria-labelledby="recent">
            <h2 id="recent" className="mb-2 font-medium">
              Recent projects
            </h2>
            {entries && entries.length > 0 ? (
              <RecentProjects entries={entries} onChange={refresh} />
            ) : (
              entries && (
                <p className="max-w-80 text-sm text-ink-2">
                  Projects you create are saved in this browser and show up here. You can also drop
                  a {FILE_EXTENSION} file anywhere on this page
                </p>
              )
            )}
          </section>
          <section aria-labelledby="demos">
            <h2 id="demos" className="mb-2 font-medium">
              Demo projects
            </h2>
            <ul className="-mx-2 flex flex-col gap-0.5">
              {demoProjects.map(({ recipe, project }) => (
                <ProjectStrip
                  key={recipe.id}
                  project={project}
                  meta={`${recipe.hint}, ${project.patterns.length} patterns`}
                  onOpen={() => void createAndOpen(buildProject(recipe))}
                />
              ))}
            </ul>
          </section>
        </div>
      </main>

      {dialog === 'library' && (
        <Dialog title="Sound library" side onClose={() => setDialog(null)}>
          <LibraryPanel />
        </Dialog>
      )}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  )
}
