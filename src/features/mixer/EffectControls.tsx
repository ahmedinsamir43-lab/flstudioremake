import { canFollow } from '../../core/automation'
import { DELAY_LENGTHS, specsOf, type Effect, type ParamSpec } from '../../core/effects'
import { canDuck, channelLabel, setEffectKey, setEffectParams, stripOrder } from '../../core/mixer'
import type { Project } from '../../core/schema'
import { setMixer, useMixer } from '../../state/mixerStore'
import { edit } from '../../state/projectStore'
import { Segmented, Select } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { Knob } from '../../ui/Knob'
import { Knobs, Toggle } from '../instrument/Toggle'
import { EQ_LABELS, EQ_PARAMS } from './bands'
import { formatParam } from './format'
import { useAutomatable } from './useAutomatable'

interface Props {
  project: Project
  channelId: string
  effect: Effect
}

/** Everything that can be set on an effect. Which knobs there are is said in core/effects.ts. */
export function EffectControls({ project, channelId, effect }: Props) {
  if (effect.type === 'eq') return <EqControls channelId={channelId} effect={effect} />
  const params = effect.params as Record<string, number>
  const isHidden = (name: string) =>
    // The free time does nothing while the echoes follow the tempo.
    effect.type === 'delay' && name === 'free' && params.time !== DELAY_LENGTHS.length - 1
  const specs = Object.entries(specsOf(effect.type)).filter(([name]) => !isHidden(name))
  const props = { channelId, effect }
  return (
    <>
      {effect.type === 'compressor' && <KeyChoice project={project} channelId={channelId} effect={effect} />}
      {specs.map(
        ([name, spec]) =>
          spec.unit === 'choice' && <Choice key={name} name={name} spec={spec} value={params[name]!} {...props} />,
      )}
      <Knobs>
        {specs.map(
          ([name, spec]) => spec.unit !== 'choice' && <Param key={name} name={name} spec={spec} {...props} />,
        )}
      </Knobs>
    </>
  )
}

interface ParamProps {
  channelId: string
  effect: Effect
  name: string
  spec: ParamSpec
  /** Shorter, where the surroundings say the rest. */
  label?: string
}

const set = (channelId: string, effect: Effect, name: string, label: string, value: number, key?: string) =>
  edit(
    label.toLowerCase(),
    (p) => setEffectParams(p, channelId, effect.id, { [name]: value }),
    key && `${key}-${effect.id}-${name}`,
  )

function Param({ channelId, effect, name, spec, label = spec.label }: ParamProps) {
  const value = (effect.params as Record<string, number>)[name]!
  const automatable = useAutomatable(channelId)
  if (spec.unit === 'switch') {
    return (
      <Toggle
        label={label}
        hint={spec.hint}
        on={value === 1}
        onChange={(on) => set(channelId, effect, name, spec.label, on ? 1 : 0)}
      />
    )
  }
  return (
    <Knob
      label={label}
      hint={spec.hint}
      value={value}
      min={spec.min}
      max={spec.max}
      step={spec.step}
      curve={spec.curve}
      origin={spec.origin}
      defaultValue={spec.initial}
      format={(v) => formatParam(spec, v)}
      {...(canFollow(spec) && automatable(effect.id, name))}
      onChange={(next, gesture) => set(channelId, effect, name, spec.label, next, gesture)}
    />
  )
}

function Choice({ channelId, effect, name, spec, value }: ParamProps & { value: number }) {
  const choices = spec.choices ?? []
  const onChange = (next: number) => set(channelId, effect, name, spec.label, next)
  if (choices.length > 4) {
    return (
      <label className="flex items-center justify-between gap-3 text-sm text-ink-2">
        {spec.label}
        <Select
          compact
          label={spec.label}
          data-hint={spec.hint}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          className="w-28"
        >
          {choices.map((choice, i) => (
            <option key={choice} value={i}>
              {choice}
            </option>
          ))}
        </Select>
      </label>
    )
  }
  return (
    <Segmented
      label={spec.label}
      value={value}
      options={choices.map((label, i) => ({ value: i, label, hint: spec.hint }))}
      onChange={onChange}
      className="[&>button]:px-1.5!"
    />
  )
}

/** What makes the compressor act. Another channel turns it into the pumping of dance music. */
function KeyChoice({ project, channelId, effect }: Props) {
  const others = stripOrder(project).filter((c) => canDuck(project, channelId, c.id))
  const key = effect.type === 'compressor' ? effect.key : null
  return (
    <label className="flex items-center justify-between gap-3 text-sm text-ink-2">
      Acts on
      <Select
        compact
        label="Acts on"
        data-hint="Let another channel turn this one down, like a kick that makes room in the pads"
        value={key ?? ''}
        onChange={(event) =>
          edit('sidechain', (p) => setEffectKey(p, channelId, effect.id, event.target.value || null))
        }
        className="w-44"
      >
        <option value="">Its own level</option>
        {others.map(({ id }) => (
          <option key={id} value={id}>
            {channelLabel(project, id)}
          </option>
        ))}
      </Select>
    </label>
  )
}

/** Sixteen knobs would be a wall. Only those of the chosen band are out. */
function EqControls({ channelId, effect }: { channelId: string; effect: Effect }) {
  const band = useMixer((s) => s.band)
  const names = EQ_PARAMS[band]!
  const specs = specsOf('eq')
  return (
    <>
      <div role="group" aria-label="Band" className="flex rounded-md bg-well p-0.5">
        {EQ_LABELS.map((label, i) => (
          <button
            key={label}
            type="button"
            aria-pressed={i === band}
            data-hint={`Show the knobs of ${label}`}
            onClick={() => setMixer({ band: i })}
            className={cx(
              'h-7 flex-1 rounded-sm px-1 text-xs whitespace-nowrap transition-colors',
              i === band ? 'bg-raised text-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <Knobs>
        {names.map(({ name, label }) => (
          <Param
            key={name}
            name={name}
            spec={specs[name]!}
            label={label}
            channelId={channelId}
            effect={effect}
          />
        ))}
      </Knobs>
    </>
  )
}
