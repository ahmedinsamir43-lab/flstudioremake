import {
  Copy,
  CopyPlus,
  Pencil,
  Repeat1,
  Scissors,
  SquareDashedMousePointer,
  SquareSplitHorizontal,
  Trash2,
  Maximize,
  ZoomIn,
  ZoomOut,
  Plus,
} from 'lucide-react'
import {
  count,
  deleteClips,
  duplicateClips,
  giveOwnPattern,
  loopSelection,
  newSection,
  splitAtPlayhead,
} from '../../app/songActions'
import { automate } from '../../app/automation'
import { SECTION_KINDS, updateAudioClips } from '../../core/arrangement'
import { retarget, sameTarget, targetsOf } from '../../core/automation'
import { channelLabel, MASTER, stripOrder } from '../../core/mixer'
import type { AudioClip, AutomationClip, Clip, Project } from '../../core/schema'
import { songTicks } from '../../core/song'
import { ticksPerBar } from '../../core/timing'
import { edit } from '../../state/projectStore'
import { setSong, useSong, type SongTool } from '../../state/songStore'
import type { Snap } from '../../state/viewStore'
import { Button, IconButton } from '../../ui/Button'
import { Select } from '../../ui/controls'
import { Menu } from '../../ui/Menu'
import { NumberField } from '../../ui/NumberField'
import { headWidth, scaleToFit, zoomed } from './layout'

const ICON = { size: 16, strokeWidth: 1.75 } as const

const TOOLS: readonly [SongTool, string, string, typeof Pencil][] = [
  ['draw', 'Draw', 'Draw (B): click on a row to place the chosen pattern', Pencil],
  [
    'select',
    'Select',
    'Select (V): draw a frame around clips. Ctrl does the same while you draw',
    SquareDashedMousePointer,
  ],
  ['cut', 'Cut', 'Cut (C): click on a clip to cut it in two', Scissors],
]

const SNAPS: readonly [Snap, string][] = [
  ['bar', 'Bar'],
  ['1/2', '1/2'],
  ['1/4', '1/4'],
  ['1/8', '1/8'],
  ['1/16', '1/16'],
  ['off', 'Off'],
]

const isAudio = (clip: Clip): clip is AudioClip => clip.type === 'audio'

