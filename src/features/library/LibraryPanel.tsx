import { ChevronRight, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { memo, useDeferredValue, useMemo, useState } from 'react'
import { addSoundAsTrack, assignSound } from '../../app/actions'
import { useLibrary } from '../../app/hooks'
import { importSamples, pickSamples } from '../../app/importSamples'
import { loadKit } from '../../app/kits'
import { useSamples } from '../../app/samples'
import { engine } from '../../app/services'
import type { Kit } from '../../core/kits'
import type { TrackColor } from '../../core/schema'
import {
  findSound,
  GROUPS,
  searchSounds,
  type GroupId,
  type Sound,
  type SoundFilter,
} from '../../library/catalog'
import { selectActiveTrack, useProject } from '../../state/projectStore'
import { useSettings } from '../../state/settingsStore'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { trackStyle } from '../../ui/force'
import { useFileDrop } from './dragSound'
import { KitList } from './KitList'
import { LibraryFilter } from './LibraryFilter'
import { SoundPreview } from './SoundPreview'
import { SoundRow } from './SoundRow'

const FAVOURITES = 'Favourites'
const KITS = 'Kits'
const NO_FILTER: SoundFilter = { tags: [] }

/**
 * The sound browser. Inside a project sounds can be put on tracks, on the start
 * screen it is for listening only.
 */
export const LibraryPanel = memo(function LibraryPanel() {
  const library = useLibrary()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SoundFilter | null>(null)
  const deferredQuery = useDeferredValue(query.trim())
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['drums/Kicks']))
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [kit, setKit] = useState<Kit | null>(null)
  const favourites = useSettings((s) => s.favourites)
  const track = useProject(selectActiveTrack)
  const hasProject = useProject((s) => s.project !== null)

  const drop = useFileDrop((files) => void importSamples(files))

  const isFiltered = Boolean(filter && (filter.tags.length || filter.key || filter.bpm))
  const results = useMemo(
    () => (deferredQuery || isFiltered ? searchSounds(deferredQuery, filter ?? NO_FILTER) : null),
    // The library is not an argument, but what is found changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deferredQuery, filter, isFiltered, library],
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
  const toggle = (id: string) => {
    const next = new Set(open)
    if (!next.delete(id)) next.add(id)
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
    <div className="relative flex h-full min-h-0 flex-col" {...drop.handlers}>
      {drop.over && (
        <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-accent px-6 text-center text-sm text-on-accent">
          Drop audio files or folders to add them to your samples
        </p>
      )}
      <div className="flex shrink-0 items-center gap-1 p-2">
        <div className="relative min-w-0 flex-1">
          <Search
            size={16}
            strokeWidth={1.75}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3"
          />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
            placeholder="Search sounds"
            aria-label="Search sounds"
            data-hint="Search by name, type or character, like: soft kick"
            className="h-8 w-full rounded-md border border-line bg-well pr-8 pl-8 text-sm transition-colors placeholder:text-ink-3 hover:border-line-strong"
          />
          {query && (
            <IconButton
              label="Clear search"
              onClick={() => setQuery('')}
              className="absolute! top-1/2 right-1 size-6! -translate-y-1/2"
            >
              <X size={14} strokeWidth={1.75} />
            </IconButton>
          )}
        </div>
        <IconButton
          label="Filter sounds"
          hint="Filter by character, key and tempo"
          pressed={filter !== null}
          onClick={() => setFilter(filter ? null : NO_FILTER)}
        >
          <SlidersHorizontal size={16} strokeWidth={1.75} />
        </IconButton>
        <IconButton
          label="Add samples"
          hint="Add audio files of your own. You can also drop files or whole folders here"
          onClick={() => pickSamples()}
        >
          <Plus size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
      {filter && <LibraryFilter filter={filter} onChange={setFilter} />}
      <ImportProgress />

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {results ? (
          results.length ? (
            list(results)
          ) : (
            <p className="px-2 py-6 text-sm text-ink-2">
              {deferredQuery
                ? `No sound matches “${deferredQuery}”. Try a type like snare or a character like soft`
                : 'No sound fits these filters'}
            </p>
          )
        ) : (
          <>
            {hasProject && (
              <Category name={KITS} open={open.has(KITS)} onToggle={() => toggle(KITS)}>
                <KitList currentId={kit?.id ?? null} onListen={listenToKit} onUse={loadKit} />
              </Category>
            )}
            {favouriteSounds.length > 0 && (
              <Category
                name={FAVOURITES}
                count={favouriteSounds.length}
                open={open.has(FAVOURITES)}
                onToggle={() => toggle(FAVOURITES)}
              >
                {list(favouriteSounds)}
              </Category>
            )}
            {(Object.keys(GROUPS) as GroupId[]).map((group) => (
              <section key={group} aria-label={GROUPS[group]}>
                <h3 className="px-2 pt-3 pb-1 text-xs text-ink-3">{GROUPS[group]}</h3>
                {group === 'own' && !library.categories.some((node) => node.group === 'own') && (
                  <button
                    type="button"
                    onClick={() => pickSamples()}
                    className="block w-full rounded-md px-2 py-1 text-left text-sm text-ink-2 transition-colors hover:bg-raised hover:text-ink"
                  >
                    Drop audio files or folders here, or click to choose them
                  </button>
                )}
                {library.categories
                  .filter((node) => node.group === group)
                  .map((node) => (
                    <Category
                      key={node.category}
                      name={node.category}
                      color={node.sounds[0]?.color}
                      count={node.sounds.length}
                      open={open.has(`${group}/${node.category}`)}
                      onToggle={() => toggle(`${group}/${node.category}`)}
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
        <SoundPreview
          sound={current}
          kit={kit}
          track={track}
          hasProject={hasProject}
          onListen={listen}
          onUse={use}
        />
      </div>
    </div>
  )
})

function ImportProgress() {
  const progress = useSamples((s) => s.progress)
  if (!progress) return null
  const { done, total } = progress
  return (
    <div role="status" className="px-2 pb-2 text-xs text-ink-2">
      Reading {total === 1 ? 'a sample' : `${done} of ${total} samples`}
      <span className="mt-1 block h-1 overflow-hidden rounded-xs bg-well">
        <span
          className="block h-full origin-left bg-accent transition-transform"
          style={{ transform: `scaleX(${total ? done / total : 0})` }}
        />
      </span>
    </div>
  )
}

function Category(props: {
  name: string
  count?: number
  /** Colour that tracks with these sounds get. */
  color?: TrackColor
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={props.open}
        onClick={props.onToggle}
        className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-ink -outline-offset-2 transition-colors hover:bg-raised"
      >
        <ChevronRight
          size={14}
          strokeWidth={1.75}
          className={cx('shrink-0 text-ink-3 transition-transform', props.open && 'rotate-90')}
        />
        {props.color && (
          <span className="h-3 w-1 shrink-0 rounded-[1px] bg-track" style={trackStyle(props.color)} />
        )}
        <span className="flex-1">{props.name}</span>
        <span className="tabular text-xs text-ink-3">{props.count}</span>
      </button>
      {props.open && <div className="pb-1">{props.children}</div>}
    </div>
  )
}
