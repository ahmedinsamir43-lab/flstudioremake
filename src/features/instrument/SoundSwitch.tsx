import { ChevronLeft, ChevronRight } from 'lucide-react'
import { assignSound } from '../../app/actions'
import { engine } from '../../app/services'
import type { Track } from '../../core/schema'
import { findSound, neighbourSound } from '../../library/catalog'
import { peaksOf } from '../../library/peaks'
import { IconButton } from '../../ui/Button'
import { Waveform } from '../../ui/Waveform'

/** The sound of a track, with its neighbours in the library one click away. */
export function SoundSwitch({ track }: { track: Track }) {
  const { instrument } = track
  const sound = findSound(instrument.soundId)
  const step = (direction: 1 | -1) => {
    const next = sound && neighbourSound(sound.id, direction)
    if (!next) return
    assignSound(track.id, next)
    if (engine.getState().status !== 'playing') void engine.audition(next.id)
  }
  return (
    <div className="flex items-center gap-1">
      <IconButton
        label="Previous sound"
        hint="Previous sound in this category"
        className="size-7!"
        onClick={() => step(-1)}
      >
        <ChevronLeft size={16} strokeWidth={1.75} />
      </IconButton>
      <button
        type="button"
        data-hint={sound ? `${sound.category}, ${sound.character}. Click to listen` : undefined}
        onClick={() => sound && void engine.audition(sound.id)}
        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-sm bg-well px-2.5"
      >
        <span className="max-w-[60%] shrink-0 truncate text-sm font-medium">
          {sound?.name ?? 'Missing sound'}
        </span>
        {sound && (
          <Waveform
            peaks={peaksOf(sound)}
            length={instrument.type === 'sampler' ? instrument.length : 1}
            className="h-6 min-w-0 flex-1 text-track"
          />
        )}
      </button>
      <IconButton
        label="Next sound"
        hint="Next sound in this category"
        className="size-7!"
        onClick={() => step(1)}
      >
        <ChevronRight size={16} strokeWidth={1.75} />
      </IconButton>
    </div>
  )
}
