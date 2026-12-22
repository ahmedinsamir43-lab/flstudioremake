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
import { newId } from '../../core/id'
import type { Clip } from '../../core/schema'
import { clipEnd, findClip } from '../../core/song'
import { clamp } from '../../core/timing'
import { edit, selectActivePattern, selectPattern, tryOut, useProject } from '../../state/projectStore'
import { selectClips, setSong, useSong } from '../../state/songStore'
import { announce } from '../../ui/hint'
import { headWidth, lanesOf, rowAt, type Lane, type RowLane } from './layout'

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
}

interface Drag {
  pointerId: number
  origin: Point
  moved: boolean
  last: { clientX: number; clientY: number; altKey: boolean }
  onMove: (point: Point) => void
  /** `done` is false if the browser took the pointer away, to scroll for example. */
  onEnd?: (moved: boolean, done: boolean) => void
}

type Box = RefObject<HTMLDivElement | null>

const snapTo = (tick: number, snap: number, free: boolean) =>
  free || snap === 1 ? Math.round(tick) : Math.round(tick / snap) * snap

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

  const pointOf = ({ clientX, clientY, altKey }: Drag['last']): Point => {
    const box = stage.current!.getBoundingClientRect()
    return {
      x: clientX,
      y: clientY,
      tick: Math.max(0, (clientX - box.left) / useSong.getState().scale),
      height: clientY - box.top,
      free: altKey,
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
    const last = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey }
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

  const gestures = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (drag.current) return
      const point = pointOf(event)
      const { tool } = useSong.getState()
      if (event.button === 2) return beginErasing(event)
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
      current.last = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey }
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
      const clip = clipUnder(document.elementFromPoint(event.clientX, event.clientY))
      if (!clip || useSong.getState().tool === 'cut') return
      if (clip.id === placed.current.id && performance.now() - placed.current.at < PLACING) return
      openClip(clip.id)
    },
  }
  return { frame, knife, gestures }
}
