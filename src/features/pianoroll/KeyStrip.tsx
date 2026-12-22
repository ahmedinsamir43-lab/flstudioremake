import { ChevronDown, ChevronUp } from 'lucide-react'
import { useRef, type PointerEvent } from 'react'
import {
  lowestKey,
  OCTAVE_DOWN,
  OCTAVE_UP,
  PIANO_KEYS,
  pitchOfKey,
  pressLetter,
  setWriting,
  shiftOctave,
  useKeyLabels,
} from '../../app/keyboard'
import { usePhone } from '../../app/hooks'
import { useHeld } from '../../app/playing'
import { noteLengths } from '../../app/rollActions'
import { ACCENT_VELOCITY, DEFAULT_VELOCITY } from '../../core/commands'
import { isInKey, pitchLabel } from '../../core/music'
import type { Project, Track } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { setRoll, useRoll } from '../../state/rollStore'
import { updateSettings, useSettings } from '../../state/settingsStore'
import { setView, useView } from '../../state/viewStore'
import { Button, IconButton } from '../../ui/Button'
import { Segmented, Select } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { isBlack } from './paint'

const ICON = { size: 16, strokeWidth: 1.75 } as const
/** An octave with its upper C. Fingers need wider keys than a mouse. */
const FOR_FINGERS = 13

/**
 * The letters of the computer keyboard as the piano they are, below the notes.
 * Also something to tap on a phone, where there are no letters.
 */
export function KeyStrip({ project, track }: { project: Project; track: Track }) {
  const writing = useSettings((s) => s.stepInput)
  const octave = useRoll((s) => s.octave)
  const noteLength = useRoll((s) => s.noteLength)
  const labels = useKeyLabels()
  const lengths = noteLengths(project.timeSignature)
  const isDrawn = !lengths.some(([ticks]) => ticks === noteLength)
  return (
    <section
      aria-label="Keyboard"
      className="flex shrink-0 items-stretch gap-3 border-t border-line-strong bg-panel px-2 py-1.5 max-md:flex-col max-md:gap-1.5"
    >
      <div className="flex shrink-0 items-center gap-3 md:w-58 md:flex-col md:items-stretch md:justify-between md:gap-1">
        <Segmented<'play' | 'write'>
          label="What the keys do"
          value={writing ? 'write' : 'play'}
          onChange={(mode) => setWriting(mode === 'write')}
          options={[
            { value: 'play', label: 'Play', hint: 'The keys only play, to try something out (I)' },
            {
              value: 'write',
              label: 'Write',
              hint: 'Every key also writes its note at the cursor and moves on. Keys pressed together make a chord (I)',
            },
          ]}
        />
        <div className="flex items-center gap-1.5">
          <Select
            label="Length of new notes"
            compact
            className="w-22"
            data-hint="Length of new notes. Shift and the left or right arrow change it too"
            value={noteLength}
            onChange={(event) => setRoll({ noteLength: Number(event.target.value) })}
          >
            {isDrawn && <option value={noteLength}>As drawn</option>}
            {lengths.map(([ticks, label]) => (
              <option key={ticks} value={ticks}>
                {label}
              </option>
            ))}
          </Select>
          <span className="flex-1" />
          <IconButton
            label="Keys one octave down"
            hint={`One octave down (${labels[OCTAVE_DOWN]})`}
            onClick={() => shiftOctave(-1)}
          >
            <ChevronDown {...ICON} />
          </IconButton>
          <span className="tabular w-7 text-center text-sm text-ink-2" data-lowest-key>
            {pitchLabel(lowestKey(track.instrument.soundId, octave), project.key)}
          </span>
          <IconButton
            label="Keys one octave up"
            hint={`One octave up (${labels[OCTAVE_UP]})`}
            onClick={() => shiftOctave(1)}
          >
            <ChevronUp {...ICON} />
          </IconButton>
        </div>
      </div>
      <Piano project={project} track={track} />
      <div className="flex w-32 shrink-0 flex-col justify-between max-md:hidden">
        <Button
          className="h-8!"
          data-hint="Every key of the keyboard and what it does (?)"
          onClick={() => setView({ shortcuts: true })}
        >
          All shortcuts
        </Button>
        <Button
          variant="quiet"
          className="h-8!"
          data-hint="Hide the keys. The letters are free for other shortcuts then (N)"
          onClick={() => updateSettings({ keyStrip: false })}
        >
          Hide keys
        </Button>
      </div>
    </section>
  )
}

