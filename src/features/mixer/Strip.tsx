import { Ellipsis, Plus } from 'lucide-react'
import { automate } from '../../app/automation'
import { memo } from 'react'
import { deleteChannel, newChannel } from '../../app/mixerActions'
import { EFFECT_INFO, type Effect } from '../../core/effects'
import { formatDb } from '../../core/gain'
import {
  enableEffect,
  MASTER,
  routeChannel,
  SEND_START_DB,
  setSend,
  updateMaster,
  updateMixerChannel,
} from '../../core/mixer'
import { GAIN_MAX_DB, GAIN_MIN_DB, type MixerChannel, type TrackColor } from '../../core/schema'
import { selectChannel, setMixer } from '../../state/mixerStore'
import { edit } from '../../state/projectStore'
import { IconButton } from '../../ui/Button'
import { ColorChoice } from '../../ui/ColorChoice'
import { Select } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { EditableText } from '../../ui/EditableText'
import { trackStyle } from '../../ui/force'
import { Knob } from '../../ui/Knob'
import { Menu } from '../../ui/Menu'
import { formatPan } from '../instrument/knobs'
import { AddEffect } from './AddEffect'
import { LevelColumn } from './LevelColumn'
import { useAutomatable } from './useAutomatable'

/** A channel as others see it. */
export interface Peer {
  id: string
  name: string
  color: TrackColor
}

interface SlotsProps {
  channelId: string
  name: string
  effects: readonly Effect[]
  /** The effect whose knobs are out, if it is one of these. */
  openId: string | null
}

/** The effects of a channel from top to bottom, in the order in which the sound takes them. */
function Slots({ channelId, name, effects, openId }: SlotsProps) {
  return (
    <div className="flex min-h-22 flex-1 flex-col gap-px overflow-y-auto bg-well p-1 [scrollbar-width:none]">
      {effects.map((effect) => {
        const { label } = EFFECT_INFO[effect.type]
        const { id, enabled } = effect
        return (
          <div
            key={id}
            className={cx(
              'flex h-6 shrink-0 items-center rounded-xs',
              id === openId ? 'bg-raised' : 'bg-panel hover:bg-bar',
            )}
          >
            <button
              type="button"
              aria-label={`${label} on ${name}`}
              aria-pressed={enabled}
              data-hint={enabled ? `${label} is on. Click to go past it` : `${label} is off. Click to switch it on`}
              onClick={() => edit('effect', (p) => enableEffect(p, channelId, id, !enabled))}
              className="flex h-full w-4.5 shrink-0 items-center justify-center"
            >
              <span className="lamp h-3! w-1.5!" data-lit={enabled ? '' : undefined} />
            </button>
            <button
              type="button"
              aria-label={`Open ${label} of ${name}`}
              data-hint={`${EFFECT_INFO[effect.type].hint}. Click to see its knobs`}
              onClick={() => {
                selectChannel(channelId)
                setMixer({ effectId: id, rack: true })
              }}
              className={cx('h-full min-w-0 flex-1 truncate text-left text-xs', enabled ? 'text-ink' : 'text-ink-3')}
            >
              {label}
            </button>
          </div>
        )
      })}
      <AddEffect
        channelId={channelId}
        trigger={(props) => (
          <button
            type="button"
            aria-label={`Add an effect to ${name}`}
            data-hint={`Add an effect to ${name}`}
            className="flex h-6 w-[88px] shrink-0 items-center justify-center rounded-xs text-ink-3 transition-colors hover:bg-panel hover:text-ink"
            {...props}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        )}
      />
    </div>
  )
}

const frame = (isSelected: boolean) =>
  cx(
    'group flex w-25 shrink-0 flex-col border-r border-line transition-colors',
    isSelected ? 'bg-raised' : 'bg-panel',
  )

/** Height of one send. Strips without sends leave the same space, so all faders stand in a row. */
const SEND_HEIGHT = 28

interface StripProps {
  channel: MixerChannel
  name: string
  color: TrackColor
  /** The colour of the group it flows into. */
  groupColor: TrackColor | null
  /** Muted, or silenced by the solo of another channel. */
  silent: boolean
  selected: boolean
  openId: string | null
  returns: readonly Peer[]
  /** Groups it could flow into. */
  groups: readonly Peer[]
  /** Rows of the arrangement in it, that could have a channel of their own. */
  removable: boolean
}

const isSamePeer = (a: Peer, b: Peer | undefined) =>
  b !== undefined && a.id === b.id && a.name === b.name && a.color === b.color
