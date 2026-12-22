import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { lowestKey, PIANO_KEYS, useKeyLabels } from '../../app/keyboard'
import { useHeld } from '../../app/playing'
import { engine } from '../../app/services'
import { snapTicks } from '../../app/rollActions'
import { laneSwing } from '../../core/grid'
import type { Note, Pattern, Project, Track } from '../../core/schema'
import { patternTicks, removeSwing } from '../../core/timing'
import { findSound } from '../../library/catalog'
import { useRoll } from '../../state/rollStore'
import { useSettings } from '../../state/settingsStore'
import { useView } from '../../state/viewStore'
import { NoteList } from './NoteList'
import { paint, readPalette, type Marquee, type Palette } from './paint'
import { useRollGestures } from './useRollGestures'
import {
  centreOn,
  confine,
  fit,
  FORCE_HEIGHT,
  KEYS_WIDTH,
  reveal,
  RULER_HEIGHT,
  showsAny,
  xOf,
  zoom,
  type Viewport,
} from './viewport'
import { setViewport, useViewport } from './viewportStore'

interface Props {
  project: Project
  pattern: Pattern
  track: Track
}

const NO_NOTES: readonly Note[] = []
const NOTHING: ReadonlySet<never> = new Set()
const NO_LETTERS: ReadonlyMap<number, string> = new Map()
/** A lower limit for the flash of a key, so that short notes are seen as well. */
const SHORTEST_FLASH = 120

interface Sounding {
  noteId: string
  pitch: number
  until: number
}

/** The notes themselves: piano on the left, grid, and the force of each note below. */
export function RollStage({ project, pattern, track }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const view = useViewport()
  const { selection, cursor, cursorPitch, noteLength, octave } = useRoll()
  const { keyStrip, stepInput } = useSettings()
  const labels = useKeyLabels()
  const snap = useView((s) => s.snap)
  const showGhosts = useView((s) => s.ghosts)
  const held = useHeld((s) => s.keys)
  const [hoverPitch, setHoverPitch] = useState<number | null>(null)
  const [marquee, setMarquee] = useState<Marquee | null>(null)
  const [focused, setFocused] = useState(false)
  const [sounding, setSounding] = useState<readonly Sounding[]>([])
  const palette = usePalette()
  const gestures = useRollGestures(canvas, { onMarquee: setMarquee, onHover: setHoverPitch })

  const { timeSignature } = project
  const notes = pattern.lanes[track.id] ?? NO_NOTES
  const end = patternTicks(pattern, timeSignature)
  const home = findSound(track.instrument.soundId)?.rootPitch ?? 60

  // Size, and a first look at the whole pattern.
  const latest = useRef({ end, notes, home })
  useLayoutEffect(() => {
    latest.current = { end, notes, home }
  })
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const measure = () => {
      const old = useViewport.getState()
      const next = {
        ...old,
        width: Math.max(0, element.clientWidth - KEYS_WIDTH),
        height: Math.max(0, element.clientHeight - RULER_HEIGHT - FORCE_HEIGHT),
      }
      const { end, notes, home } = latest.current
      setViewport(old.scale === 0 ? fit(next, end, notes, home) : confine(next, end))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Another pattern may be shorter, another track may play three octaves lower.
  useLayoutEffect(() => {
    const v = useViewport.getState()
    if (v.width === 0) return
    const { notes, home } = latest.current
    const visible = notes.length
      ? showsAny(v, notes)
      : Math.abs(v.top + v.height / 2 - (127.5 - home) * v.row) < v.height / 2
    setViewport(confine(visible ? v : centreOn(v, notes, home), end))
  }, [track.id, pattern.id, end])

  // The cursor moves with the keyboard, also to places that are not on the screen.
  useEffect(
    () =>
      useRoll.subscribe((now, before) => {
        const v = useViewport.getState()
        if (v.width === 0) return
        const moved = now.cursor !== before.cursor
        const turned = now.cursorPitch !== before.cursorPitch
        const pitch = turned ? now.cursorPitch : null
        if (moved || turned) setViewport(reveal(v, latest.current.end, now.cursor, pitch))
      }),
    [],
  )

  const letters = useMemo(() => {
    if (!keyStrip) return NO_LETTERS
    const low = lowestKey(track.instrument.soundId, octave)
    return new Map(PIANO_KEYS.map((code, step) => [low + step, labels[code] ?? '']))
  }, [keyStrip, track.instrument.soundId, octave, labels])

  const ghosts = useMemo(
    () =>
      showGhosts
        ? project.tracks.flatMap((other) =>
            other.id !== track.id &&
            findSound(other.instrument.soundId)?.pitched &&
            pattern.lanes[other.id]?.length
              ? [{ color: other.color, notes: pattern.lanes[other.id]! }]
              : [],
          )
        : [],
    [showGhosts, project.tracks, pattern.lanes, track.id],
  )
  const lit = useMemo(
    () =>
      new Set([
        ...sounding.map((s) => s.pitch),
        ...held.filter((k) => k.trackId === track.id).map((k) => k.pitch),
      ]),
    [sounding, held, track.id],
  )
  const playing = useMemo(() => new Set(sounding.map((s) => s.noteId)), [sounding])

  useLayoutEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || view.width === 0) return
    const ratio = Math.min(3, devicePixelRatio || 1)
    const width = KEYS_WIDTH + view.width
    const height = RULER_HEIGHT + view.height + FORCE_HEIGHT
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)]
    if (element.width !== w || element.height !== h) {
      element.width = w
      element.height = h
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    paint(
      context,
      {
        view,
        notes,
        color: track.color,
        ghosts,
        selection,
        key: project.key,
        timeSignature,
        end,
        grid: snap === 'off' ? 120 : snapTicks(snap, timeSignature),
        cursor,
        cursorPitch,
        cursorLength: noteLength,
        focused: focused || (keyStrip && stepInput),
        letters,
        lit: lit.size ? lit : NOTHING,
        playing: playing.size ? playing : NOTHING,
        hoverPitch,
        marquee,
      },
      palette,
    )
  })

  const swing = laneSwing(project, pattern, track.id)
  useEffect(() => {
    let current: readonly Sounding[] = []
    let wasInside = false
    const stop = engine.onFrame(({ playing: runs, tick, hits }) => {
      const now = performance.now()
      const started = hits
        .filter((hit) => hit.trackId === track.id)
        .map((hit) => ({
          noteId: hit.noteId,
          pitch: hit.pitch,
          until: now + Math.max(SHORTEST_FLASH, hit.seconds * 1000),
        }))
      const alive = current.filter((s) => s.until > now && (runs || s.noteId === ''))
      if (started.length || alive.length !== current.length) {
        current = [...alive, ...started]
        setSounding(current)
      }

      const head = playhead.current
      if (!head) return
      const v = useViewport.getState()
      // The song plays something else.
      if (tick === null) {
        head.style.opacity = '0'
        wasInside = false
        return
      }
      const at = removeSwing(tick, swing)
      const x = xOf(v, at)
      const inside = x >= KEYS_WIDTH - 1 && x <= KEYS_WIDTH + v.width
      head.style.opacity = (runs || tick > 0) && inside ? '1' : '0'
      head.style.transform = `translateX(${x}px)`
      // Turns the page when the playhead walks out, but not if it was out of sight already.
      if (runs && wasInside && !inside) {
        setViewport(confine({ ...v, left: at }, latest.current.end))
      }
      wasInside = inside
    })
    return () => {
      stop()
      setSounding([])
    }
  }, [track.id, swing])

  // React listens to wheel events passively, which would let the browser zoom the page.
  const onWheel = useCallback((event: WheelEvent) => {
    event.preventDefault()
    const v = useViewport.getState()
    const { end } = latest.current
    const box = canvas.current!.getBoundingClientRect()
    const unit = event.deltaMode === 1 ? 24 : 1
    const [dx, dy] = [event.deltaX * unit, event.deltaY * unit]
    const strength = 2 ** (-dy / 240)
    let next: Viewport
    if (event.ctrlKey || event.metaKey) {
      next = zoom(v, end, event.clientX - box.left, event.clientY - box.top, strength, 1)
    } else if (event.altKey) {
      next = zoom(v, end, event.clientX - box.left, event.clientY - box.top, 1, strength)
    } else {
      const [sideways, down] = event.shiftKey ? [dy || dx, 0] : [dx, dy]
      next = confine({ ...v, left: v.left + sideways / v.scale, top: v.top + down }, end)
    }
    setViewport(next)
  }, [])
  useEffect(() => {
    const element = canvas.current
    element?.addEventListener('wheel', onWheel, { passive: false })
    return () => element?.removeEventListener('wheel', onWheel)
  }, [onWheel])

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div ref={frame} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <canvas
          ref={canvas}
          tabIndex={0}
          role="application"
          aria-label={`Piano roll of ${track.name}`}
          aria-describedby="roll-notes"
          aria-keyshortcuts="Enter ArrowUp ArrowDown ArrowLeft ArrowRight Delete"
          data-stage
          data-roll
          data-scale={view.scale}
          data-row={view.row}
          data-left={view.left}
          data-top={view.top}
          className="absolute inset-0 size-full touch-none -outline-offset-2"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...gestures}
        />
        <div
          ref={playhead}
          data-playhead
          className="pointer-events-none absolute top-0 bottom-0 left-0 w-px bg-ink opacity-0"
        />
      </div>
      <PitchScroll view={view} end={end} />
      <NoteList id="roll-notes" notes={notes} project={project} end={end} selection={selection} />
    </div>
  )
}

