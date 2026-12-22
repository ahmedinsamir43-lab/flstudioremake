import { Pencil, Star } from 'lucide-react'
import { memo } from 'react'
import { editSample } from '../../app/samples'
import type { Sound } from '../../library/catalog'
import { toggleFavourite } from '../../state/settingsStore'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { startSoundDrag } from './dragSound'

interface Props {
  sound: Sound
  current: boolean
  inUse: boolean
  favourite: boolean
  usable: boolean
  onListen: (sound: Sound) => void
  onUse: (sound: Sound) => void
}

const HOVER_ONLY = 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'

export const SoundRow = memo(function SoundRow(props: Props) {
  const { sound, current, inUse, favourite, usable, onListen, onUse } = props
  return (
    <li
      draggable={usable}
      onDragStart={(event) => startSoundDrag(event, sound)}
      className={cx(
        // Packs can have thousands of samples. Rows out of sight cost nothing this way.
        'group flex h-7 items-center rounded-md pr-1 pl-7 transition-colors [contain-intrinsic-size:auto_28px] [content-visibility:auto]',
        current ? 'bg-raised' : 'hover:bg-raised/60',
      )}
    >
      <button
        type="button"
        onClick={() => onListen(sound)}
        onDoubleClick={() => onUse(sound)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !event.shiftKey) return
          event.preventDefault()
          onUse(sound)
        }}
        data-hint={
          usable
            ? `${sound.name}: click to listen, double-click to use on the selected track, or drag it to any track`
            : `${sound.name}: click to listen`
        }
        className="flex h-full min-w-0 flex-1 items-center gap-2 text-left text-sm"
      >
        <span className={cx('max-w-full shrink-0 truncate', inUse && 'font-semibold')}>
          {sound.name}
        </span>
        <span className="truncate text-xs text-ink-3">{sound.character}</span>
      </button>
      {sound.group === 'own' && (
        <IconButton
          label={`Details of ${sound.name}`}
          onClick={() => editSample(sound.id)}
          className={cx('size-6!', HOVER_ONLY)}
        >
          <Pencil size={14} strokeWidth={1.75} />
        </IconButton>
      )}
      <IconButton
        label={favourite ? `Remove ${sound.name} from favourites` : `Add ${sound.name} to favourites`}
        aria-pressed={favourite}
        onClick={() => toggleFavourite(sound.id)}
        className={cx('size-6!', !favourite && HOVER_ONLY)}
      >
        <Star size={14} strokeWidth={1.75} fill={favourite ? 'currentColor' : 'none'} />
      </IconButton>
    </li>
  )
})
