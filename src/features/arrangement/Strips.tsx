import { Ellipsis } from 'lucide-react'
import { memo, type PointerEvent } from 'react'
import { engine } from '../../app/services'
import {
  cutSection,
  duplicateSection,
  placeSection,
  removeSection,
  setLoop,
  updateSection,
} from '../../core/arrangement'
import { newId } from '../../core/id'
import type { Arrangement, Section } from '../../core/schema'
import { edit, tryOut } from '../../state/projectStore'
import { useSong } from '../../state/songStore'
import { ColorChoice } from '../../ui/ColorChoice'
import { cx } from '../../ui/cx'
import { followPointer } from '../../ui/drag'
import { EditableText } from '../../ui/EditableText'
import { trackStyle } from '../../ui/force'
import { Menu } from '../../ui/Menu'
import { px } from './ClipView'
import { LOOP_HEIGHT, numberEvery, RULER_HEIGHT, SECTIONS_HEIGHT } from './layout'

/** The three strips above the clips: parts of the song, what repeats, and the bars. */

const SLOP = 4

/** Tick under the pointer. All strips begin with the song and scroll with it. */
const tickIn = (strip: Element, clientX: number) =>
  Math.max(0, (clientX - strip.getBoundingClientRect().left) / useSong.getState().scale)

const stripOf = (event: PointerEvent<Element>) => event.currentTarget.closest('[data-strip]')!

type Grip = 'start' | 'end' | 'whole'
interface Span {
  start: number
  end: number
}

/** Pulls a span by one end or as a whole, from bar to bar. */
function pullSpan(
  event: PointerEvent<Element>,
  span: Span,
  grip: Grip,
  bar: number,
  onChange: (span: Span) => void,
) {
  const strip = stripOf(event)
  const from = tickIn(strip, event.clientX)
  let moved = false
  return {
    onMove: (next: globalThis.PointerEvent) => {
      if (!moved && Math.abs(next.clientX - event.clientX) < SLOP) return
      moved = true
      const by = Math.round((tickIn(strip, next.clientX) - from) / bar) * bar
      if (grip === 'start')
        onChange({ ...span, start: Math.min(Math.max(0, span.start + by), span.end - bar) })
      else if (grip === 'end') onChange({ ...span, end: Math.max(span.end + by, span.start + bar) })
      else {
        const start = Math.max(0, span.start + by)
        onChange({ start, end: start + span.end - span.start })
      }
    },
    hasMoved: () => moved,
  }
}

const gripOf = (event: PointerEvent<Element>): Grip => {
  const edge = (event.target as Element).closest<HTMLElement>('[data-edge]')?.dataset.edge
  return edge === 'start' || edge === 'end' ? edge : 'whole'
}

const Edges = () => (
  <>
    <span data-edge="start" className="absolute inset-y-0 left-0 w-[min(7px,25%)] cursor-ew-resize" />
    <span data-edge="end" className="absolute inset-y-0 right-0 w-[min(7px,25%)] cursor-ew-resize" />
  </>
)

export const Sections = memo(function Sections({
  sections,
  bar,
}: {
  sections: readonly Section[]
  bar: number
}) {
  return (
    <div
      data-strip
      role="group"
      aria-label="Sections"
      className="relative"
      style={{ height: SECTIONS_HEIGHT }}
      data-hint="Parts of the song. Add one with Section in the toolbar"
    >
      {sections.map((section) => (
        <SectionBlock key={section.id} section={section} bar={bar} />
      ))}
    </div>
  )
})

