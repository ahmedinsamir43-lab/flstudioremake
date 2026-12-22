import type { PlayMode } from '../audio/engine'
import { songCycle } from '../core/song'
import { useProject } from '../state/projectStore'
import type { ViewId } from '../state/viewStore'
import { announce } from '../ui/hint'
import { engine } from './services'

/** Play, for buttons and keys. The engine itself knows nothing to say about an empty song. */
export function startPlaying(): void {
  const { project } = useProject.getState()
  if (engine.getState().mode === 'song' && project && !songCycle(project)) {
    announce('The arrangement is empty. Click on a row to place a pattern')
    return
  }
  void engine.play()
}

export function togglePlaying(): void {
  if (engine.getState().status === 'playing') engine.stop()
  else startPlaying()
}

export function setRecording(recording: boolean): void {
  if (recording && engine.getState().mode === 'song') announce('Recording goes into the open pattern')
  void engine.setRecording(recording)
}

export function setMode(mode: PlayMode): void {
  const { project } = useProject.getState()
  // Switching over to silence would look like a mistake.
  if (mode === 'song' && project && !songCycle(project)) engine.stop()
  engine.setMode(mode)
}

/**
 * Whoever opens the arrangement wants to hear the song, and whoever opens a
 * pattern wants to hear that. While something plays it stays as it is, so a
 * pattern can be edited while the song runs.
 */
export function followView(view: ViewId): void {
  if (engine.getState().status !== 'playing' && view !== 'mixer') {
    engine.setMode(view === 'song' ? 'song' : 'pattern')
  }
}
