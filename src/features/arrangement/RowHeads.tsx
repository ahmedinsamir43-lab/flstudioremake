import { ChevronDown, ChevronRight, Ellipsis } from 'lucide-react'
import { memo, type PointerEvent } from 'react'
import { openInMixer } from '../../app/mixerActions'
import { selectedRowIds } from '../../app/songActions'
import {
  groupRows,
  joinGroup,
  leaveGroup,
  moveRow,
  removeRow,
  ungroup,
  updateGroup,
  updateRow,
} from '../../core/arrangement'
import type { Row, RowGroup } from '../../core/schema'
import { edit, useProject } from '../../state/projectStore'
import { setSong, useSong } from '../../state/songStore'
import { IconButton } from '../../ui/Button'
import { ColorChoice } from '../../ui/ColorChoice'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { trackStyle } from '../../ui/force'
import { Menu } from '../../ui/Menu'
import { lanesOf, rowAt, type GroupLane } from './layout'

const SLOP = 6
let dragCount = 0

/** Sorts rows by dragging a head. The whole drag is one undo step. */
function startRowDrag(event: PointerEvent<HTMLElement>, rowId: string): void {
  if (event.button !== 0 || event.pointerType === 'touch') return
  if ((event.target as Element).closest('button, input, [popover]')) return
  const list = event.currentTarget.closest('[data-heads]')
  if (!list) return
  const startY = event.clientY
  const key = `move-row-${++dragCount}`
  let moving = false
  // On the window, because React moves the pressed element in the DOM while it sorts.
  const onMove = (move: globalThis.PointerEvent) => {
    if (!moving && Math.abs(move.clientY - startY) < SLOP) return
    moving = true
    document.body.style.cursor = 'grabbing'
    const { project } = useProject.getState()
    if (!project) return
    const lanes = lanesOf(project.arrangement, useSong.getState().rowHeight)
    const target = rowAt(lanes, move.clientY - list.getBoundingClientRect().top)
    if (target) edit('move row', (p) => moveRow(p, rowId, target.index), key)
  }
  const end = () => {
    document.body.style.cursor = ''
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
  }
  addEventListener('pointermove', onMove)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}

interface SwitchesProps {
  name: string
  mute: boolean
  solo: boolean
  silent: boolean
  onChange: (patch: { mute: boolean } | { solo: boolean }) => void
}

const Lamp = ({ name, mute, silent, onChange }: SwitchesProps) => (
  <button
    type="button"
    aria-label={`Mute ${name}`}
    aria-pressed={mute}
    data-hint={mute ? `${name} is muted. Click to switch it on` : `${name} is on. Click to mute it`}
    onClick={() => onChange({ mute: !mute })}
    className="flex h-7 w-5 shrink-0 items-center justify-center"
  >
    <span className="lamp" data-lit={silent ? undefined : ''} />
  </button>
)

const Solo = ({ name, solo, onChange }: SwitchesProps) => (
  <button
    type="button"
    aria-label={`Solo ${name}`}
    aria-pressed={solo}
    data-hint={solo ? 'Only solo rows play. Click to hear all' : `Hear ${name} alone`}
    onClick={() => onChange({ solo: !solo })}
    className={cx(
      'size-6 shrink-0 rounded-sm text-xs font-medium transition-colors max-md:hidden',
      solo ? 'bg-accent text-on-accent' : 'text-ink-3 hover:bg-well hover:text-ink',
    )}
  >
    S
  </button>
)

const More = ({
  name,
  ...props
}: { name: string } & Parameters<Parameters<typeof Menu>[0]['trigger']>[0]) => (
  <IconButton
    label={`More for ${name}`}
    className="size-6! shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
    {...props}
  >
    <Ellipsis size={16} strokeWidth={1.75} />
  </IconButton>
)

interface RowHeadProps {
  row: Row
  group: RowGroup | null
  groups: readonly RowGroup[]
  index: number
  count: number
  top: number
  height: number
  selected: boolean
  silent: boolean
}

