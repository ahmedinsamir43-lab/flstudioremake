import { Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { usePhone, useTransport } from '../../app/hooks'
import { filesIn, holdsOther, importSamples } from '../../app/importSamples'
import {
  clipLabel,
  layOut,
  nameOf,
  newRow,
  placePattern,
  placeSounds,
  songContext,
} from '../../app/songActions'
import { engine } from '../../app/services'
import { knobOf } from '../../core/automation'
import { findPattern } from '../../core/commands'
import { channelColor, findChannel } from '../../core/mixer'
import { type Clip, type Pattern, type Project } from '../../core/schema'
import { audibleRows, clipEnd, clipLength, songTicks } from '../../core/song'
import { patternTicks, removeSwing, secondsToTicks, ticksPerBar, ticksPerBeat } from '../../core/timing'
import { findSound } from '../../library/catalog'
import { selectClips, setSong, useSong } from '../../state/songStore'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { trackStyle } from '../../ui/force'
import { holdsSound, soundIn } from '../library/dragSound'
import { formatKnob } from '../mixer/format'
import { AutomationClipView } from './AutomationClipView'
import { ClipView, px } from './ClipView'
import { draggedPattern, holdsPattern, patternIn } from './dragPattern'
import {
  headWidth,
  lanesHeight,
  lanesOf,
  LOOP_HEIGHT,
  numberEvery,
  ROW_MAX,
  ROW_MIN,
  rowAt,
  RULER_HEIGHT,
  scaleToFit,
  SECTIONS_HEIGHT,
  zoomed,
  type GroupLane,
  type RowLane,
} from './layout'
import { printOf } from './pictures'
import { GroupHead, RowHead } from './RowHeads'
import { BarRuler, LoopStrip, Sections } from './Strips'
import { useStageGestures } from './useStageGestures'

const HEADER_HEIGHT = SECTIONS_HEIGHT + LOOP_HEIGHT + RULER_HEIGHT
/** Only until the size of the stage is known, which is before anybody sees it. */
const FIRST_SCALE = 0.05
/** Empty bars behind the song, so there is always room to go on. */
const ROOM = 16

interface Props {
  project: Project
  pattern: Pattern
}

/** Last tick that anything in the arrangement reaches. */
const lastTick = (project: Project) => {
  const { sections, loop } = project.arrangement
  const curves = project.arrangement.clips.filter((c) => c.type === 'automation')
  const ends = curves.map((c) => clipEnd(project, c))
  return Math.max(songTicks(project), loop?.end ?? 0, ...ends, ...sections.map((s) => s.start + s.length))
}

export function Stage({ project, pattern }: Props) {
  const { arrangement, timeSignature, tracks } = project
  const { rowHeight, selection, rowId, tool } = useSong()
  const scale = useSong((s) => s.scale) || FIRST_SCALE
  const loopOn = useTransport((s) => s.loop)
  const heads = headWidth(usePhone())
  const scroller = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const { frame, knife, gestures } = useStageGestures(stage, scroller)
  const drop = useStageDrop(stage, project)

  const bar = ticksPerBar(timeSignature)
  const lanes = useMemo(() => lanesOf(arrangement, rowHeight), [arrangement, rowHeight])
  const rowLanes = useMemo(
    () => new Map(lanes.flatMap((lane) => (lane.kind === 'row' ? [[lane.row.id, lane] as const] : []))),
    [lanes],
  )
  const audible = useMemo(() => audibleRows(arrangement), [arrangement])
  const height = lanesHeight(lanes)
  const total = lastTick(project) + ROOM * bar
  const isEmpty = !arrangement.clips.length
  const current = rowId !== null && rowLanes.has(rowId) ? rowId : arrangement.rows[0]!.id

  useZoom(scroller, project)
  usePlayhead(scroller, project.swing)

  // An undo can take back a clip that was selected.
  useEffect(() => {
    const known = arrangement.clips.filter((c) => selection.has(c.id))
    if (known.length !== selection.size) selectClips(known.map((c) => c.id))
  }, [arrangement.clips, selection])

  const barWidth = bar * scale
  const barEvery = barWidth >= 12 ? 1 : numberEvery(barWidth)
  const line =
    [120, 240, ticksPerBeat(timeSignature)].find(
      (t) => t * scale >= 12 && Number.isInteger(t * scale),
    ) ?? bar * barEvery

  return (
    <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto bg-ground" data-song-scroller>
      <div
        className="relative flex min-h-full flex-col"
        style={
          {
            '--px': `${scale}px`,
            '--head': `${heads}px`,
            '--bar-ticks': bar * barEvery,
            '--line-ticks': line,
            width: `calc(${heads}px + ${px(total)})`,
            minWidth: '100%',
          } as React.CSSProperties
        }
      >
        <div className="sticky top-0 z-30 flex shrink-0 border-b border-line-strong bg-ground">
          <div
            className="sticky left-0 z-10 flex shrink-0 flex-col justify-end border-r border-line bg-ground pb-1 pl-2"
            style={{ width: 'var(--head)', height: HEADER_HEIGHT }}
          >
            <button
              type="button"
              data-hint="Add a row at the bottom"
              onClick={newRow}
              className="flex h-6 items-center gap-1.5 self-start rounded-sm px-1.5 text-sm text-ink-2 transition-colors hover:bg-raised hover:text-ink"
            >
              <Plus size={14} strokeWidth={1.75} />
              Add row
            </button>
          </div>
          <div className="relative min-w-0 flex-1 overflow-x-clip">
            <Sections sections={arrangement.sections} bar={bar} />
            <LoopStrip loop={arrangement.loop} bar={bar} on={loopOn} />
            <BarRuler total={Math.max(total, innerWidth / scale)} bar={bar} />
            <span
              data-song-marker
              className="pointer-events-none absolute left-0 h-2.5 w-2.5 -translate-x-1/2 bg-ink opacity-0 [clip-path:polygon(0_0,100%_0,50%_100%)]"
              style={{ bottom: 0 }}
            />
          </div>
        </div>

        <div className="flex shrink-0" {...drop.handlers}>
          <div
            data-heads
            className="sticky left-0 z-20 shrink-0 bg-panel"
            style={{ width: 'var(--head)', height }}
          >
            {lanes.map((lane) =>
              lane.kind === 'group' ? (
                <GroupHead
                  key={lane.group.id}
                  lane={lane}
                  silent={![...lane.rowIds].some((id) => audible.has(id))}
                />
              ) : (
                <RowHead
                  key={lane.row.id}
                  row={lane.row}
                  group={lane.group}
                  groups={arrangement.groups}
                  index={lane.index}
                  count={arrangement.rows.length}
                  top={lane.top}
                  height={lane.height}
                  selected={lane.row.id === current}
                  silent={!audible.has(lane.row.id)}
                />
              ),
            )}
          </div>
          <div
            ref={stage}
            tabIndex={0}
            role="application"
            aria-label="Arrangement"
            aria-keyshortcuts="Enter ArrowUp ArrowDown ArrowLeft ArrowRight Delete"
            data-stage
            data-song
            data-tool={tool}
            data-scale={scale}
            data-hint={HINTS[tool]}
            className={cx(
              'relative min-w-0 flex-1 -outline-offset-2 select-none',
              tool === 'select' ? 'touch-none cursor-crosshair' : 'touch-pan-x touch-pan-y',
            )}
            style={{ height }}
            {...gestures}
          >
            {lanes.map((lane) =>
              lane.kind === 'group' ? (
                <GroupLaneView key={lane.group.id} lane={lane} project={project} />
              ) : (
                <div
                  key={lane.row.id}
                  className={cx(
                    'pointer-events-none absolute inset-x-0 border-b border-line',
                    lane.row.id === current ? 'bg-row-white' : 'bg-row-black',
                  )}
                  style={{ top: lane.top, height: lane.height }}
                />
              ),
            )}
            <div className="bars pointer-events-none absolute inset-0" />
            {arrangement.sections.map((section) => (
              <div
                key={section.id}
                className="pointer-events-none absolute inset-y-0 border-l border-track bg-track/7"
                style={{
                  ...trackStyle(section.color),
                  left: px(section.start),
                  width: px(section.length),
                }}
              />
            ))}
            {arrangement.clips.map((clip) => {
              const lane = rowLanes.get(clip.rowId)
              return lane ? (
                <PlacedClip
                  key={clip.id}
                  clip={clip}
                  lane={lane}
                  project={project}
                  selected={selection.has(clip.id)}
                  silent={!audible.has(clip.rowId)}
                />
              ) : null
            })}
            {drop.ghost && (
              <div
                className="pointer-events-none absolute rounded-xs border-2 border-accent bg-accent/20"
                style={{
                  top: drop.ghost.top,
                  height: drop.ghost.height,
                  left: px(drop.ghost.start),
                  width: px(drop.ghost.length),
                }}
              />
            )}
            <div
              ref={frame}
              className="pointer-events-none absolute z-10 hidden rounded-xs border border-ink bg-ink/10"
            />
            <div
              ref={knife}
              className="pointer-events-none absolute top-0 left-0 z-10 hidden w-px bg-record"
            />
            <div
              data-song-playhead
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-px bg-ink opacity-0"
            />
            {isEmpty && !drop.ghost && <EmptyHint pattern={pattern} tracks={tracks.length} />}
          </div>
        </div>
        <div
          className={cx(
            'flex min-h-12 flex-1 items-start px-3 pt-3 text-sm transition-colors',
            drop.below ? 'bg-accent text-on-accent' : 'text-ink-3',
          )}
          {...drop.belowHandlers}
        >
          <span className="sticky left-3">
            {drop.below ? 'Drop to add it on a new row' : 'Drag sounds or audio files here for new rows'}
          </span>
        </div>
      </div>
    </div>
  )
}

const HINTS = {
  draw: 'Click to place the chosen pattern, drag to the right to repeat it, right-click erases. Alt ignores the grid',
  select: 'Draw a frame around clips, Shift adds to the selection',
  cut: 'Click on a clip to cut it in two, Alt cuts between the lines of the grid',
}

interface PlacedProps {
  clip: Clip
  lane: RowLane
  project: Project
  selected: boolean
  silent: boolean
}

/** Works out what a clip looks like, for the view that only takes plain values. */
function PlacedClip({ clip, lane, project, selected, silent }: PlacedProps) {
  const held = useSong((s) => (s.held?.clipId === clip.id ? s.held.index : null))
  const shared = {
    id: clip.id,
    label: clipLabel(clip, project),
    name: nameOf(clip, project),
    start: clip.start,
    length: clipLength(project, clip),
    top: lane.top,
    height: lane.height,
    selected,
    silent,
  }
  if (clip.type === 'pattern') {
    const pattern = findPattern(project, clip.patternId)
    if (!pattern) return null
    return (
      <ClipView
        {...shared}
        color={pattern.color}
        print={printOf(pattern, project.tracks, project.timeSignature)}
        pictureTicks={patternTicks(pattern, project.timeSignature)}
        pictureOffset={clip.offset}
      />
    )
  }
  if (clip.type === 'automation') {
    const spec = knobOf(project, clip.target)
    if (!spec) return null
    const channel = findChannel(project, clip.target.channelId)
    const { label, name, top, height } = shared
    return (
      <AutomationClipView
        {...{ clip, label, name, spec, top, height, selected, silent }}
        color={channel ? channelColor(project, channel) : 'ash'}
        held={held}
        heldText={held === null ? '' : formatKnob(spec, clip.target.param, clip.points[held]?.value ?? 0)}
      />
    )
  }
  return (
    <ClipView
      {...shared}
      color={findSound(clip.soundId)?.color ?? 'ash'}
      soundId={clip.soundId}
      whole={clip.whole}
      pictureTicks={secondsToTicks(clip.whole, project.bpm)}
      pictureOffset={secondsToTicks(clip.offset, project.bpm)}
      fadeIn={clip.fadeIn / clip.seconds}
      fadeOut={clip.fadeOut / clip.seconds}
    />
  )
}

/** The line next to the head of a group. Folded it shows where something plays. */
function GroupLaneView({ lane, project }: { lane: GroupLane; project: Project }) {
  const { group, rowIds, top, height } = lane
  const clips = group.folded ? project.arrangement.clips.filter((c) => rowIds.has(c.rowId)) : []
  return (
    <div
      className="pointer-events-none absolute inset-x-0 border-b border-line bg-well"
      style={{ top, height, ...trackStyle(group.color) }}
    >
      {clips.map((clip) => (
        <span
          key={clip.id}
          className="absolute inset-y-1.5 rounded-[2px] bg-track opacity-70"
          style={{ left: px(clip.start), width: `calc(${px(clipLength(project, clip))} - 1px)` }}
        />
      ))}
    </div>
  )
}

function EmptyHint({ pattern, tracks }: { pattern: Pattern; tracks: number }) {
  return (
    <div className="pointer-events-none sticky top-24 z-10 w-0" style={{ left: 'var(--head)' }}>
      <div className="flex w-90 flex-col items-start gap-3 p-6">
        <p className="text-ink-2">
          Here your patterns become a song. Click on a row to place{' '}
          <b className="font-medium text-ink">{pattern.name}</b>, or choose another pattern above first.
        </p>
        <Button
          className="pointer-events-auto"
          disabled={!tracks}
          data-hint="Puts every pattern with notes once on the first row, as a start"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={layOut}
        >
          Lay out all patterns in a row
        </Button>
      </div>
    </div>
  )
}

/** What the zoom buttons zoom into: the selection or the playhead if they are in sight, or the middle. */
function anchorFor(view: HTMLElement, scale: number): { tick: number; x: number } {
  const context = songContext()
  const width = view.clientWidth - headWidth()
  const starts = context?.selected.map((c) => c.start) ?? []
  const wanted = starts.length ? Math.min(...starts) : engine.songPosition
  const x = wanted * scale - view.scrollLeft
  if (x >= 0 && x < width) return { tick: wanted, x }
  return { tick: (view.scrollLeft + width / 2) / scale, x: width / 2 }
}

/** Keeps what matters in its place while the zoom changes, and turns the wheel into zoom. */
function useZoom(scroller: React.RefObject<HTMLDivElement | null>, project: Project) {
  const scale = useSong((s) => s.scale)
  const before = useRef(scale)

  useLayoutEffect(() => {
    const view = scroller.current
    if (!view) return
    const width = view.clientWidth - headWidth()
    if (scale === 0) {
      // The first look shows the whole song, or at least sixteen bars of it.
      const bar = ticksPerBar(project.timeSignature)
      setSong({ scale: scaleToFit(Math.max(songTicks(project) + bar, 16 * bar), Math.max(320, width)) })
      return
    }
    if (before.current === scale) return
    const anchor = useSong.getState().anchor ?? anchorFor(view, before.current || scale)
    if (before.current !== 0) view.scrollTo({ left: anchor.tick * scale - anchor.x })
    before.current = scale
    setSong({ anchor: null })
  }, [scale, scroller, project])

  // React listens to wheel events passively, which would let the browser zoom the page.
  useEffect(() => {
    const view = scroller.current
    if (!view) return
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey || event.altKey)) return
      event.preventDefault()
      const { scale: now, rowHeight } = useSong.getState()
      const strength = 2 ** (-(event.deltaY * (event.deltaMode === 1 ? 24 : 1)) / 240)
      if (event.altKey) {
        setSong({ rowHeight: Math.round(Math.min(ROW_MAX, Math.max(ROW_MIN, rowHeight * strength))) })
        return
      }
      const x = Math.max(0, event.clientX - view.getBoundingClientRect().left - headWidth())
      const next = zoomed(now, strength)
      if (next !== now) setSong({ scale: next, anchor: { tick: (view.scrollLeft + x) / now, x } })
    }
    view.addEventListener('wheel', onWheel, { passive: false })
    return () => view.removeEventListener('wheel', onWheel)
  }, [scroller])
}

