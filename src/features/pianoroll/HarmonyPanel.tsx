import { CornerDownLeft } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { pressTrack } from '../../app/playing'
import { goToMelody } from '../../app/keyActions'
import { chordCentre, insertChord, insertProgression, moveSelectedIntoKey } from '../../app/rollActions'
import { DEFAULT_VELOCITY } from '../../core/commands'
import {
  chordsAfter,
  chordsOfKey,
  nameChord,
  progressionsFor,
  voiceChord,
  type KeyChord,
} from '../../core/harmony'
import { keyLabel } from '../../core/music'
import { lastBefore, outsideKey } from '../../core/notes'
import type { Note, Project, Track } from '../../core/schema'
import { findMelodyTrack, isPitchedTrack } from '../../library/songKey'
import { useRoll } from '../../state/rollStore'
import { Button, IconButton } from '../../ui/Button'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { ProjectKey } from '../workspace/ProjectFields'
import { PanelSection } from '../instrument/PanelSection'

interface Props {
  project: Project
  track: Track
  notes: readonly Note[]
  /** Length of the pattern in ticks. */
  end: number
}

/** Chords for people who never learned them: only what fits, and what tends to come next. */
export function HarmonyPanel({ project, track, notes, end }: Props) {
  const { key } = project
  const [size, setSize] = useState<3 | 4>(3)
  const cursor = useRoll((s) => s.cursor)
  const chords = useMemo(() => chordsOfKey(key, size), [key, size])

  // Compared by its first three notes, so a seventh chord leads on as well.
  const before = useMemo(
    () =>
      nameChord(
        lastBefore(notes, cursor, end).map((n) => n.pitch),
        key,
      ),
    [notes, cursor, end, key],
  )
  const degree = before ? chords.findIndex((c) => c.root === before.root) : -1
  const next = degree === -1 ? [] : chordsAfter(degree, key)
  const wrong = outsideKey(notes, key).length

  if (!isPitchedTrack(track)) {
    const melody = findMelodyTrack(project)
    return (
      <>
        <PanelSection title="Key">
          <ProjectKey project={project} />
        </PanelSection>
        <PanelSection title="Chords">
          <p className="mb-3 text-sm text-ink-2">
            {track.name} is a drum and has no key. Chords need a melodic sound
          </p>
          <Button className="w-full" onClick={goToMelody}>
            {melody ? `Go to ${melody.name}` : 'Add a melodic track'}
          </Button>
        </PanelSection>
      </>
    )
  }

  return (
    <>
      <PanelSection title="Key">
        <ProjectKey project={project} />
        {wrong > 0 && (
          <Button
            className="mt-2 w-full"
            data-hint="Moves each of them to the closest note of the key"
            onClick={moveSelectedIntoKey}
          >
            {wrong === 1 ? 'Move 1 note into the key' : `Move ${wrong} notes into the key`}
          </Button>
        )}
      </PanelSection>

      <PanelSection
        title="Chords"
        aside={
          <Segmented<3 | 4>
            label="Notes in a chord"
            value={size}
            onChange={setSize}
            options={[
              { value: 3, label: 'Triads', hint: 'Three notes: plain and clear' },
              { value: 4, label: 'Sevenths', hint: 'Four notes: softer, more jazz' },
            ]}
          />
        }
      >
        <p className="mb-2 text-xs text-ink-3" data-chord-before>
          {before && next.length
            ? `After ${before.name}, the marked ones follow well`
            : `All of them fit ${keyLabel(key)}. Hold to listen, double-click to write`}
        </p>
        <ul className="flex flex-col gap-1">
          {chords.map((chord) => (
            <ChordRow
              key={chord.degree}
              chord={chord}
              track={track}
              suggested={next.includes(chord.degree)}
            />
          ))}
        </ul>
      </PanelSection>

      <PanelSection title="Progressions">
        <p className="mb-2 text-xs text-ink-3">One chord a bar. Replaces the notes of this track</p>
        <ul className="flex flex-col gap-1">
          {progressionsFor(key).map((progression) => (
            <li key={progression.name}>
              <button
                type="button"
                data-hint={`Write ${progression.name} and listen to it. Undo brings the old notes back`}
                onClick={() => insertProgression(progression, size)}
                className="flex w-full flex-col rounded-md bg-raised px-2.5 py-1.5 text-left transition-colors hover:bg-pad active:translate-y-px"
              >
                <span className="text-sm">{progression.name}</span>
                <span className="text-xs text-ink-3">
                  {progression.degrees.map((d) => chords[d]!.name).join('  ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PanelSection>
    </>
  )
}

function ChordRow(props: { chord: KeyChord; track: Track; suggested: boolean }) {
  const { chord, track, suggested } = props
  const held = useRef<(() => void)[]>([])
  const press = () => {
    release()
    held.current = voiceChord(chord.root, chord.intervals, [], chordCentre(track)).map((pitch) =>
      pressTrack(track.id, { pitch, velocity: DEFAULT_VELOCITY }),
    )
  }
  const release = () => {
    for (const stop of held.current) stop()
    held.current = []
  }
  return (
    <li
      data-suggested={suggested || undefined}
      className={cx(
        'flex h-9 items-center rounded-md bg-raised pr-1 transition-colors hover:bg-pad',
        suggested && 'shadow-[inset_3px_0_0_var(--accent)]',
      )}
    >
      <button
        type="button"
        aria-label={`${chord.name}, ${chord.numeral}${suggested ? ', follows well' : ''}`}
        data-hint={`Hold to listen to ${chord.name}. Double-click writes it at the cursor`}
        onPointerDown={press}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.repeat) press()
        }}
        onKeyUp={release}
        onBlur={release}
        onDoubleClick={() => insertChord(chord)}
        className="flex h-full min-w-0 flex-1 touch-none items-center gap-3 rounded-md pl-3 text-left -outline-offset-2"
      >
        <span className="w-14 text-base font-medium">{chord.name}</span>
        <span className="text-sm text-ink-3">{chord.numeral}</span>
      </button>
      <IconButton
        label={`Write ${chord.name}`}
        hint={`Write ${chord.name} at the cursor`}
        className="size-7!"
        onClick={() => insertChord(chord)}
      >
        <CornerDownLeft size={14} strokeWidth={1.75} />
      </IconButton>
    </li>
  )
}
