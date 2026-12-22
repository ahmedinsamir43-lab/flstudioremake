import { useEffect } from 'react'
import type { Note } from '../../core/schema'
import { patternTicks } from '../../core/timing'
import { findSound } from '../../library/catalog'
import { selectActivePattern, selectActiveTrack, useProject } from '../../state/projectStore'
import { selectNotes, setRoll, useRoll } from '../../state/rollStore'
import { useSettings } from '../../state/settingsStore'
import { useView } from '../../state/viewStore'
import { trackStyle } from '../../ui/force'
import { useStageFocus } from '../../ui/stageFocus'
import { InstrumentPanel } from '../instrument/InstrumentPanel'
import { PatternBar } from '../sequencer/PatternBar'
import { HarmonyPanel } from './HarmonyPanel'
import { KeyStrip } from './KeyStrip'
import { Overview } from './Overview'
import { RollStage } from './RollStage'
import { Toolbar } from './Toolbar'

const NO_NOTES: readonly Note[] = []

/** The free editor for the notes of one track. The step grid edits the same notes. */
export function PianoRoll() {
  const project = useProject((s) => s.project)
  const pattern = useProject(selectActivePattern)
  const track = useProject(selectActiveTrack)
  const dock = useView((s) => s.dock)
  const keyStrip = useSettings((s) => s.keyStrip)
  const focus = useStageFocus()
  const notes = (track && pattern?.lanes[track.id]) ?? NO_NOTES

  useEffect(() => setRoll({ cursor: 0 }), [track?.id, pattern?.id])
  // A bass starts low. Its sound knows where.
  useEffect(
    () => setRoll({ cursorPitch: findSound(track?.instrument.soundId ?? '')?.rootPitch ?? 60 }),
    [track?.id], // eslint-disable-line react-hooks/exhaustive-deps
  )
  // An undo can take back a note that was selected.
  useEffect(() => {
    const { selection } = useRoll.getState()
    if (!selection.size) return
    const known = notes.filter((n) => selection.has(n.id))
    if (known.length !== selection.size) selectNotes(known.map((n) => n.id))
  }, [notes])

  if (!project || !pattern) return null
  if (!track) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PatternBar project={project} pattern={pattern} unit="bars" />
        <p className="m-auto max-w-80 p-6 text-center text-ink-2">
          A piano roll needs a track. Pick a sound from the library and press Add track
        </p>
      </div>
    )
  }
  const end = patternTicks(pattern, project.timeSignature)
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...focus}>
      <PatternBar project={project} pattern={pattern} unit="bars" />
      <Toolbar project={project} track={track} notes={notes} end={end} />
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <Overview project={project} pattern={pattern} track={track} />
          <RollStage project={project} pattern={pattern} track={track} />
        </div>
        {dock && (
          <aside
            aria-label={dock === 'sound' ? 'Sound settings' : 'Chord helper'}
            className="w-68 shrink-0 overflow-y-auto border-l border-line-strong bg-panel max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20"
            style={trackStyle(track.color)}
          >
            {dock === 'sound' ? (
              <InstrumentPanel track={track} />
            ) : (
              <HarmonyPanel project={project} track={track} notes={notes} end={end} />
            )}
          </aside>
        )}
      </div>
      {keyStrip && (
        <div style={trackStyle(track.color)}>
          <KeyStrip project={project} track={track} />
        </div>
      )}
    </div>
  )
}
