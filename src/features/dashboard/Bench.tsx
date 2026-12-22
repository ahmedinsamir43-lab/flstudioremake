import { Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createAndOpen } from '../../app/actions'
import { useTransport } from '../../app/hooks'
import { useKits } from '../../app/kits'
import { engine } from '../../app/services'
import { buildProject, type Recipe } from '../../content/recipe'
import { emptyRecipe, templates } from '../../content/templates'
import { laneGrid } from '../../core/grid'
import { projectFromKit, type Kit } from '../../core/kits'
import { BPM_MAX, BPM_MIN, type Project } from '../../core/schema'
import { Button } from '../../ui/Button'
import { inputClass } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { trackStyle } from '../../ui/force'
import { NumberField } from '../../ui/NumberField'
import { gridFor } from '../sequencer/geometry'
import { PadRow } from '../sequencer/PadRow'
import { Playhead, Ruler } from '../sequencer/Sequencer'
import { usePlayhead } from '../sequencer/usePlayhead'
import { KeyFields, SignatureField } from '../workspace/ProjectFields'

const CHOICES: readonly Recipe[] = [...templates, emptyRecipe]
const LABEL_WIDTH = 112

/**
 * New project. The template you pick is not a picture of a beat, it is the
 * beat: you can hear it, change its tempo and key, and then open exactly that.
 */
