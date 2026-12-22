import { isSameKey } from '../core/changeKey'
import { updateProject } from '../core/commands'
import { keyLabel } from '../core/music'
import type { MusicalKey } from '../core/schema'
import { findSound } from '../library/catalog'
import { findMelodyTrack, isPitchedTrack, moveToKey } from '../library/songKey'
import {
  selectActivePattern,
  selectActiveTrack,
  selectTrack,
  tryOut,
  useProject,
} from '../state/projectStore'
import { setView, useView, type ViewId } from '../state/viewStore'
import { announce } from '../ui/hint'
import { addSoundAsTrack } from './actions'

const MELODY_SOUND = 'factory.synth.hearth'

/** Trying one key after the other always starts from the song as it was before the first. */
export function chooseKey(key: MusicalKey): void {
  const { notesFollowKey } = useView.getState()
  tryOut(
    'key',
    (project) => {
      if (isSameKey(project.key, key)) return project
      return notesFollowKey ? moveToKey(project, key) : updateProject(project, { key })
    },
    'key',
  )
  announce(notesFollowKey ? `The song is in ${keyLabel(key)} now` : `${keyLabel(key)}. The notes stayed`)
}

/** Goes to a track that can play chords, and adds one if there is none. */
export function goToMelody(): void {
  const { project } = useProject.getState()
  if (!project) return
  const track = findMelodyTrack(project)
  if (track) selectTrack(track.id)
  else addSoundAsTrack(findSound(MELODY_SOUND)!)
}

export function openView(view: ViewId): void {
  const state = useProject.getState()
  const { project } = state
  const track = selectActiveTrack(state)
  const isWanted =
    !track ||
    isPitchedTrack(track) ||
    (state.trackPicked && selectActivePattern(state)?.lanes[track.id]?.length)
  // The piano roll is for melodies. A drum shows up there only when somebody chose it.
  if (view === 'keys' && useView.getState().view !== 'keys' && project && !isWanted) {
    const melody = findMelodyTrack(project)
    if (melody) selectTrack(melody.id)
  }
  setView(view === 'beat' || view === 'keys' ? { view, editor: view } : { view })
}