export const RowHead = memo(function RowHead(props: RowHeadProps) {
  const { row, group, groups, index, count, top, height, selected, silent } = props
  const { id, name, mute, solo, channelId } = row
  const switches: SwitchesProps = {
    name,
    mute,
    solo,
    silent,
    onChange: (patch) => edit('mute' in patch ? 'mute row' : 'solo row', (p) => updateRow(p, id, patch)),
  }
  return (
    <div
      data-row={name}
      className={cx(
        'group absolute flex items-center gap-1 border-r border-b border-line pr-2 pl-2 transition-colors',
        selected ? 'bg-bar' : 'bg-panel',
      )}
      style={{ top, height, width: 'var(--head)', ...trackStyle(group?.color ?? 'ash') }}
      onPointerDown={(event) => {
        setSong({ rowId: id })
        startRowDrag(event, id)
      }}
    >
      {group && <span className="absolute inset-y-0 left-0 w-1 bg-track" />}
      <Lamp {...switches} />
      <div
        className={cx(
          'flex h-full min-w-0 flex-1 cursor-grab items-center px-1',
          silent && 'opacity-55',
        )}
        data-hint={`${name}. Drag to move the row, double-click to rename. Any clip can lie on any row`}
      >
        <EditableText
          value={name}
          label="Row name"
          className="text-sm font-medium"
          onCommit={(next) => edit('row name', (p) => updateRow(p, id, { name: next }))}
        />
      </div>
      <Menu
        items={[
          // Only recordings go through the channel of a row. Patterns bring those of their tracks.
          ...(channelId
            ? [{ label: 'Open in the mixer', onSelect: () => openInMixer(channelId) }]
            : []),
          {
            label: 'Move up',
            disabled: index === 0,
            onSelect: () => edit('move row', (p) => moveRow(p, id, index - 1)),
          },
          {
            label: 'Move down',
            disabled: index === count - 1,
            onSelect: () => edit('move row', (p) => moveRow(p, id, index + 1)),
          },
          {
            label: 'New group',
            onSelect: () => {
              // The rows of the selected clips come along, if this is one of them.
              const chosen = selectedRowIds()
              const rowIds = chosen.includes(id) ? chosen : [id]
              edit('group rows', (p) => groupRows(p, rowIds)?.project ?? p)
            },
          },
          ...groups
            .filter((g) => g.id !== group?.id)
            .map((g) => ({
              label: `Move into ${g.name}`,
              onSelect: () => edit('group rows', (p) => joinGroup(p, id, g.id)),
            })),
          ...(group
            ? [
                {
                  label: `Take out of ${group.name}`,
                  onSelect: () => edit('leave group', (p) => leaveGroup(p, id)),
                },
              ]
            : []),
          {
            label: 'Delete row',
            danger: true,
            disabled: count < 2,
            onSelect: () => edit('delete row', (p) => removeRow(p, id)),
          },
        ]}
        trigger={(trigger) => <More name={name} {...trigger} />}
      />
      <Solo {...switches} />
    </div>
  )
})

interface GroupHeadProps {
  lane: GroupLane
  silent: boolean
}

export const GroupHead = memo(function GroupHead({ lane, silent }: GroupHeadProps) {
  const { group, rowIds, top, height } = lane
  const { id, name, color, folded, mute, solo } = group
  const patch = (label: string, next: Partial<RowGroup>) => edit(label, (p) => updateGroup(p, id, next))
  const switches: SwitchesProps = {
    name,
    mute,
    solo,
    silent,
    onChange: (next) => patch('mute' in next ? 'mute group' : 'solo group', next),
  }
  const Chevron = folded ? ChevronRight : ChevronDown
  return (
    <div
      data-group={name}
      className="group absolute flex items-center gap-1 border-r border-b border-line bg-well pr-2 pl-2"
      style={{ top, height, width: 'var(--head)', ...trackStyle(color) }}
    >
      <span className="absolute inset-y-0 left-0 w-1 bg-track" />
      <Lamp {...switches} />
      <button
        type="button"
        aria-label={folded ? `Unfold ${name}` : `Fold ${name}`}
        aria-expanded={!folded}
        data-hint={folded ? `Show the rows of ${name}` : `Fold ${name} up to one line`}
        onClick={() => patch('fold group', { folded: !folded })}
        className="flex size-5 shrink-0 items-center justify-center rounded-sm text-ink-2 hover:text-ink"
      >
        <Chevron size={15} strokeWidth={2} />
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <EditableText
          value={name}
          label="Group name"
          className="text-sm font-medium"
          onCommit={(next) => patch('group name', { name: next })}
        />
        {folded && <span className="tabular shrink-0 text-xs text-ink-3">{rowIds.size}</span>}
      </div>
      <Menu
        items={[{ label: 'Dissolve the group', onSelect: () => edit('ungroup', (p) => ungroup(p, id)) }]}
        footer={
          <ColorChoice
            label="Group colour"
            value={color}
            onChange={(next) => patch('group colour', { color: next })}
          />
        }
        trigger={(trigger) => <More name={name} {...trigger} />}
      />
      <Solo {...switches} />
    </div>
  )
})