/** Moves the playhead with the sound and turns the page when it walks out. */
function usePlayhead(scroller: React.RefObject<HTMLDivElement | null>, swing: number) {
  useEffect(() => {
    let wasInside = false
    return engine.onFrame(({ playing, song }) => {
      const view = scroller.current
      const heads = view?.querySelectorAll<HTMLElement>('[data-song-playhead], [data-song-marker]')
      if (!view || !heads) return
      const { scale } = useSong.getState()
      const x = song === null ? 0 : removeSwing(song, swing) * scale
      for (const head of heads) {
        head.style.opacity = song === null ? '0' : '1'
        head.style.transform = `translateX(${x}px)`
      }
      const inside =
        song !== null && x >= view.scrollLeft && x <= view.scrollLeft + view.clientWidth - headWidth()
      if (playing && wasInside && !inside && song !== null) view.scrollTo({ left: x - 24 })
      wasInside = inside
    })
  }, [scroller, swing])
}

interface Ghost {
  top: number
  height: number
  start: number
  length: number
}

/** Patterns, sounds and audio files that are dropped on a row, or below the last one. */
function useStageDrop(stage: React.RefObject<HTMLDivElement | null>, project: Project) {
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [below, setBelow] = useState(false)
  const accepts = (data: DataTransfer) =>
    holdsPattern(data) || holdsSound(data) || data.types.includes('Files')

  const placeOf = (event: DragEvent) => {
    const box = stage.current!.getBoundingClientRect()
    const { scale, rowHeight } = useSong.getState()
    const snap = event.altKey ? 1 : (songContext()?.snap ?? 1)
    const tick = Math.max(0, (event.clientX - box.left) / scale)
    const lane = rowAt(lanesOf(project.arrangement, rowHeight), event.clientY - box.top)
    return lane && { lane, start: Math.floor(tick / snap) * snap }
  }
  const lengthOf = (data: DataTransfer) => {
    const pattern = holdsPattern(data) ? findPattern(project, draggedPattern()) : undefined
    return pattern ? patternTicks(pattern, project.timeSignature) : ticksPerBar(project.timeSignature)
  }
  const take = (event: DragEvent, rowId: string | null, start: number) => {
    const { dataTransfer: data } = event
    const sound = soundIn(data)
    const patternId = holdsPattern(data) ? patternIn(data) : null
    const isAudio = data.types.includes('Files') && !holdsOther(data)
    // MIDI and project files are for the window, wherever they land.
    if (!sound && patternId === null && !isAudio) return
    event.preventDefault()
    event.stopPropagation()
    if (patternId !== null) {
      const target = rowId ?? newRow()
      const clip = target && placePattern(patternId, target, start)
      if (clip) selectClips([clip.id])
    } else if (sound) void placeSounds([sound.id], rowId, start)
    else void importSamples(filesIn(data), { kind: 'clips', rowId, tick: start })
  }
  const isLeaving = (event: DragEvent) => {
    const next = event.relatedTarget
    return !(next instanceof Node && event.currentTarget.contains(next))
  }
  const allow = (event: DragEvent) => {
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }

  return {
    ghost,
    below,
    handlers: {
      onDragOver(event: DragEvent) {
        if (!accepts(event.dataTransfer)) return
        const place = placeOf(event)
        if (!place) return
        allow(event)
        const next = {
          top: place.lane.top + 1,
          height: place.lane.height - 2,
          start: place.start,
          length: lengthOf(event.dataTransfer),
        }
        // Fires all the time, but the ghost moves from line to line.
        if (ghost?.top !== next.top || ghost.start !== next.start) setGhost(next)
      },
      onDragLeave: (event: DragEvent) => isLeaving(event) && setGhost(null),
      onDrop(event: DragEvent) {
        const place = placeOf(event)
        setGhost(null)
        if (place) take(event, place.lane.row.id, place.start)
      },
    },
    belowHandlers: {
      onDragOver(event: DragEvent) {
        if (!accepts(event.dataTransfer)) return
        allow(event)
        setBelow(true)
      },
      onDragLeave: (event: DragEvent) => isLeaving(event) && setBelow(false),
      onDrop(event: DragEvent) {
        setBelow(false)
        take(event, null, 0)
      },
    },
  }
}