export function Toolbar({ project }: { project: Project }) {
  const { tool, snap, selection } = useSong()
  const selected = project.arrangement.clips.filter((c) => selection.has(c.id))
  const hasLoop = project.arrangement.loop !== null

  const fit = () => {
    const view = document.querySelector('[data-song-scroller]')
    if (!view) return
    const ticks = songTicks(project) || 16 * ticksPerBar(project.timeSignature)
    const scale = scaleToFit(ticks, view.clientWidth - headWidth() - 8)
    if (scale === useSong.getState().scale) view.scrollLeft = 0
    else setSong({ scale, anchor: { tick: 0, x: 0 } })
  }
  return (
    <div
      role="toolbar"
      aria-label="Arrangement"
      className="flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line bg-panel px-2 [scrollbar-width:none]"
    >
      {TOOLS.map(([id, label, hint, Icon]) => (
        <IconButton
          key={id}
          label={label}
          hint={hint}
          pressed={tool === id}
          onClick={() => setSong({ tool: id })}
        >
          <Icon {...ICON} />
        </IconButton>
      ))}
      <Divider />
      <label
        className="flex shrink-0 items-center gap-2 text-sm text-ink-3"
        data-hint="The grid that clips stick to. Hold Alt to ignore it for a moment"
      >
        <span className="max-wide:hidden">Snap</span>
        <Select
          label="Snap"
          compact
          className="w-20"
          value={snap}
          onChange={(event) => setSong({ snap: event.target.value as Snap })}
        >
          {SNAPS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <Divider />
      <Menu
        items={SECTION_KINDS.map((kind) => ({
          label: kind.name,
          shortcut: `${kind.bars} bars`,
          onSelect: () => newSection(kind),
        }))}
        trigger={(props) => (
          <Button
            variant="quiet"
            className="h-8! px-2!"
            data-hint="Mark the next part of the song: intro, verse, chorus, bridge or outro"
            {...props}
          >
            <Plus {...ICON} />
            Section
          </Button>
        )}
      />
      <IconButton
        label={selected.length || !hasLoop ? 'Repeat selection' : 'Repeat the whole song'}
        hint={
          selected.length
            ? 'Repeat the bars of the selected clips'
            : hasLoop
              ? 'Repeat the whole song again instead of a part of it'
              : 'Choose clips first to repeat only their bars, or drag in the thin strip above the bar numbers'
        }
        pressed={hasLoop}
        onClick={loopSelection}
      >
        <Repeat1 {...ICON} />
      </IconButton>
      <Menu
        items={[...stripOrder(project).map((c) => c.id), MASTER].map((channelId) => ({
          label: `${channelLabel(project, channelId)} volume`,
          onSelect: () => automate({ channelId, effectId: null, param: 'gainDb' }),
        }))}
        trigger={(props) => (
          <Button
            variant="quiet"
            className="h-8! px-2!"
            data-hint="Let the song move a knob. Start with a volume here, or right-click any knob in the mixer"
            {...props}
          >
            <Plus {...ICON} />
            Automation
          </Button>
        )}
      />
      {selected.length > 0 && <SelectionTools project={project} selected={selected} />}
      <span className="min-w-2 flex-1" />
      <IconButton
        label="Zoom out"
        hint="Zoom out. Ctrl and the wheel zoom too, Alt and the wheel change the height of the rows"
        onClick={() => setSong({ scale: zoomed(useSong.getState().scale, 1 / 1.4) })}
      >
        <ZoomOut {...ICON} />
      </IconButton>
      <IconButton
        label="Zoom in"
        hint="Zoom in. Ctrl and the wheel zoom too, Alt and the wheel change the height of the rows"
        onClick={() => setSong({ scale: zoomed(useSong.getState().scale, 1.4) })}
      >
        <ZoomIn {...ICON} />
      </IconButton>
      <IconButton label="Show all" hint="Fit the whole song on the screen" onClick={fit}>
        <Maximize {...ICON} />
      </IconButton>
    </div>
  )
}

function SelectionTools({ project, selected }: { project: Project; selected: readonly Clip[] }) {
  const curve = selected.length === 1 && selected[0]!.type === 'automation' ? selected[0]! : null
  const audio = selected.filter(isAudio)
  const [first] = audio
  const ids = new Set(selected.map((c) => c.id))
  const change =
    (label: string, key: 'gainDb' | 'fadeIn' | 'fadeOut') => (value: number, gesture: string) =>
      edit(label, (p) => updateAudioClips(p, ids, { [key]: value }), gesture)
  return (
    <div role="group" aria-label="Selected clips" className="flex shrink-0 items-center gap-1.5">
      <Divider />
      <span className="tabular shrink-0 pr-1 text-sm text-ink-3">{count(selected.length)}</span>
      <IconButton
        label="Duplicate"
        hint="Repeat the selection right behind itself (Ctrl D)"
        onClick={duplicateClips}
      >
        <Copy {...ICON} />
      </IconButton>
      <IconButton
        label="Split"
        hint="Cut the selected clips at the playhead (S)"
        onClick={splitAtPlayhead}
      >
        <SquareSplitHorizontal {...ICON} />
      </IconButton>
      {selected.some((c) => c.type === 'pattern') && (
        <IconButton
          label="Own pattern"
          hint="Give these clips a copy of their pattern, so that you can change it here and nowhere else"
          onClick={giveOwnPattern}
        >
          <CopyPlus {...ICON} />
        </IconButton>
      )}
      <IconButton label="Delete" hint="Delete the selected clips (Delete)" onClick={deleteClips}>
        <Trash2 {...ICON} />
      </IconButton>
      {curve?.type === 'automation' && <TargetChoice project={project} clip={curve} />}
      {first && (
        <>
          <Divider />
          <Setting label="Gain">
            <NumberField
              label="Gain"
              hint="Loudness of the recording. Drag up or down, or click to type"
              value={first.gainDb}
              min={-48}
              max={24}
              digits={1}
              unit="dB"
              onChange={change('clip gain', 'gainDb')}
            />
          </Setting>
          <Setting label="Fade in">
            <NumberField
              label="Fade in"
              hint="Seconds until the recording is at full loudness. Shift makes finer steps"
              value={first.fadeIn}
              min={0}
              max={Math.min(...audio.map((c) => c.seconds))}
              digits={2}
              unit="s"
              onChange={change('fade in', 'fadeIn')}
            />
          </Setting>
          <Setting label="Fade out">
            <NumberField
              label="Fade out"
              hint="Seconds in which the recording dies away at its end. Shift makes finer steps"
              value={first.fadeOut}
              min={0}
              max={Math.min(...audio.map((c) => c.seconds))}
              digits={2}
              unit="s"
              onChange={change('fade out', 'fadeOut')}
            />
          </Setting>
        </>
      )}
    </div>
  )
}

/** Which knob a curve moves. */
function TargetChoice({ project, clip }: { project: Project; clip: AutomationClip }) {
  const channels = [...stripOrder(project).map((c) => c.id), MASTER].map((id) => ({
    id,
    name: channelLabel(project, id),
    targets: targetsOf(project, id),
  }))
  const all = channels.flatMap((c) => c.targets)
  return (
    <>
      <Divider />
      <label className="flex shrink-0 items-center gap-2 text-sm text-ink-3">
        Moves
        <Select
          compact
          label="Moves"
          data-hint="The knob that this curve moves. The curve keeps its shape"
          className="w-52"
          value={all.findIndex((t) => sameTarget(t.target, clip.target))}
          onChange={(event) => {
            const next = all[Number(event.target.value)]
            if (next) edit('automation target', (p) => retarget(p, clip.id, next.target))
          }}
        >
          {channels.map(({ id, name, targets }) => (
            <optgroup key={id} label={name}>
              {targets.map((option) => (
                <option key={option.label} value={all.indexOf(option)}>
                  {`${name}: ${option.label}`}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </label>
    </>
  )
}

const Setting = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <span className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-well px-2 text-sm">
    <span className="text-ink-3">{label}</span>
    {children}
  </span>
)

const Divider = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-edge" />
