import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { nudgeStep, openClip, placePattern, songContext } from '../../app/songActions'
import {
  CLIP_MIN,
  copyClips,
  moveClips,
  putClips,
  removeClips,
  resizeClips,
  splitClips,
} from '../../core/arrangement'
import {
  curveAt,
  insertPoint,
  knobOf,
  placeIn,
  placeOfPoint,
  removePoint,
  setPoint,
  valueIn,
} from '../../core/automation'
import { newId } from '../../core/id'
import type { AutomationClip, Clip } from '../../core/schema'
import { clipEnd, findClip } from '../../core/song'
import { clamp } from '../../core/timing'
import { edit, selectActivePattern, selectPattern, tryOut, useProject } from '../../state/projectStore'
import { selectClips, setSong, useSong } from '../../state/songStore'
import { announce } from '../../ui/hint'
import { curveBox, headWidth, lanesOf, rowAt, type Lane, type RowLane } from './layout'

/** Movement in pixels before a press becomes a drag. */
const SLOP = 4
/** Distance from the edge of the view at which a drag begins to scroll it. */
const EDGE = 32
/** A second press this soon after a pattern was placed is a clumsy click, not a double-click on it. */
const PLACING = 500

interface Point {
  /** On the screen. */
  x: number
  y: number
  tick: number
  /** Height on the stage. */
  height: number
  /** Alt ignores the grid. */
  free: boolean
  /** Shift makes small steps. */
  fine: boolean
}

type Hand = Pick<globalThis.PointerEvent, 'clientX' | 'clientY' | 'altKey' | 'shiftKey'>

interface Drag {
  pointerId: number
  origin: Point
  moved: boolean
  last: Hand
  onMove: (point: Point) => void
  /** `done` is false if the browser took the pointer away, to scroll for example. */
  onEnd?: (moved: boolean, done: boolean) => void
}

type Box = RefObject<HTMLDivElement | null>

const snapTo = (tick: number, snap: number, free: boolean) =>
  free || snap === 1 ? Math.round(tick) : Math.round(tick / snap) * snap

/** Points of a curve may be closer than clips: the finest grid whose lines can be told apart. */
const pointGrid = () =>
  useSong.getState().snap === 'off'
    ? 1
    : ([120, 240, 480, 960].find((ticks) => ticks * useSong.getState().scale >= 8) ?? 1920)

const currentLanes = (): Lane[] => {
  const { project } = useProject.getState()
  return project ? lanesOf(project.arrangement, useSong.getState().rowHeight) : []
}

