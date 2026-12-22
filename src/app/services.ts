import { AudioEngine } from '../audio/engine'
import { startAutosave } from '../state/autosave'
import { useProject } from '../state/projectStore'
import { useSettings } from '../state/settingsStore'
import { showToast } from '../state/toastStore'
import { once, openDatabase } from '../storage/database'
import { LocalProjectRepository, type ProjectRepository } from '../storage/projectRepository'
import { LocalSampleRepository, type SampleRepository } from '../storage/sampleRepository'

/**
 * The place where the layers meet. Audio, storage and state do not know each
 * other, they are wired together here and nowhere else.
 */

const connect = once(() => openDatabase())
export const sampleRepository: SampleRepository = new LocalSampleRepository(connect)

export const engine = new AudioEngine((id) => sampleRepository.read(id), {
  onError(message, detail) {
    console.error(message, detail)
    showToast(message, { tone: 'error' })
  },
})

export const repository: ProjectRepository = new LocalProjectRepository(connect)
export const kitRepository: ProjectRepository = new LocalProjectRepository(connect, 'kits')

export const autosave = startAutosave(repository, (error) => {
  console.error('Autosave failed', error)
  showToast('The project could not be saved. Save it to a file to be safe', { tone: 'error' })
})

useProject.subscribe((state, previous) => {
  if (state.project !== previous.project || state.patternId !== previous.patternId) {
    engine.load(state.project, state.patternId)
  }
})

engine.setMetronomeGain(useSettings.getState().metronomeLevel)
useSettings.subscribe((s) => engine.setMetronomeGain(s.metronomeLevel))

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void autosave.flush()
})
window.addEventListener('beforeunload', (event) => {
  const { saveStatus } = useProject.getState()
  if (saveStatus === 'saved') return
  void autosave.flush()
  event.preventDefault()
})
