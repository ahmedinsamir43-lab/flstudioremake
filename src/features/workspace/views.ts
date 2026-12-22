import type { ComponentType } from 'react'
import type { ViewId } from '../../state/viewStore'
import { Arrangement } from '../arrangement/Arrangement'
import { Mixer } from '../mixer/Mixer'
import { PianoRoll } from '../pianoroll/PianoRoll'
import { Sequencer } from '../sequencer/Sequencer'

interface View {
  id: ViewId
  label: string
  hint: string
  /** Fills the space between library and status line. Reads the project store. */
  component: ComponentType
}

/**
 * The editors that share the main stage. A new one is a component here, the
 * frame around it (library, transport, history, saving) does not change.
 */
export const VIEWS: readonly View[] = [
  { id: 'beat', label: 'Beat', hint: 'Program drums and 808s step by step', component: Sequencer },
  { id: 'keys', label: 'Piano roll', hint: 'Write melodies, chords and bass lines', component: PianoRoll },
  { id: 'song', label: 'Arrangement', hint: 'Put patterns and recordings together to a song', component: Arrangement },
  { id: 'mixer', label: 'Mixer', hint: 'Balance the channels and put effects on them', component: Mixer },
]
