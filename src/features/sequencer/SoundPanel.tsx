import { ChevronLeft, ChevronRight } from 'lucide-react'
import { assignSound } from '../../app/actions'
import { engine } from '../../app/services'
import { updateChannel, updateInstrument } from '../../core/commands'
import { formatDb } from '../../core/gain'
import { GAIN_MAX_DB, type Instrument, type Track } from '../../core/schema'
import { findSound, neighbourSound } from '../../library/catalog'
import { peaksOf } from '../../library/peaks'
import { edit } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { Knob } from '../../ui/Knob'
import { Waveform } from '../../ui/Waveform'
import { HEAD_WIDTH } from './geometry'

const formatPan = (pan: number) =>
  Math.abs(pan) < 0.01 ? 'Centre' : `${Math.round(Math.abs(pan) * 100)} ${pan < 0 ? 'L' : 'R'}`
const formatTune = (semitones: number) => `${semitones > 0 ? '+' : ''}${semitones} st`
const formatLength = (length: number) => `${Math.round(length * 100)} %`

/** The sound of a track and how it is played. Sits below the track heads. */
export function SoundPanel({ track }: { track: Track }) {
  const sound = findSound(track.instrument.soundId)

  const setInstrument = (label: string, patch: Partial<Omit<Instrument, 'type'>>, gesture: string) =>
    edit(label, (p) => updateInstrument(p, track.id, patch), gesture)
  const setChannel = (label: string, patch: Partial<Track['channel']>, gesture: string) =>
    edit(label, (p) => updateChannel(p, track.id, patch), gesture)

  const stepSound = (direction: 1 | -1) => {
    const next = sound && neighbourSound(sound.id, direction)
    if (!next) return
    assignSound(track.id, next)
    if (engine.getState().status !== 'playing') void engine.audition(next.id)
  }

  return (
    <div
      className="sticky left-0 z-10 flex shrink-0 flex-col gap-2 border-r border-line bg-panel px-3 py-2.5"
      style={{ width: HEAD_WIDTH }}
    >
      <div className="flex items-center gap-1">
        <IconButton
          label="Previous sound"
          hint="Previous sound in this category"
          className="size-7!"
          onClick={() => stepSound(-1)}
        >
          <ChevronLeft size={16} strokeWidth={1.75} />
        </IconButton>
        <button
          type="button"
          data-hint={sound ? `${sound.category}, ${sound.character}. Click to listen` : undefined}
          onClick={() => sound && void engine.audition(sound.id)}
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-sm bg-well px-2.5"
        >
          <span className="max-w-[60%] shrink-0 truncate text-sm font-medium">
            {sound?.name ?? 'Missing sound'}
          </span>
          {sound && (
            <Waveform
              peaks={peaksOf(sound)}
              length={track.instrument.length}
              className="h-7 min-w-0 flex-1 text-ink-3"
            />
          )}
        </button>
        <IconButton
          label="Next sound"
          hint="Next sound in this category"
          className="size-7!"
          onClick={() => stepSound(1)}
        >
          <ChevronRight size={16} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="flex justify-between px-1">
        <Knob
          label="Level"
          value={track.channel.gainDb}
          min={-36}
          max={GAIN_MAX_DB}
          step={0.5}
          defaultValue={0}
          format={formatDb}
          onChange={(gainDb, gesture) => setChannel('level', { gainDb }, gesture)}
        />
        <Knob
          label="Pan"
          value={track.channel.pan}
          min={-1}
          max={1}
          step={0.01}
          origin={0}
          defaultValue={0}
          format={formatPan}
          onChange={(pan, gesture) => setChannel('pan', { pan }, gesture)}
        />
        <Knob
          label="Tune"
          value={track.instrument.tune}
          min={-24}
          max={24}
          origin={0}
          defaultValue={0}
          format={formatTune}
          hint="Tune in semitones"
          onChange={(tune, gesture) => setInstrument('tune', { tune }, gesture)}
        />
        <Knob
          label="Length"
          value={track.instrument.length}
          min={0.02}
          max={1}
          step={0.01}
          defaultValue={1}
          format={formatLength}
          hint="How much of the sound plays before it fades"
          onChange={(length, gesture) => setInstrument('length', { length }, gesture)}
        />
      </div>
    </div>
  )
}