function SectionBlock({ section, bar }: { section: Section; bar: number }) {
  const { id, name, color, start, length } = section
  const bars = Math.round((length / bar) * 100) / 100
  return (
    <div
      data-section={name}
      className="group absolute inset-y-0.5 flex cursor-grab items-center overflow-clip rounded-xs bg-track text-on-track"
      style={{ ...trackStyle(color), left: px(start), width: `calc(${px(length)} - 1px)` }}
      data-hint={`${name}, ${bars === 1 ? '1 bar' : `${bars} bars`}. Click to go there, drag to move, pull an edge to change the length`}
      onContextMenu={(event) => {
        event.preventDefault()
        event.currentTarget.querySelector<HTMLElement>('[aria-haspopup]')?.click()
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest('button, input, [popover]')) return
        const key = `section-${newId()}`
        const pull = pullSpan(event, { start, end: start + length }, gripOf(event), bar, (span) =>
          tryOut('move section', (p) => placeSection(p, id, span), key),
        )
        followPointer(event, pull.onMove, (done) => {
          if (done && !pull.hasMoved()) engine.seek(start)
        })
      }}
    >
      <EditableText
        value={name}
        label="Section name"
        className="sticky left-[calc(var(--head)+2px)] min-w-0 px-1.5 text-sm font-medium"
        onCommit={(next) => edit('section name', (p) => updateSection(p, id, { name: next }))}
      />
      <Edges />
      <span className="sticky right-1 ml-auto shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100">
        <Menu
          items={[
            {
              label: 'Duplicate with its clips',
              onSelect: () => edit('duplicate section', (p) => duplicateSection(p, id)),
            },
            {
              label: 'Repeat this section',
              onSelect: () => {
                edit('loop', (p) => setLoop(p, { start, end: start + length }))
                engine.setLoop(true)
              },
            },
            {
              label: 'Remove the label',
              onSelect: () => edit('remove section', (p) => removeSection(p, id)),
            },
            {
              label: 'Delete with its clips',
              danger: true,
              onSelect: () => edit('delete section', (p) => cutSection(p, id)),
            },
          ]}
          footer={
            <ColorChoice
              label="Section colour"
              value={color}
              onChange={(next) => edit('section colour', (p) => updateSection(p, id, { color: next }))}
            />
          }
          trigger={(props) => (
            <button
              type="button"
              aria-label={`More for ${name}`}
              data-hint={`More for ${name}: duplicate it, repeat it, change its colour`}
              className="flex h-4 w-5 items-center justify-center rounded-xs bg-on-track/20"
              {...props}
            >
              <Ellipsis size={14} strokeWidth={2} />
            </button>
          )}
        />
      </span>
    </div>
  )
}

interface LoopProps {
  loop: Arrangement['loop']
  bar: number
  /** The loop button in the transport. */
  on: boolean
}

export const LoopStrip = memo(function LoopStrip({ loop, bar, on }: LoopProps) {
  const isBlock = (event: PointerEvent<Element>) =>
    (event.target as Element).closest('[data-loop]') !== null
  return (
    <div
      data-strip
      role="group"
      aria-label="Loop range"
      className="relative cursor-crosshair touch-none bg-well"
      style={{ height: LOOP_HEIGHT }}
      data-hint={
        loop
          ? 'This part repeats. Drag to choose another one, double-click to repeat the whole song'
          : 'The whole song repeats. Drag here to choose a part of it'
      }
      onDoubleClick={() => edit('loop', (p) => setLoop(p, null))}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        const key = `loop-${newId()}`
        const change = (span: Span) => {
          tryOut('loop', (p) => setLoop(p, span), key)
          // Who draws a loop wants to hear it repeat.
          engine.setLoop(true)
        }
        if (loop && isBlock(event)) {
          const pull = pullSpan(event, loop, gripOf(event), bar, change)
          followPointer(event, pull.onMove)
          return
        }
        const strip = event.currentTarget
        const from = tickIn(strip, event.clientX)
        followPointer(event, (next) => {
          if (Math.abs(next.clientX - event.clientX) < SLOP) return
          const to = tickIn(strip, next.clientX)
          change({
            start: Math.floor(Math.min(from, to) / bar) * bar,
            end: Math.ceil(Math.max(from, to) / bar) * bar,
          })
        })
      }}
    >
      {loop && (
        <div
          data-loop
          className={cx(
            'absolute inset-y-0.5 cursor-grab rounded-[2px]',
            on ? 'bg-accent' : 'bg-ink-3 opacity-50',
          )}
          style={{ left: px(loop.start), width: px(loop.end - loop.start) }}
        >
          <Edges />
        </div>
      )}
    </div>
  )
})

interface BarsProps {
  /** Ticks that are shown. */
  total: number
  bar: number
}

/** Click to go there. */
export const BarRuler = memo(function BarRuler({ total, bar }: BarsProps) {
  const scale = useSong((s) => s.scale)
  const every = numberEvery(bar * scale)
  const count = Math.ceil(total / bar / every)
  const go = (strip: Element, event: { clientX: number; altKey: boolean }) => {
    const tick = tickIn(strip, event.clientX)
    const beat = bar * scale > 80 ? 480 : bar
    engine.seek(event.altKey ? tick : Math.round(tick / beat) * beat)
  }
  return (
    <div
      data-strip
      data-song-ruler
      className="relative touch-none"
      style={{ height: RULER_HEIGHT }}
      data-hint="Click to play from here. Home goes back to the start"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        const strip = event.currentTarget
        go(strip, event)
        followPointer(event, (next) => go(strip, next))
      }}
    >
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="tabular pointer-events-none absolute top-0 bottom-0 border-l border-grid-bar pl-1 font-stamp text-sm leading-[1.375rem] text-ink-3"
          style={{ left: px(i * every * bar) }}
        >
          {i * every + 1}
        </span>
      ))}
    </div>
  )
})
