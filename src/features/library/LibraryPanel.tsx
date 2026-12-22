import { AudioLines, ChevronRight, Search, Star, X } from 'lucide-react'
import { memo, useDeferredValue, useMemo, useState } from 'react'
import { addSoundAsTrack, assignSound } from '../../app/actions'
import { loadKit } from '../../app/kits'
import { engine } from '../../app/services'
import type { Kit } from '../../core/kits'
import { categories, findSound, GROUPS, searchSounds, type GroupId, type Sound } from '../../library/catalog'
import { peaksOf } from '../../library/peaks'
import { selectActiveTrack, useProject } from '../../state/projectStore'
import { toggleFavourite, useSettings } from '../../state/settingsStore'
import { Button, IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Waveform } from '../../ui/Waveform'
import { startSoundDrag } from './dragSound'
import { KitList } from './KitList'

const FAVOURITES = 'Favourites'
const KITS = 'Kits'

/**
 * The sound browser. Inside a project sounds can be put on tracks, on the start
 * screen it is for listening only.
 */
export const LibraryPanel = memo(function LibraryPanel() {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query.trim())
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['Kicks']))
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [kit, setKit] = useState<Kit | null>(null)
  const favourites = useSettings((s) => s.favourites)
  const track = useProject(selectActiveTrack)
  const hasProject = useProject((s) => s.project !== null)

  const results = useMemo(
    () => (deferredQuery ? searchSounds(deferredQuery) : null),
    [deferredQuery],
  )
  const favouriteSounds = favourites.flatMap((id) => findSound(id) ?? [])
  const current = currentId ? findSound(currentId) : undefined

  const listenToKit = (next: Kit) => {
    setKit(next)
    setCurrentId(null)
    const sounds = next.tracks.map((t) => t.instrument.soundId)
    void engine.auditionRow(sounds.slice(0, 7), 0.2)
  }
  const listen = (sound: Sound) => {
    setKit(null)
    setCurrentId(sound.id)
    void engine.audition(sound.id)
  }
  const use = (sound: Sound) => {
    if (track) assignSound(track.id, sound)
    else if (hasProject) addSoundAsTrack(sound)
  }
  const toggle = (category: string) => {
    const next = new Set(open)
    if (!next.delete(category)) next.add(category)
    setOpen(next)
  }

  const list = (sounds: readonly Sound[]) => (
    <ul>
      {sounds.map((sound) => (
        <SoundRow
          key={sound.id}
          sound={sound}
          current={sound.id === currentId}
          inUse={sound.id === track?.instrument.soundId}
          favourite={favourites.includes(sound.id)}
          usable={hasProject}
          onListen={listen}
          onUse={use}
        />
      ))}
    </ul>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative shrink-0 p-3">
        <Search
          size={16}
          strokeWidth={1.75}
          className="pointer-events-none absolute top-1/2 left-5.5 -translate-y-1/2 text-ink-3"
        />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
          placeholder="Search sounds"
          aria-label="Search sounds"
          data-hint="Search by name, type or character, like: soft kick"
          className="h-9 w-full rounded-md border border-line bg-raised pr-8 pl-8.5 text-sm transition-colors placeholder:text-ink-3 hover:border-line-strong"
        />
        {query && (
          <IconButton
            label="Clear search"
            onClick={() => setQuery('')}
            className="absolute! top-1/2 right-4 size-7! -translate-y-1/2"
          >
            <X size={14} strokeWidth={1.75} />
          </IconButton>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {results ? (
          results.length ? (
            list(results)
          ) : (
            <p className="px-2 py-6 text-sm text-ink-2">
              No sound matches “{deferredQuery}”. Try a type like snare or a character like soft
            </p>
          )
        ) : (
          <>
            {hasProject && (
              <Category name={KITS} open={open.has(KITS)} onToggle={toggle}>
                <KitList currentId={kit?.id ?? null} onListen={listenToKit} onUse={loadKit} />
              </Category>
            )}
            {favouriteSounds.length > 0 && (
              <Category
                name={FAVOURITES}
                count={favouriteSounds.length}
                open={open.has(FAVOURITES)}
                onToggle={toggle}
              >
                {list(favouriteSounds)}
              </Category>
            )}
            {(Object.keys(GROUPS) as GroupId[]).map((group) => (
              <section key={group} aria-label={GROUPS[group]}>
                <h3 className="px-2 pt-4 pb-1 text-sm text-ink-3">{GROUPS[group]}</h3>
                {categories
                  .filter((node) => node.group === group)
                  .map((node) => (
                    <Category
                      key={node.category}
                      name={node.category}
                      count={node.sounds.length}
                      open={open.has(node.category)}
                      onToggle={toggle}
                    >
                      {list(node.sounds)}
                    </Category>
                  ))}
              </section>
            ))}
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-line p-3">
        {kit && hasProject ? (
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
        ) : current ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium">{current.name}</span>
              <span className="truncate text-xs text-ink-3">{current.character}</span>
            </div>
            <button
              type="button"
              aria-label={`Play ${current.name}`}
              data-hint="Click to listen again"
              onClick={() => listen(current)}
              className="mt-2 block h-12 w-full rounded-sm bg-well px-2 py-1 text-ink-2"
            >
              <Waveform peaks={peaksOf(current)} className="size-full" />
            </button>
            {hasProject && (
              <div className="mt-2 flex gap-2">
                <Button
                  className="min-w-0 flex-1"
                  disabled={!track || track.instrument.soundId === current.id}
                  onClick={() => use(current)}
                  data-hint="Swap the sound of the selected track, the steps stay"
                >
                  <span className="truncate">Use on {track?.name ?? 'track'}</span>
                </Button>
                <Button onClick={() => addSoundAsTrack(current)} data-hint="Add this sound as a new track">
                  Add track
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="flex items-center gap-2.5 text-sm text-ink-3">
            <AudioLines size={16} strokeWidth={1.75} className="shrink-0" />
            {hasProject ? 'Click to listen, double-click to use' : 'Click a sound to listen'}
          </p>
        )}
      </div>
    </div>
  )
})

function Category(props: {
  name: string
  count?: number
  open: boolean
  onToggle: (name: string) => void
  children: React.ReactNode
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={props.open}
        onClick={() => props.onToggle(props.name)}
        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-ink -outline-offset-2 transition-colors hover:bg-raised"
      >
        <ChevronRight
          size={14}
          strokeWidth={1.75}
          className={cx('shrink-0 text-ink-3 transition-transform', props.open && 'rotate-90')}
        />
        <span className="flex-1">{props.name}</span>
        <span className="tabular text-xs text-ink-3">{props.count}</span>
      </button>
      {props.open && <div className="pb-1">{props.children}</div>}
    </div>
  )
}

interface SoundRowProps {
  sound: Sound
  current: boolean
  inUse: boolean
  favourite: boolean
  usable: boolean
  onListen: (sound: Sound) => void
  onUse: (sound: Sound) => void
}

const SoundRow = memo(function SoundRow(props: SoundRowProps) {
  const { sound, current, inUse, favourite, usable, onListen, onUse } = props
  return (
    <li
      draggable={usable}
      onDragStart={(event) => startSoundDrag(event, sound)}
      className={cx(
        'group flex h-8 items-center rounded-md pr-1 pl-8 transition-colors',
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
        <span className={cx('truncate', inUse && 'font-semibold')}>{sound.name}</span>
        <span className="truncate text-xs text-ink-3">{sound.character}</span>
      </button>
      <IconButton
        label={favourite ? `Remove ${sound.name} from favourites` : `Add ${sound.name} to favourites`}
        aria-pressed={favourite}
        onClick={() => toggleFavourite(sound.id)}
        className={cx(
          'size-6!',
          !favourite && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
      >
        <Star size={14} strokeWidth={1.75} fill={favourite ? 'currentColor' : 'none'} />
      </IconButton>
    </li>
  )
})