const isSame = (a: unknown, b: unknown) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => isSamePeer(v, b[i])))

/** Compares the lists by what is in them. A fader that moves draws one strip and not all of them. */
const isSameStrip = (before: StripProps, after: StripProps) =>
  (Object.keys(after) as (keyof StripProps)[]).every((key) => isSame(before[key], after[key]))

export const Strip = memo(function Strip(props: StripProps) {
  const { channel, name, color, groupColor, silent, selected, openId, returns, groups, removable } = props
  const { id, kind, mute, solo, sends, effects } = channel
  const automatable = useAutomatable(id)
  const volume = automatable(null, 'gainDb')
  const pan = automatable(null, 'pan')
  const patch = (label: string, next: Parameters<typeof updateMixerChannel>[2], key?: string) =>
    edit(label, (p) => updateMixerChannel(p, id, next), key)

  return (
    <section
      aria-label={`${name}, ${kind}`}
      data-channel={id}
      data-kind={kind}
      style={trackStyle(color)}
      className={frame(selected)}
      onPointerDown={() => selectChannel(id)}
    >
      <span
        className="h-1 shrink-0"
        style={groupColor ? { ...trackStyle(groupColor), background: 'var(--track)' } : undefined}
      />
      <div
        className={cx(
          'relative mx-1 flex h-7 shrink-0 items-center rounded-xs bg-track px-1.5 text-on-track',
          silent && 'opacity-55',
        )}
      >
        <EditableText
          value={name}
          label="Channel name"
          className="flex-1 text-sm leading-6 font-medium"
          onCommit={(next) => patch('channel name', { name: next })}
        />
        <Menu
          items={[
            ...(channel.name && kind === 'insert'
              ? [{ label: 'Name it like its track', onSelect: () => patch('channel name', { name: null }) }]
              : []),
            ...(kind === 'return'
              ? []
              : [{ label: 'Put it into a new group', onSelect: () => newChannel('group', id) }]),
            {
              label: 'Automate volume',
              hint: 'Gives the fader a curve in the arrangement',
              onSelect: () => automate({ channelId: id, effectId: null, param: 'gainDb' }),
            },
            {
              label: kind === 'insert' ? 'Remove unused channel' : `Remove ${kind}`,
              danger: true,
              disabled: !removable,
              onSelect: () => deleteChannel(id),
            },
          ]}
          footer={
            kind !== 'insert' && (
              <ColorChoice
                label="Channel colour"
                value={color}
                onChange={(next) => patch('channel colour', { color: next })}
              />
            )
          }
          trigger={(trigger) => (
            <IconButton
              label={`More for ${name}`}
              className="absolute! inset-y-0 right-0.5 my-auto size-6! bg-track text-on-track! opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
              {...trigger}
            >
              <Ellipsis size={16} strokeWidth={1.75} />
            </IconButton>
          )}
        />
      </div>
      <div className="mt-1 flex min-h-0 flex-1 flex-col">
        <Slots channelId={id} name={name} effects={effects} openId={openId} />
      </div>
      <div className="shrink-0 border-t border-line py-0.5" style={{ height: returns.length * SEND_HEIGHT + 5 }}>
        {kind !== 'return' &&
          returns.map((target) => {
            const gainDb = sends[target.id]
            const isOn = gainDb !== undefined
            const set = (next: number | null, key?: string) =>
              edit('send', (p) => setSend(p, id, target.id, next), key)
            return (
              <div
                key={target.id}
                className="flex items-center gap-1.5 px-2"
                style={{ height: SEND_HEIGHT, ...trackStyle(target.color) }}
              >
                <Knob
                  compact
                  size={22}
                  label={`${name} to ${target.name}`}
                  hint={`How much of ${name} goes to ${target.name}`}
                  value={gainDb ?? GAIN_MIN_DB}
                  min={GAIN_MIN_DB}
                  max={GAIN_MAX_DB}
                  step={0.5}
                  defaultValue={GAIN_MIN_DB}
                  format={formatDb}
                  {...automatable(null, target.id)}
                  onChange={set}
                />
                <button
                  type="button"
                  aria-pressed={isOn}
                  data-hint={
                    isOn ? `Stop sending to ${target.name}` : `Send a little to ${target.name}. The knob says how much`
                  }
                  onClick={() => set(isOn ? null : SEND_START_DB)}
                  className={cx(
                    'h-full min-w-0 flex-1 truncate text-left text-xs transition-colors hover:text-ink',
                    isOn ? 'text-ink' : 'text-ink-3',
                  )}
                >
                  {target.name}
                </button>
              </div>
            )
          })}
      </div>
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-t border-line px-2">
        <Knob
          compact
          size={26}
          label={`${name} pan`}
          hint="Left or right"
          value={channel.pan}
          min={-1}
          max={1}
          step={0.01}
          origin={0}
          defaultValue={0}
          format={formatPan}
          {...pan}
          onChange={(pan, key) => patch('pan', { pan }, key)}
        />
        <span className="tabular truncate text-xs text-ink-3">{formatPan(channel.pan)}</span>
      </div>
      <div className="flex shrink-0 gap-1 px-1.5">
        <button
          type="button"
          aria-label={`Mute ${name}`}
          aria-pressed={mute}
          data-hint={mute ? `${name} is muted. Click to switch it on` : `Mute ${name}, with everything it sends`}
          onClick={() => patch(mute ? 'unmute' : 'mute', { mute: !mute })}
          className={cx(
            'flex h-6 flex-1 items-center justify-center rounded-sm transition-colors',
            mute ? 'bg-well' : 'bg-bar hover:bg-well',
          )}
        >
          <span className="lamp h-3!" data-lit={silent ? undefined : ''} />
        </button>
        <button
          type="button"
          aria-label={`Solo ${name}`}
          aria-pressed={solo}
          data-hint={solo ? 'Only solo channels are heard. Click to hear all' : `Hear ${name} alone, with its effects`}
          onClick={() => patch(solo ? 'unsolo' : 'solo', { solo: !solo })}
          className={cx(
            'h-6 flex-1 rounded-sm text-xs font-medium transition-colors',
            solo ? 'bg-accent text-on-accent' : 'bg-bar text-ink-2 hover:bg-well hover:text-ink',
          )}
        >
          S
        </button>
      </div>
      <div className="flex min-h-0 flex-2 flex-col">
        <LevelColumn
          channelId={id}
          name={name}
          gainDb={channel.gainDb}
          {...volume}
          onChange={(gainDb, key) => patch('volume', { gainDb }, key)}
        />
      </div>
      <div className="shrink-0 px-1 pb-1">
        <Select
          compact
          label={`Output of ${name}`}
          data-hint={`Where ${name} flows into`}
          value={channel.output ?? MASTER}
          onChange={(event) => {
            const { value } = event.target
            if (value === 'new') newChannel('group', id)
            else edit('output', (p) => routeChannel(p, id, value === MASTER ? null : value))
          }}
          className="w-full [&>select]:h-7! [&>select]:pr-5! [&>select]:pl-2! [&>select]:text-xs! [&>svg]:right-1!"
        >
          <option value={MASTER}>Master</option>
          {groups.map((target) => (
            <option key={target.id} value={target.id}>
              {target.name}
            </option>
          ))}
          <option value="new">New group</option>
        </Select>
      </div>
    </section>
  )
}, isSameStrip)

