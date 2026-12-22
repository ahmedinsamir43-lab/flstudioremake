import { AudioLines } from 'lucide-react'
import { addSoundAsTrack } from '../../app/actions'
import { loadKit } from '../../app/kits'
import type { Kit } from '../../core/kits'
import { keyLabel, pitchLabel } from '../../core/music'
import type { Track } from '../../core/schema'
import { findSound, type Sound } from '../../library/catalog'
import { peaksOf } from '../../library/peaks'
import { Button } from '../../ui/Button'
import { Waveform } from '../../ui/Waveform'

interface Props {
  sound: Sound | undefined
  kit: Kit | null
  track: Track | undefined
  hasProject: boolean
  onListen: (sound: Sound) => void
  onUse: (sound: Sound) => void
}

const C_MAJOR = { root: 0, scale: 'major' } as const

/** What is known about a sample, in the order people look for it. */
function facts({ key, bpm, source, pitched }: Sound): string {
  if (source.kind !== 'stored') return ''
  return [
    `${source.seconds < 10 ? source.seconds.toFixed(2) : Math.round(source.seconds)} s`,
    pitched && `root ${pitchLabel(Math.round(source.root), key ?? C_MAJOR)}`,
    key && keyLabel(key),
    bpm && `${bpm} BPM`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** The foot of the library: the sound that was clicked last, and what to do with it. */
export function SoundPreview({ sound, kit, track, hasProject, onListen, onUse }: Props) {
  if (kit && hasProject) {
    return (
      <>
        <div className="truncate text-sm font-medium">{kit.name} kit</div>
        <p className="mt-0.5 truncate text-xs text-ink-3">
          {kit.tracks.map((t) => findSound(t.instrument.soundId)?.name ?? 'Missing').join(', ')}
        </p>
        <Button
          className="mt-2 w-full"
          onClick={() => loadKit(kit)}
          data-hint="Swap the sounds of all tracks, the steps stay"
        >
          Use on this beat
        </Button>
      </>
    )
  }
  if (!sound) {
    return (
      <p className="flex items-center gap-2.5 text-sm text-ink-3">
        <AudioLines size={16} strokeWidth={1.75} className="shrink-0" />
        {hasProject ? 'Double-click to use a sound' : 'Click a sound to listen'}
      </p>
    )
  }
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-sm font-medium">{sound.name}</span>
        <span className="truncate text-xs text-ink-3">{sound.character}</span>
      </div>
      {sound.source.kind === 'stored' && (
        <p className="tabular mt-0.5 truncate text-xs text-ink-3">{facts(sound)}</p>
      )}
      <button
        type="button"
        aria-label={`Play ${sound.name}`}
        data-hint="Click to listen again"
        onClick={() => onListen(sound)}
        className="mt-2 block h-12 w-full rounded-sm bg-well px-2 py-1 text-ink-2"
      >
        <Waveform peaks={peaksOf(sound)} className="size-full" />
      </button>
      {hasProject && (
        <div className="mt-2 flex gap-2">
          <Button
            className="min-w-0 flex-1"
            disabled={!track || track.instrument.soundId === sound.id}
            onClick={() => onUse(sound)}
            data-hint="Swap the sound of the selected track, the steps stay"
          >
            <span className="truncate">Use on {track?.name ?? 'track'}</span>
          </Button>
          <Button onClick={() => addSoundAsTrack(sound)} data-hint="Add this sound as a new track">
            Add track
          </Button>
        </div>
      )}
    </>
  )
}
