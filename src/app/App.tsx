import { useEffect, useState } from 'react'
import { Dashboard } from '../features/dashboard/Dashboard'
import { SampleDetails } from '../features/library/SampleDetails'
import { Workspace } from '../features/workspace/Workspace'
import { closeProject, useProject } from '../state/projectStore'
import { useSettings } from '../state/settingsStore'
import { Toaster } from '../ui/Toaster'
import { openStored } from './actions'
import { restoreMidi } from './midiInput'
import { navigate, useRoute } from './route'
import { autosave } from './services'
import { useShortcuts } from './shortcuts'

export function App() {
  useShortcuts()
  useTheme()
  useEffect(() => void restoreMidi(), [])
  const route = useRoute()
  const routeId = route.name === 'project' ? route.id : null
  const openId = useProject((s) => s.project?.id)
  const projectName = useProject((s) => s.project?.name)
  const [ready, setReady] = useState<string | null>(null)

  // The address bar decides what is open, so reload and back button just work.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      await autosave.flush()
      if (cancelled) return
      if (routeId === null) {
        closeProject()
        setReady('home')
        return
      }
      const opened = await openStored(routeId)
      if (cancelled) return
      if (opened) setReady(routeId)
      else navigate({ name: 'home' })
    })()
    return () => {
      cancelled = true
    }
  }, [routeId])

  useEffect(() => {
    document.title = projectName ? `${projectName} - BEATFORGE` : 'BEATFORGE'
  }, [projectName])

  return (
    <>
      {routeId === null && ready === 'home' && <Dashboard />}
      {routeId !== null && openId === routeId && <Workspace />}
      <SampleDetails />
      <Toaster />
    </>
  )
}

function useTheme() {
  const theme = useSettings((s) => s.theme)
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const night = theme === 'night' || (theme === 'system' && dark.matches)
      document.documentElement.dataset.theme = night ? 'night' : 'day'
    }
    apply()
    dark.addEventListener('change', apply)
    return () => dark.removeEventListener('change', apply)
  }, [theme])
}
