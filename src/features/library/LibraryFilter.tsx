import { useMemo } from 'react'
import { useLibrary } from '../../app/hooks'
import { keyLabel } from '../../core/music'
import { tagsOf, type SoundFilter } from '../../library/catalog'
import { useProject } from '../../state/projectStore'
import { cx } from '../../ui/cx'

/** More would be a wall. The rest can be searched for. */
const TAGS_SHOWN = 18

interface Props {
  filter: SoundFilter
  onChange: (filter: SoundFilter) => void
}

/** Narrows the library down by character, and samples by key and tempo. */
export function LibraryFilter({ filter, onChange }: Props) {
  const { sounds } = useLibrary()
  const key = useProject((s) => s.project?.key)
  const bpm = useProject((s) => s.project?.bpm)
  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const sound of sounds)
      for (const tag of tagsOf(sound)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    return [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TAGS_SHOWN)
      .map(([tag]) => tag)
      .sort((a, b) => a.localeCompare(b))
  }, [sounds])
  const hasKeys = sounds.some((sound) => sound.key)
  const hasTempos = sounds.some((sound) => sound.bpm)
  // A tag that was searched for stays visible while it is on.
  const shown = [...filter.tags.filter((tag) => !tags.includes(tag)), ...tags]
  return (
    <div role="group" aria-label="Filter" className="flex flex-wrap gap-1 px-2 pb-2">
      {key && hasKeys && (
        <Chip
          on={Boolean(filter.key)}
          hint={`Only samples in ${keyLabel(key)} or a key with the same notes`}
          onClick={() => onChange({ ...filter, key: filter.key ? null : key })}
        >
          Fits {keyLabel(key)}
        </Chip>
      )}
      {bpm && hasTempos && (
        <Chip
          on={Boolean(filter.bpm)}
          hint={`Only samples near ${bpm} BPM, or half or double of it`}
          onClick={() => onChange({ ...filter, bpm: filter.bpm ? null : bpm })}
        >
          Near {Math.round(bpm)} BPM
        </Chip>
      )}
      {shown.map((tag) => {
        const on = filter.tags.includes(tag)
        return (
          <Chip
            key={tag}
            on={on}
            hint={on ? `Stop filtering by ${tag}` : `Only sounds that are ${tag}`}
            onClick={() =>
              onChange({
                ...filter,
                tags: on ? filter.tags.filter((t) => t !== tag) : [...filter.tags, tag],
              })
            }
          >
            {tag}
          </Chip>
        )
      })}
    </div>
  )
}

interface ChipProps {
  on: boolean
  hint: string
  onClick: () => void
  children: React.ReactNode
}

const Chip = ({ on, hint, onClick, children }: ChipProps) => (
  <button
    type="button"
    aria-pressed={on}
    data-hint={hint}
    onClick={onClick}
    className={cx(
      'h-6 max-w-full truncate rounded-sm px-2 text-xs transition-colors',
      on ? 'bg-accent font-medium text-on-accent' : 'bg-well text-ink-2 hover:text-ink',
    )}
  >
    {children}
  </button>
)
