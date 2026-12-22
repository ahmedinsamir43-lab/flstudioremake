import { useEffect, useEffectEvent, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import type { Follow } from '../../app/automation'
import { engine } from '../../app/services'
import { faderLevel, faderPlace, formatDb } from '../../core/gain'
import { GAIN_MAX_DB, GAIN_MIN_DB } from '../../core/schema'
import { clamp } from '../../core/timing'
import { openContextMenu } from '../../ui/ContextMenu'
import { cx } from '../../ui/cx'
import { followPointer } from '../../ui/drag'
import type { MenuItem } from '../../ui/Menu'
import { MARKS } from './format'

/** Decibels a second by which a meter falls. Fast enough to follow, slow enough to read. */
const FALL = 34
const HOLD_MS = 1500
let gestureCount = 0

interface Props {
  channelId: string
  name: string
  gainDb: number
  /** Set while the song moves the fader. */
  follow?: Follow
  menu: readonly MenuItem[]
  onChange: (gainDb: number, gesture: string) => void
}

const short = (db: number) => (db <= GAIN_MIN_DB ? '-∞' : db.toFixed(1))

/** Fader, meter and highest peak of a channel, all on the same scale. */
export function LevelColumn({ channelId, name, gainDb, follow, menu, onChange }: Props) {
  const rail = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLSpanElement>(null)
  const cap = useRef<HTMLSpanElement>(null)
  const level = useRef<HTMLSpanElement>(null)
  const covers = useRef<(HTMLSpanElement | null)[]>([])

  useEffect(() => {
    const element = rail.current
    if (!element) return
    let isVisible = false
    const observer = new IntersectionObserver(([entry]) => (isVisible = entry?.isIntersecting ?? false))
    observer.observe(element)
    const shown = [-Infinity, -Infinity]
    let held = -Infinity
    let heldUntil = 0
    let last = performance.now()

    const stop = engine.onFrame(() => {
      if (!isVisible) return
      const now = performance.now()
      const fallen = (FALL * Math.min(200, now - last)) / 1000
      last = now
      const { left, right } = engine.readMeter(channelId)
      ;[left, right].forEach((level, side) => {
        shown[side] = Math.max(level, shown[side]! - fallen, GAIN_MIN_DB)
        const cover = covers.current[side]
        if (cover) cover.style.transform = `scaleY(${1 - faderPlace(shown[side]!)})`
      })
      const peak = Math.max(left, right)
      if (peak < held && now < heldUntil) return
      held = peak
      heldUntil = now + HOLD_MS
      const text = readout.current
      if (!text) return
      text.textContent = peak < GAIN_MIN_DB ? '-∞' : peak.toFixed(1)
      text.toggleAttribute('data-over', peak > 0)
    })
    return () => {
      observer.disconnect()
      stop()
    }
  }, [channelId])

  const draw = useEffectEvent((moved: number | null) => {
    const shown = moved ?? gainDb
    if (cap.current) cap.current.style.bottom = `${faderPlace(shown) * 100}%`
    if (level.current) level.current.textContent = short(shown)
  })
  const isMoved = follow !== undefined
  useEffect(() => {
    if (!follow) return
    const stop = follow((moved) => draw(moved))
    return () => {
      stop()
      draw(null)
    }
  }, [follow])

  const set = (next: number, gesture: string) => {
    const snapped = clamp(Math.round(next * 10) / 10, GAIN_MIN_DB, GAIN_MAX_DB)
    if (snapped !== gainDb) onChange(snapped, gesture)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const height = rail.current?.clientHeight
    if (event.button !== 0 || !height) return
    const gesture = `fader-${++gestureCount}`
    let { clientY } = event
    let place = faderPlace(gainDb)
    followPointer(event, (move) => {
      place += ((clientY - move.clientY) / height) * (move.shiftKey ? 0.2 : 1)
      clientY = move.clientY
      set(faderLevel(place), gesture)
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowUp: 0.5, ArrowDown: -0.5, PageUp: 6, PageDown: -6 }[event.key]
    if (by === undefined) return
    event.preventDefault()
    event.stopPropagation()
    set(gainDb + by, `fader-key-${channelId}`)
  }

  return (
    <div className="flex min-h-36 flex-1 flex-col">
      <div
        className="tabular flex h-6 shrink-0 items-center justify-between px-2 text-xs"
        data-hint={`Volume of ${name}, and the highest peak behind the fader. Above 0 the master turns it down`}
      >
        <span ref={level} className={isMoved ? 'text-accent' : 'text-ink-2'}>
          {short(gainDb)}
        </span>
        <span ref={readout} className="text-ink-3 data-over:text-record">
          -∞
        </span>
      </div>
      <div className="flex min-h-0 flex-1 justify-center gap-1 px-1.5 py-2">
        <div className="tabular relative w-5 text-right text-xs leading-none text-ink-3" aria-hidden>
          {MARKS.map((mark) => (
            <span
              key={mark}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: `${faderPlace(mark) * 100}%` }}
            >
              {Math.abs(mark)}
            </span>
          ))}
        </div>
        <div
          ref={rail}
          role="slider"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`${name} volume`}
          aria-valuemin={GAIN_MIN_DB}
          aria-valuemax={GAIN_MAX_DB}
          aria-valuenow={gainDb}
          aria-valuetext={formatDb(gainDb)}
          data-hint={`Volume of ${name}: ${formatDb(gainDb)}. ${isMoved ? 'The song moves it. ' : ''}Drag up or down, Shift for fine steps, double-click for 0 dB, right-click for more`}
          onContextMenu={(event) => openContextMenu(event, menu)}
          onPointerDown={onPointerDown}
          onDoubleClick={() => set(0, `fader-reset-${++gestureCount}`)}
          onKeyDown={onKeyDown}
          className="relative w-8 cursor-ns-resize touch-none rounded-sm"
        >
          <span className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-well" />
          {MARKS.map((mark) => (
            <span
              key={mark}
              className={cx('absolute left-0.5 h-px w-1.5', mark === 0 ? 'bg-ink-2' : 'bg-edge')}
              style={{ bottom: `${faderPlace(mark) * 100}%` }}
            />
          ))}
          <span ref={cap} className="fader-cap" style={{ bottom: `${faderPlace(gainDb) * 100}%` }} />
        </div>
        <div className="flex w-3.5 gap-0.5" aria-hidden>
          {[0, 1].map((side) => (
            <span key={side} className="level-meter relative flex-1 overflow-hidden rounded-xs">
              <span
                ref={(element) => {
                  covers.current[side] = element
                }}
                className="absolute inset-0 origin-top bg-well"
              />
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