/** Everything a pointer can do with clips. The stage has one pair of hands for all of them. */
export function useStageGestures(stage: Box, scroller: Box) {
  /** The frame that selects, and the line where a cut would be. Moved without React. */
  const frame = useRef<HTMLDivElement>(null)
  const knife = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const placed = useRef({ id: '', at: 0 })
  const scrolling = useRef(0)
  useEffect(() => () => cancelAnimationFrame(scrolling.current), [])

  const pointOf = ({ clientX, clientY, altKey, shiftKey }: Hand): Point => {
    const box = stage.current!.getBoundingClientRect()
    return {
      x: clientX,
      y: clientY,
      tick: Math.max(0, (clientX - box.left) / useSong.getState().scale),
      height: clientY - box.top,
      free: altKey,
      fine: shiftKey,
    }
  }

  /** Scrolls while something is held at the edge, and lets it come along. */
  const scrollAtEdge = () => {
    const current = drag.current
    const view = scroller.current
    if (!current || !view) return
    scrolling.current = requestAnimationFrame(scrollAtEdge)
    if (!current.moved) return
    const box = view.getBoundingClientRect()
    const { clientX, clientY } = current.last
    const push = (before: number, after: number) =>
      before > 0 ? -Math.min(before, EDGE) / 2 : after > 0 ? Math.min(after, EDGE) / 2 : 0
    const dx = push(box.left + headWidth() + EDGE - clientX, clientX - box.right + EDGE)
    const dy = push(0, clientY - box.bottom + EDGE)
    if (!dx && !dy) return
    const { scrollLeft, scrollTop } = view
    view.scrollBy(dx, dy)
    if (view.scrollLeft !== scrollLeft || view.scrollTop !== scrollTop)
      current.onMove(pointOf(current.last))
  }

  const start = (event: PointerEvent<HTMLElement>, gesture: Pick<Drag, 'onMove' | 'onEnd'>) => {
    const { clientX, clientY, altKey, shiftKey } = event
    const last = { clientX, clientY, altKey, shiftKey }
    // A finger is captured by the browser itself, which may still decide that it scrolls.
    if (event.pointerType !== 'touch') stage.current!.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, origin: pointOf(last), moved: false, last, ...gesture }
    cancelAnimationFrame(scrolling.current)
    scrolling.current = requestAnimationFrame(scrollAtEdge)
  }

  const placeHere = (lane: RowLane, point: Point, key: string): Clip | null => {
    const state = useProject.getState()
    const pattern = selectActivePattern(state)
    const context = songContext()
    if (!pattern || !context) return null
    const { snap } = context
    const at = point.free || snap === 1 ? Math.round(point.tick) : Math.floor(point.tick / snap) * snap
    return placePattern(pattern.id, lane.row.id, at, key)
  }

  const beginPlacing = (event: PointerEvent<HTMLElement>, lane: RowLane, point: Point) => {
    const key = `place-${newId()}`
    if (event.pointerType === 'touch') {
      // A finger may want to scroll. Only a tap that stays where it is writes.
      start(event, {
        onMove: () => {},
        onEnd: (moved, done) => {
          const clip = done && !moved ? placeHere(lane, point, key) : null
          if (clip) selectClips([clip.id])
        },
      })
      return
    }
    const clip = placeHere(lane, point, key)
    if (!clip || clip.type !== 'pattern') return
    placed.current = { id: clip.id, at: performance.now() }
    selectClips([clip.id])
    const step = nudgeStep()
    start(event, {
      onMove: ({ tick, free }) => {
        const pulled = free ? tick - clip.start : Math.ceil((tick - clip.start) / step) * step
        const length = Math.max(clip.length, Math.round(pulled))
        tryOut('place pattern', (p) => putClips(p, [{ ...clip, length }]), key)
      },
    })
  }

  const beginMoving = (event: PointerEvent<HTMLElement>, clip: Clip, lane: RowLane, point: Point) => {
    const { selection } = useSong.getState()
    const wasSelected = selection.has(clip.id)
    const toggles = event.ctrlKey || event.metaKey || event.shiftKey
    const copies = event.shiftKey
    const ids: ReadonlySet<string> = wasSelected ? selection : new Set([clip.id])
    if (!wasSelected && !toggles) selectClips(ids)
    // What was touched last is what the next click on a free place writes.
    if (clip.type === 'pattern') selectPattern(clip.patternId)
    setSong({ rowId: lane.row.id })
    const snap = songContext()?.snap ?? 1
    const key = `move-${newId()}`
    const newIds = new Map([...ids].map((id) => [id, newId()]))
    start(event, {
      onMove: ({ tick, height, free }) => {
        const target = rowAt(currentLanes(), height)
        const rows = target ? target.index - lane.index : 0
        const ticks = snapTo(clip.start + tick - point.tick, snap, free) - clip.start
        if (copies) {
          tryOut('copy clips', (p) => (ticks || rows ? copyClips(p, newIds, ticks, rows) : p), key)
          selectClips(ticks || rows ? newIds.values() : ids)
        } else {
          tryOut('move clips', (p) => moveClips(p, ids, ticks, rows), key)
          if (!wasSelected && toggles) selectClips(ids)
        }
      },
      onEnd: (moved, done) => {
        if (moved || !done) return
        if (toggles) {
          const next = new Set(selection)
          if (!next.delete(clip.id)) next.add(clip.id)
          selectClips(next)
        } else if (selection.size > 1) selectClips([clip.id])
      },
    })
  }

  const beginResizing = (
    event: PointerEvent<HTMLElement>,
    clip: Clip,
    edge: 'start' | 'end',
    point: Point,
  ) => {
    const context = songContext()
    if (!context) return
    const { project, snap } = context
    const { selection } = useSong.getState()
    const ids: ReadonlySet<string> = selection.has(clip.id) ? selection : new Set([clip.id])
    if (!selection.has(clip.id)) selectClips(ids)
    const end = clipEnd(project, clip)
    const from = edge === 'end' ? end : clip.start
    const shortest = Math.max(CLIP_MIN, Math.min(snap, end - clip.start))
    const key = `resize-${newId()}`
    start(event, {
      onMove: ({ tick, free }) => {
        const wanted = snapTo(from + tick - point.tick, snap, free)
        const least = free ? CLIP_MIN : shortest
        const to = edge === 'end' ? Math.max(wanted, clip.start + least) : clamp(wanted, 0, end - least)
        tryOut('clip length', (p) => resizeClips(p, ids, edge, to - from), key)
      },
    })
  }

  /** Moves a point of a curve, or pulls a new one out of the line if there is none. */
  const beginPoint = (
    event: PointerEvent<HTMLElement>,
    clip: AutomationClip,
    lane: RowLane,
    point: Point,
    grabbed: number | null,
  ) => {
    const { project } = useProject.getState()
    const spec = project && knobOf(project, clip.target)
    if (!spec) return
    selectClips([clip.id])
    setSong({ rowId: lane.row.id })
    const { points, offset, length } = clip
    const pressed = clamp(Math.round(point.tick - clip.start), 0, length) + offset
    const known = grabbed === null ? undefined : points[grabbed]
    const from = known
      ? { at: known.at, place: placeIn(spec, known.value) }
      : { at: pressed, place: curveAt(spec, points, pressed) }
    const index = grabbed ?? placeOfPoint(points, pressed)
    const origin = clip.start - offset
    const grid = pointGrid()
    const { height } = curveBox(lane)
    const key = `point-${newId()}`
    start(event, {
      onMove: (now) => {
        const by = now.tick - point.tick
        // Going straight up must not push a point to the next line of the grid.
        const isStill = known && Math.abs(by) * useSong.getState().scale < SLOP
        const at = isStill ? from.at : snapTo(origin + from.at + by, grid, now.free) - origin
        const place = from.place - ((now.height - point.height) / height) * (now.fine ? 0.2 : 1)
        tryOut(
          'curve',
          (p) =>
            setPoint(known ? p : insertPoint(p, clip.id, pressed), clip.id, index, {
              at: clamp(at, offset, offset + length),
              value: valueIn(spec, place),
            }),
          key,
        )
        setSong({ held: { clipId: clip.id, index } })
      },
      onEnd: () => setSong({ held: null }),
    })
  }

  /** Makes the line between two points bulge up or down. */
  const beginBend = (
    event: PointerEvent<HTMLElement>,
    clip: AutomationClip,
    lane: RowLane,
    point: Point,
  ) => {
    const index = placeOfPoint(clip.points, point.tick - clip.start + clip.offset) - 1
    const before = clip.points[index]
    if (!before || index === clip.points.length - 1) return
    selectClips([clip.id])
    const { height } = curveBox(lane)
    const key = `bend-${newId()}`
    start(event, {
      onMove: (now) => {
        const bend = before.bend + ((point.height - now.height) / height) * 1.2
        const next = Math.abs(bend) < 0.05 ? 0 : bend
        tryOut('bend curve', (p) => setPoint(p, clip.id, index, { bend: next }), key)
      },
    })
  }

  /** Which point of a curve is under the pointer. */
  const pointUnder = (target: EventTarget | null): number | null => {
    const held = target instanceof Element && target.closest<HTMLElement>('[data-point]')?.dataset.point
    return held ? Number(held) : null
  }

  const beginErasing = (event: PointerEvent<HTMLElement>) => {
    const key = `erase-${newId()}`
    const eraseAt = (x: number, y: number) => {
      const id = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-clip]')?.dataset.clip
      if (id) edit('delete clips', (p) => removeClips(p, new Set([id])), key)
    }
    eraseAt(event.clientX, event.clientY)
    start(event, { onMove: ({ x, y }) => eraseAt(x, y) })
  }

  const beginFrame = (event: PointerEvent<HTMLElement>, point: Point) => {
    const before = event.shiftKey ? useSong.getState().selection : new Set<string>()
    if (!event.shiftKey) selectClips([])
    const hide = () => frame.current?.style.setProperty('display', 'none')
    start(event, {
      onMove: ({ tick, height }) => {
        const { project } = useProject.getState()
        if (!project) return
        const [from, to] = [Math.min(tick, point.tick), Math.max(tick, point.tick)]
        const [top, bottom] = [
          Math.max(0, Math.min(height, point.height)),
          Math.max(height, point.height),
        ]
        const { scale } = useSong.getState()
        Object.assign(frame.current?.style ?? {}, {
          display: 'block',
          left: `${from * scale}px`,
          width: `${(to - from) * scale}px`,
          top: `${top}px`,
          height: `${bottom - top}px`,
        })
        const rows = new Set(
          currentLanes().flatMap((lane) =>
            lane.kind === 'row' && lane.top < bottom && lane.top + lane.height > top
              ? [lane.row.id]
              : [],
          ),
        )
        const inside = project.arrangement.clips.filter(
          (clip) => rows.has(clip.rowId) && clip.start < to && clipEnd(project, clip) > from,
        )
        selectClips([...before, ...inside.map((clip) => clip.id)])
      },
      onEnd: hide,
    })
  }

  /** Where the knife would cut. */
  const cutAt = (clip: Clip, point: Point): number | null => {
    const context = songContext()
    if (!context) return null
    const at = snapTo(point.tick, context.snap, point.free)
    return at > clip.start && at < clipEnd(context.project, clip) ? at : null
  }

  const clipUnder = (target: EventTarget | null): Clip | undefined => {
    const { project } = useProject.getState()
    const id = target instanceof Element && target.closest<HTMLElement>('[data-clip]')?.dataset.clip
    return project && id ? findClip(project, id) : undefined
  }

  const showKnife = (event: PointerEvent<HTMLElement>) => {
    const line = knife.current
    if (!line) return
    const clip = useSong.getState().tool === 'cut' ? clipUnder(event.target) : undefined
    const at = clip ? cutAt(clip, pointOf(event)) : null
    const lane = clip && currentLanes().find((l) => l.kind === 'row' && l.row.id === clip.rowId)
    line.style.display = at === null || !lane ? 'none' : 'block'
    if (at === null || !lane) return
    line.style.transform = `translate(${at * useSong.getState().scale}px, ${lane.top}px)`
    line.style.height = `${lane.height}px`
  }

  /** A double-click takes a point away, or puts one where the pointer is. */
  const onCurve = (clip: AutomationClip, target: Element | null, point: Point) => {
    const held = pointUnder(target)
    if (held !== null) {
      edit('remove point', (p) => removePoint(p, clip.id, held))
      return
    }
    const { project } = useProject.getState()
    const spec = project && knobOf(project, clip.target)
    const lane = currentLanes().find((l): l is RowLane => l.kind === 'row' && l.row.id === clip.rowId)
    if (!spec || !lane) return
    const box = curveBox(lane)
    const at = snapTo(point.tick, pointGrid(), point.free) - clip.start + clip.offset
    const value = valueIn(spec, 1 - (point.height - box.top) / box.height)
    edit('add point', (p) =>
      insertPoint(p, clip.id, clamp(at, clip.offset, clip.offset + clip.length), value),
    )
  }

  const gestures = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (drag.current) return
      const point = pointOf(event)
      const { tool } = useSong.getState()
      if (event.button === 2) {
        const clip = clipUnder(event.target)
        const held = pointUnder(event.target)
        if (!clip || held === null) return beginErasing(event)
        edit('remove point', (p) => removePoint(p, clip.id, held))
        return
      }
      if (event.button !== 0) return
      const clip = clipUnder(event.target)
      const lane = rowAt(currentLanes(), point.height)
      if (!lane) return
      if (clip && tool === 'cut') {
        const at = cutAt(clip, point)
        if (at === null) announce('Too close to the end of the clip. Hold Alt to cut anywhere')
        else edit('split clips', (p) => splitClips(p, new Set([clip.id]), at))
        return
      }
      if (clip) {
        const edge = (event.target as Element).closest<HTMLElement>('[data-edge]')?.dataset.edge
        if (clip.type === 'automation') {
          const held = pointUnder(event.target)
          const isLine = (event.target as Element).matches('[data-line]')
          if (isLine && event.altKey) return beginBend(event, clip, lane, point)
          if (held !== null || isLine) return beginPoint(event, clip, lane, point, held)
        }
        if (edge === 'start' || edge === 'end') return beginResizing(event, clip, edge, point)
        return beginMoving(event, clip, lane, point)
      }
      const drawn = currentLanes().find((l) => point.height >= l.top && point.height < l.top + l.height)
      if (tool === 'draw' && !event.ctrlKey && !event.metaKey && drawn?.kind === 'row') {
        return beginPlacing(event, drawn, point)
      }
      beginFrame(event, point)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const current = drag.current
      if (!current) return showKnife(event)
      if (event.pointerId !== current.pointerId) return
      const { clientX, clientY, altKey, shiftKey } = event
      current.last = { clientX, clientY, altKey, shiftKey }
      const { x, y } = current.origin
      if (!current.moved && Math.hypot(event.clientX - x, event.clientY - y) < SLOP) return
      current.moved = true
      current.onMove(pointOf(current.last))
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const current = drag.current
      if (event.pointerId !== current?.pointerId) return
      drag.current = null
      current.onEnd?.(current.moved, true)
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      const current = drag.current
      if (event.pointerId !== current?.pointerId) return
      drag.current = null
      current.onEnd?.(current.moved, false)
    },
    onPointerLeave: () => knife.current?.style.setProperty('display', 'none'),
    onContextMenu: (event: MouseEvent) => event.preventDefault(),
    onDoubleClick(event: MouseEvent<HTMLElement>) {
      // The stage holds the pointer since the press, so it is also the target of the click.
      const target = document.elementFromPoint(event.clientX, event.clientY)
      const clip = clipUnder(target)
      if (!clip || useSong.getState().tool === 'cut') return
      if (clip.type === 'automation') return onCurve(clip, target, pointOf(event))
      if (clip.id === placed.current.id && performance.now() - placed.current.at < PLACING) return
      openClip(clip.id)
    },
  }
  return { frame, knife, gestures }
}
