import type { ComponentType } from 'react'
import type { ViewId } from '../../state/viewStore'
import { Arrangement } from '../arrangement/Arrangement'
import { PianoRoll } from '../pianoroll/PianoRoll'
import { Sequencer } from '../sequencer/Sequencer'

interface PlannedView {
  id: ViewId
  label: string
  hint: string
  ready: false
}
interface ReadyView {
  id: ViewId
  label: string
  hint: string
  ready: true
  /** Fills the space between library and status line. Reads the project store. */
  component: ComponentType
}

/**
 * The editors that share the main stage. A new one is a component here, the
 * frame around it (library, transport, history, saving) does not change.
 */
export const VIEWS: readonly (ReadyView | PlannedView)[] = [
  { id: 'beat', label: 'Beat', hint: 'Program drums and 808s step by step', ready: true, component: Sequencer },
  { id: 'keys', label: 'Piano roll', hint: 'Write melodies, chords and bass lines', ready: true, component: PianoRoll },
  { id: 'song', label: 'Arrangement', hint: 'Put patterns and recordings together to a song', ready: true, component: Arrangement },
  { id: 'mixer', label: 'Mixer', hint: 'Mixer and effects: planned for phase 6', ready: false },
]