function usePalette(): Palette {
  const [palette, setPalette] = useState(readPalette)
  useEffect(() => {
    const observer = new MutationObserver(() => setPalette(readPalette()))
    observer.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    // The first text on a canvas does not wait for the web font.
    void document.fonts?.ready.then(() => setPalette(readPalette()))
    return () => observer.disconnect()
  }, [])
  return palette
}

/** Scrolls through the octaves, for everybody without a wheel. */
function PitchScroll({ view, end }: { view: Viewport; end: number }) {
  const drag = useRef<{ y: number; top: number } | null>(null)
  const total = 128 * view.row
  const room = view.height || 1
  return (
    <div
      className="relative w-3 shrink-0 touch-none border-l border-line bg-well"
      style={{ marginTop: RULER_HEIGHT, marginBottom: FORCE_HEIGHT }}
      data-hint="Scroll through the octaves. The wheel does it too"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const box = event.currentTarget.getBoundingClientRect()
        const at = ((event.clientY - box.top) / room) * total
        const inThumb = at >= view.top && at <= view.top + room
        const top = inThumb ? view.top : at - room / 2
        drag.current = { y: event.clientY, top }
        setViewport(confine({ ...view, top }, end))
      }}
      onPointerMove={(event) => {
        const d = drag.current
        if (d)
          setViewport(confine({ ...view, top: d.top + ((event.clientY - d.y) / room) * total }, end))
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div
        className="absolute inset-x-[2px] rounded-xs bg-raised"
        style={{ top: `${(view.top / total) * 100}%`, height: `${Math.min(1, room / total) * 100}%` }}
      />
    </div>
  )
}
