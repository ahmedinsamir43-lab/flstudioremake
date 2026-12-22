import { create } from 'zustand'
import { emptyRecipe, kitTracks, templates } from '../content/templates'
import { buildProject } from '../content/recipe'
import { applyKit, kitFromProject, type Kit } from '../core/kits'
import { findSound } from '../library/catalog'
import { edit, useProject } from '../state/projectStore'
import { showToast } from '../state/toastStore'
import { announce } from '../ui/hint'
import { kitRepository } from './services'

/** Kits of the user, newest first. */
export const useKits = create<{ kits: readonly Kit[] }>(() => ({ kits: [] }))

/** The drums and the bass of every template. */
export const factoryKits: readonly Kit[] = [emptyRecipe, ...templates].map((recipe) =>
  buildProject({
    ...recipe,
    name: recipe === emptyRecipe ? 'Basic' : recipe.name,
    tracks: kitTracks(recipe.tracks),
    patterns: emptyRecipe.patterns,
  }),
)

const NO_SESSION = { patternId: null, trackId: null }

async function refresh(): Promise<void> {
  useKits.setState({ kits: (await kitRepository.list()).map((entry) => entry.project) })
}
refresh().catch((error: unknown) => console.error('Could not read the kits', error))

export async function saveKit(name: string): Promise<void> {
  const { project } = useProject.getState()
  if (!project) return
  const kit = kitFromProject(project, name)
  try {
    await kitRepository.save(kit, NO_SESSION)
    await refresh()
    showToast(`Saved the kit ${kit.name}`)
  } catch (error) {
    console.error('Could not save the kit', error)
    showToast('The kit could not be saved in this browser', { tone: 'error' })
  }
}

export async function deleteKit(kit: Kit): Promise<void> {
  const entry = await kitRepository.get(kit.id)
  await kitRepository.remove(kit.id)
  await refresh()
  showToast(`Deleted the kit ${kit.name}`, {
    action: {
      label: 'Undo',
      run: () => void (entry && kitRepository.restore(entry).then(refresh)),
    },
  })
}

export function loadKit(kit: Kit): void {
  edit('kit', (project) => applyKit(project, kit, findSound))
  announce(`${kit.name} is on your tracks, the steps stayed`)
}
