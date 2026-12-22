import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { deleteKit, factoryKits, saveKit, useKits } from '../../app/kits'
import type { Kit } from '../../core/kits'
import { useProject } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'

interface Props {
  currentId: string | null
  onListen: (kit: Kit) => void
  onUse: (kit: Kit) => void
}

/** Kits of the user and of the templates. A kit is all sounds at once. */
export function KitList({ currentId, onListen, onUse }: Props) {
  const own = useKits((s) => s.kits)
  const row = (kit: Kit, isOwn: boolean) => (
    <li
      key={kit.id}
      className={cx(
        'group flex h-8 items-center rounded-md pr-1 pl-8 transition-colors',
        kit.id === currentId ? 'bg-raised' : 'hover:bg-raised/60',
      )}
    >
      <button
        type="button"
        aria-label={`${kit.name} kit`}
        data-hint={`${kit.name} kit: click to listen, double-click to put it on your tracks`}
        onClick={() => onListen(kit)}
        onDoubleClick={() => onUse(kit)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !event.shiftKey) return
          event.preventDefault()
          onUse(kit)
        }}
        className="flex h-full min-w-0 flex-1 items-center gap-2 text-left text-sm"
      >
        <span className="truncate">{kit.name}</span>
        {isOwn && <span className="shrink-0 text-xs text-ink-3">Yours</span>}
      </button>
      {isOwn && (
        <IconButton
          label={`Delete the kit ${kit.name}`}
          className="size-6! opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => void deleteKit(kit)}
        >
          <X size={14} strokeWidth={1.75} />
        </IconButton>
      )}
    </li>
  )
  return (
    <ul>
      <SaveKit />
      {own.map((kit) => row(kit, true))}
      {factoryKits.map((kit) => row(kit, false))}
    </ul>
  )
}

/** Turns into a name field when pressed. */
function SaveKit() {
  const suggestion = useProject((s) => s.project?.name ?? '')
  const [name, setName] = useState<string | null>(null)
  const finish = () => {
    if (name?.trim()) void saveKit(name)
    setName(null)
  }
  return (
    <li className="flex h-8 items-center pr-1 pl-2.5">
      {name === null ? (
        <button
          type="button"
          data-hint="Keep the sounds, levels and choke groups of all tracks for other beats"
          onClick={() => setName(suggestion)}
          className="flex h-full flex-1 items-center gap-2 rounded-md text-left text-sm text-ink-2 hover:text-ink"
        >
          <Plus size={14} strokeWidth={1.75} />
          Save these tracks as a kit
        </button>
      ) : (
        <input
          autoFocus
          aria-label="Name of the kit"
          value={name}
          maxLength={80}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => setName(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish()
            if (event.key === 'Escape') setName(null)
          }}
          className="h-7 w-full rounded-sm border border-line-strong bg-raised px-2 text-sm"
        />
      )}
    </li>
  )
}