function Piano({ project, track }: { project: Project; track: Track }) {
  const labels = useKeyLabels()
  const octave = useRoll((s) => s.octave)
  const inKey = useView((s) => s.inKey)
  const held = useHeld((s) => s.keys)
  const pitched = findSound(track.instrument.soundId)?.pitched ?? false
  const low = lowestKey(track.instrument.soundId, octave)
  const isPhone = usePhone()
  const steps = PIANO_KEYS.slice(0, isPhone ? FOR_FINGERS : undefined).map((_, step) => step)
  const white = steps.filter((step) => !isBlack(step))
  const lit = new Set(held.filter((k) => k.trackId === track.id).map((k) => k.pitch))

  const key = (step: number) => {
    const pitch = low + step
    const plays = pitched && inKey ? pitchOfKey(step) : pitch
    return {
      step,
      letter: labels[PIANO_KEYS[step]!] ?? '',
      name: pitchLabel(pitch, project.key),
      // A key outside the song's key plays its neighbour, so it steps back.
      dim: pitched && inKey && !isInKey(pitch, project.key),
      lit: lit.has(pitch) && plays === pitch,
    }
  }
  return (
    <div
      role="group"
      aria-label="Piano keys"
      className="relative flex h-17 min-w-0 flex-1 touch-none max-md:h-26 max-md:flex-none overflow-hidden rounded-sm border border-line-strong select-none"
    >
      {white.map((step) => (
        <PianoKey key={step} {...key(step)} className="flex-1 border-r border-black/25 last:border-r-0" />
      ))}
      {steps.filter(isBlack).map((step) => (
        <PianoKey
          key={step}
          {...key(step)}
          black
          className="absolute top-0 h-[58%] -translate-x-1/2 rounded-b-sm"
          style={{
            width: `${64 / white.length}%`,
            left: `${(white.filter((w) => w < step).length / white.length) * 100}%`,
          }}
        />
      ))}
    </div>
  )
}

interface KeyProps {
  step: number
  letter: string
  name: string
  dim: boolean
  lit: boolean
  black?: boolean
  className: string
  style?: React.CSSProperties
}

function PianoKey({ step, letter, name, dim, lit, black, className, style }: KeyProps) {
  const release = useRef<(() => void) | null>(null)
  const letGo = () => {
    release.current?.()
    release.current = null
  }
  const press = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    // Keeps the focus with the notes, so the letters and arrows go on working.
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    letGo()
    // Further down the key is louder, like further in on a real one.
    const { top, height } = event.currentTarget.getBoundingClientRect()
    const depth = (event.clientY - top) / height
    release.current = pressLetter(
      step,
      depth > 0.85 ? ACCENT_VELOCITY : DEFAULT_VELOCITY,
      event.timeStamp,
    )
  }
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`${name}, key ${letter}`}
      data-hint={
        dim
          ? `${name} is not in the key of the song. This key plays the closest note that is`
          : `${name}: press ${letter} on your keyboard, or click here`
      }
      onPointerDown={press}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onClick={(event) => {
        // Without a pointer, from a screen reader for example.
        if (event.detail === 0) pressLetter(step, DEFAULT_VELOCITY)?.()
      }}
      style={style}
      className={cx(
        'flex flex-col items-center justify-end gap-0.5 pb-1 text-xs leading-none',
        lit
          ? 'bg-track text-on-track'
          : black
            ? 'bg-[#1b2329] text-[#eef2f4]'
            : 'bg-[#eef2f4] text-[#11171b]',
        className,
      )}
    >
      <span className={cx('text-sm font-semibold', dim && !lit && 'opacity-40')}>{letter}</span>
      {!black && (
        <span className={cx('tabular', !lit && 'text-[#5a6973]', dim && !lit && 'opacity-60')}>{name}</span>
      )}
    </button>
  )
}
