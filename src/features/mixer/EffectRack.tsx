import { Ellipsis, Plus, X } from 'lucide-react'
import type { PointerEvent } from 'react'
import { deleteEffect, duplicateEffect, sortEffect } from '../../app/mixerActions'
import { EFFECT_INFO, EFFECT_PRESETS, presetOf, type Effect } from '../../core/effects'
import {
  applyEffectPreset,
  channelColor,
  channelLabel,
  effectsOf,
  enableEffect,
  findChannel,
  sourcesOf,
} from '../../core/mixer'
import type { Project } from '../../core/schema'
import { setMixer, useMixer } from '../../state/mixerStore'
import { edit, useProject } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { Select } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { trackStyle } from '../../ui/force'
import { Menu } from '../../ui/Menu'
import { AddEffect } from './AddEffect'
import { EffectControls } from './EffectControls'
import { EffectPicture } from './EffectPicture'

const KINDS = { insert: 'Channel', group: 'Group', return: 'Return' } as const
const SLOP = 6
let dragCount = 0

/** Sorts effects by dragging a head up or down. The whole drag is one undo step. */
function startEffectDrag(event: PointerEvent<HTMLElement>, channelId: string, effectId: string): void {
  if (event.button !== 0 || event.pointerType === 'touch') return
  const list = event.currentTarget.closest('[data-rack]')
  if (!list) return
  const startY = event.clientY
  const key = `move-effect-${++dragCount}`
  let moving = false
  // On the window, because React moves the pressed element in the DOM while it sorts.
  const onMove = (move: globalThis.PointerEvent) => {
    if (!moving && Math.abs(move.clientY - startY) < SLOP) return
    moving = true
    document.body.style.cursor = 'grabbing'
    const { project } = useProject.getState()
    if (!project) return
    const heads = [...list.querySelectorAll<HTMLElement>('[data-effect]')]
    const from = effectsOf(project, channelId).findIndex((e) => e.id === effectId)
    // Past the head of the next one, not its knobs, or a tall neighbour would jump back and forth.
    const above = heads.filter((head) => head.getBoundingClientRect().top + 18 < move.clientY)
    const to = Math.max(0, above.length - 1)
    if (to !== from) sortEffect(channelId, effectId, to, key)
  }
  // The click at the end of a drag would fold the effect.
  const swallow = (click: MouseEvent) => {
    if (moving) click.stopPropagation()
  }
  const end = () => {
    document.body.style.cursor = ''
    addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => removeEventListener('click', swallow, { capture: true }))
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
  }
  addEventListener('pointermove', onMove)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}

/** The effects of one channel with everything that can be set. */
export function EffectRack({ project, channelId }: { project: Project; channelId: string }) {
  const chosen = useMixer((s) => s.effectId)
  const effects = effectsOf(project, channelId)
  const channel = findChannel(project, channelId)
  const name = channelLabel(project, channelId)
  const sources = sourcesOf(project, channelId)
  // One is always out, so there is something to see. Null means all were folded.
  const openId = chosen === 'none' ? null : (effects.find((e) => e.id === chosen) ?? effects[0])?.id

  return (
    <aside
      aria-label={`Effects of ${name}`}
      style={trackStyle(channel ? channelColor(project, channel) : 'ash')}
      className="flex w-84 shrink-0 flex-col border-l border-line-strong bg-panel max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20"
    >
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-3">
        <span className={cx('h-6 w-2 shrink-0 rounded-xs', channel ? 'bg-track' : 'bg-ink')} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm leading-[1.0625rem] font-medium">{name}</h2>
          <p className="truncate text-xs leading-[0.875rem] text-ink-3">
            {!channel
              ? 'Everything that is heard'
              : sources.length > 1
                ? sources.map((s) => s.name).join(', ')
                : KINDS[channel.kind]}
          </p>
        </div>
        <AddEffect
          channelId={channelId}
          trigger={(props) => (
            <Button className="h-8! px-2.5!" data-hint={`Add an effect to ${name}`} {...props}>
              <Plus size={16} strokeWidth={1.75} />
              Effect
            </Button>
          )}
        />
        <IconButton label="Close effects" className="md:hidden" onClick={() => setMixer({ rack: false })}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" data-rack>
        {effects.length === 0 && (
          <p className="px-6 pt-12 text-center text-sm text-ink-2">
            No effects yet. Add one while the beat plays and turn its knobs
          </p>
        )}
        {effects.map((effect, index) => (
          <Device
            key={effect.id}
            project={project}
            channelId={channelId}
            effect={effect}
            index={index}
            isLast={index === effects.length - 1}
            isOpen={effect.id === openId}
          />
        ))}
      </div>
    </aside>
  )
}