interface MasterProps {
  gainDb: number
  effects: readonly Effect[]
  selected: boolean
  openId: string | null
  returnCount: number
}

export const MasterStrip = memo(function MasterStrip(props: MasterProps) {
  const { gainDb, effects, selected, openId, returnCount } = props
  const automatable = useAutomatable(MASTER)
  return (
    <section
      aria-label="Master"
      data-channel={MASTER}
      data-kind="master"
      style={trackStyle('ash')}
      className={cx(frame(selected), 'border-l border-line-strong')}
      onPointerDown={() => selectChannel(MASTER)}
    >
      <span className="h-1 shrink-0" />
      <div
        className="mx-1 flex h-7 shrink-0 items-center rounded-xs bg-ink px-1.5 text-sm font-medium text-ground"
        data-hint="Everything comes together here. Behind it a limiter keeps the speakers safe"
      >
        Master
      </div>
      <div className="mt-1 flex min-h-0 flex-1 flex-col">
        <Slots channelId={MASTER} name="Master" effects={effects} openId={openId} />
      </div>
      <div className="shrink-0 border-t border-line" style={{ height: returnCount * SEND_HEIGHT + 5 }} />
      <div className="h-16 shrink-0 border-t border-line" />
      <div className="flex min-h-0 flex-2 flex-col">
        <LevelColumn
          channelId={MASTER}
          name="Master"
          gainDb={gainDb}
          {...automatable(null, 'gainDb')}
          onChange={(next, key) => edit('master volume', (p) => updateMaster(p, { gainDb: next }), key)}
        />
      </div>
      <div className="h-8 shrink-0" />
    </section>
  )
})