export function Bench({ suggestedName }: { suggestedName: string }) {
  const [recipe, setRecipe] = useState<Recipe>(templates[0]!)
  /** A kit of the user instead of a template. It brings tracks but no notes. */
  const [kit, setKit] = useState<Kit | null>(null)
  const kits = useKits((s) => s.kits)
  const [settings, setSettings] = useState<Partial<Pick<Project, 'bpm' | 'key' | 'timeSignature'>>>({})
  const [name, setName] = useState('')
  const playing = useTransport((s) => s.status) === 'playing'

  const project = useMemo<Project>(() => {
    if (kit) return { ...projectFromKit(kit), ...settings }
    const key = settings.key ?? recipe.key
    const timeSignature = settings.timeSignature ?? recipe.timeSignature
    const built = buildProject({ ...recipe, key, timeSignature: undefined })
    return {
      ...built,
      bpm: settings.bpm ?? recipe.bpm,
      timeSignature: timeSignature ?? built.timeSignature,
    }
  }, [recipe, kit, settings])

  // The preview plays through the same engine as everything else.
  useEffect(() => {
    const wasPlaying = engine.getState().status === 'playing'
    engine.load(project, null)
    if (wasPlaying) void engine.play()
  }, [project])
  useEffect(() => () => engine.load(null, null), [])

  const choose = (next: Recipe, nextKit: Kit | null = null) => {
    setRecipe(next)
    setKit(nextKit)
    setSettings({})
  }
  const create = () => {
    const title = name.trim() || suggestedName
    void createAndOpen({ ...project, name: title, createdAt: Date.now() })
  }

  return (
    <section
      aria-labelledby="new-project"
      className="flex h-full min-h-[34rem] min-w-0 flex-col overflow-hidden rounded-lg border border-line-strong bg-panel"
    >
      <div className="flex min-h-0 flex-1 max-sm:flex-col">
        <div className="flex w-44 shrink-0 flex-col overflow-y-auto border-r border-line p-2 max-sm:w-full max-sm:border-r-0 max-sm:border-b">
          <h2 id="new-project" className="px-2 pt-2 pb-2 text-sm text-ink-3">
            New project
          </h2>
          <ul className="flex flex-col gap-0.5 max-sm:flex-row max-sm:overflow-x-auto max-sm:[scrollbar-width:none]">
            {CHOICES.map((choice) => (
              <Choice
                key={choice.id}
                name={choice.name}
                bpm={choice.bpm}
                active={!kit && choice.id === recipe.id}
                onChoose={() => choose(choice)}
                onCreate={create}
              />
            ))}
          </ul>
          {kits.length > 0 && (
            <>
              <h2 className="px-2 pt-5 pb-2 text-sm text-ink-3 max-sm:pt-2">Your kits</h2>
              <ul className="flex flex-col gap-0.5 max-sm:flex-row max-sm:overflow-x-auto max-sm:[scrollbar-width:none]">
                {kits.map((item) => (
                  <Choice
                    key={item.id}
                    name={item.name}
                    bpm={item.bpm}
                    active={kit?.id === item.id}
                    onChoose={() => choose(emptyRecipe, item)}
                    onCreate={create}
                  />
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-4 px-5 pt-4 pb-3">
            <div className="min-w-0">
              <h3 className="font-stamp text-[2rem] leading-8 font-semibold">{kit?.name ?? recipe.name}</h3>
              <p className="truncate text-sm text-ink-2">{kit ? 'Your kit, no notes' : recipe.hint}</p>
            </div>
            <Button
              className="w-24"
              disabled={recipe === emptyRecipe}
              onClick={() => (playing ? engine.stop() : void engine.play())}
            >
              {playing ? (
                <span className="size-2.5 rounded-[1px] bg-current" />
              ) : (
                <Play size={14} strokeWidth={0} fill="currentColor" />
              )}
              {playing ? 'Stop' : 'Listen'}
            </Button>
          </div>
          <Preview project={project} />
        </div>
      </div>

      <form
        className="flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-line px-5 py-4"
        onSubmit={(event) => {
          event.preventDefault()
          create()
        }}
      >
        <Labelled label="Name" className="min-w-44 flex-1">
          <input
            aria-label="Name"
            className={inputClass}
            placeholder={suggestedName}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
        </Labelled>
        <Labelled label="Tempo">
          <NumberField
            label="Tempo"
            value={project.bpm}
            min={BPM_MIN}
            max={BPM_MAX}
            digits={1}
            unit="BPM"
            hint="Drag up or down, or click to type"
            className="h-9 items-center! rounded-md border border-line bg-raised px-3 text-sm"
            onChange={(bpm) => setSettings((s) => ({ ...s, bpm }))}
          />
        </Labelled>
        <Labelled label="Key">
          <KeyFields value={project.key} onChange={(key) => setSettings((s) => ({ ...s, key }))} />
        </Labelled>
        <Labelled label="Time">
          <SignatureField
            value={project.timeSignature}
            onChange={(timeSignature) => setSettings((s) => ({ ...s, timeSignature }))}
          />
        </Labelled>
        <Button type="submit" variant="primary" className="px-5!">
          Create project
        </Button>
      </form>
    </section>
  )
}

function Choice(props: {
  name: string
  bpm: number
  active: boolean
  onChoose: () => void
  onCreate: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={props.active}
        onClick={props.onChoose}
        onDoubleClick={props.onCreate}
        className={cx(
          'flex h-9 w-full items-center justify-between gap-2 rounded-md whitespace-nowrap px-2 text-left transition-colors',
          props.active
            ? 'bg-raised font-medium text-ink'
            : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
        )}
      >
        <span className="truncate">{props.name}</span>
        <span className="tabular text-xs font-normal text-ink-3">{props.bpm}</span>
      </button>
    </li>
  )
}

function Labelled(props: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cx('flex flex-col gap-1', props.className)}>
      <span className="text-xs text-ink-3">{props.label}</span>
      {props.children}
    </div>
  )
}

function Preview({ project }: { project: Project }) {
  const root = useRef<HTMLDivElement>(null)
  usePlayhead(root, project.swing)
  const pattern = project.patterns[0]!
  const grid = useMemo(
    () => gridFor(pattern, project.timeSignature, 0, 12),
    [pattern, project.timeSignature],
  )
  return (
    <div className="flex min-h-88 flex-1 overflow-x-auto bg-ground">
      <div
        ref={root}
        className="relative flex flex-1 flex-col"
        style={{ minWidth: LABEL_WIDTH + grid.minWidth + 24 }}
      >
        <Ruler grid={grid} headWidth={LABEL_WIDTH} />
        <div className="relative flex flex-1 flex-col gap-1 py-2.5">
          <Playhead left={LABEL_WIDTH} />
          {project.tracks.map((track) => (
            <div
              key={track.id}
              className="flex max-h-16 min-h-7 flex-1 items-center"
              style={trackStyle(track.color)}
            >
              <span
                className="shrink-0 truncate pr-2 pl-5 text-sm text-ink-2"
                style={{ width: LABEL_WIDTH }}
              >
                {track.name}
              </span>
              <div className="h-full min-w-0 flex-1 px-3">
                <PadRow
                  grid={grid}
                  lane={laneGrid(pattern, track.id, project.timeSignature)}
                  notes={pattern.lanes[track.id] ?? []}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