interface DeviceProps {
  project: Project
  channelId: string
  effect: Effect
  index: number
  isLast: boolean
  isOpen: boolean
}

function Device({ project, channelId, effect, index, isLast, isOpen }: DeviceProps) {
  const { id, type, enabled } = effect
  const { label, hint } = EFFECT_INFO[type]
  const preset = presetOf(effect)
  return (
    <section aria-label={label} data-effect={type} className="border-b border-line">
      <div
        className={cx('group flex h-9 items-center pr-1.5 pl-1.5', isOpen ? 'bg-bar' : 'hover:bg-bar')}
        onPointerDown={(event) => startEffectDrag(event, channelId, id)}
      >
        <button
          type="button"
          aria-label={`${label} on`}
          aria-pressed={enabled}
          data-hint={enabled ? `${label} is on. Click to go past it` : `${label} is off. Click to switch it on`}
          onClick={() => edit('effect', (p) => enableEffect(p, channelId, id, !enabled))}
          className="flex h-9 w-6 shrink-0 items-center justify-center"
        >
          <span className="lamp" data-lit={enabled ? '' : undefined} />
        </button>
        <button
          type="button"
          aria-label={label}
          aria-expanded={isOpen}
          data-hint={`${hint}. Click to ${isOpen ? 'fold it up' : 'see its knobs'}, drag to change the order`}
          onClick={() => setMixer({ effectId: isOpen ? 'none' : id })}
          className="flex h-full min-w-0 flex-1 items-center gap-2 text-left text-sm"
        >
          <span className={cx('font-medium', !enabled && 'text-ink-3')}>{label}</span>
          {!isOpen && <span className="truncate text-xs text-ink-3">{preset?.name}</span>}
        </button>
        <Menu
          align="end"
          items={[
            {
              label: 'Move up',
              disabled: index === 0,
              onSelect: () => sortEffect(channelId, id, index - 1),
            },
            { label: 'Move down', disabled: isLast, onSelect: () => sortEffect(channelId, id, index + 1) },
            { label: 'Duplicate', onSelect: () => duplicateEffect(channelId, effect, index) },
            { label: 'Remove', danger: true, onSelect: () => deleteEffect(channelId, effect) },
          ]}
          trigger={(props) => (
            <IconButton label={`More for ${label}`} className="size-7!" {...props}>
              <Ellipsis size={16} strokeWidth={1.75} />
            </IconButton>
          )}
        />
      </div>
      {isOpen && (
        <div className="flex flex-col gap-3 px-3 pt-2 pb-4">
          <Select
            compact
            label={`${label} preset`}
            data-hint="Settings to start from. Every knob can still be turned"
            value={preset?.name ?? ''}
            onChange={(event) => {
              const next = EFFECT_PRESETS[type].find((p) => p.name === event.target.value)
              if (next) edit('preset', (p) => applyEffectPreset(p, channelId, id, next), `preset-${id}`)
            }}
          >
            {!preset && <option value="">Presets</option>}
            {EFFECT_PRESETS[type].map(({ name }) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
          <div className={cx('transition-opacity', !enabled && 'opacity-45')}>
            <EffectPicture channelId={channelId} effect={effect} bpm={project.bpm} />
          </div>
          <EffectControls project={project} channelId={channelId} effect={effect} />
        </div>
      )}
    </section>
  )
}
