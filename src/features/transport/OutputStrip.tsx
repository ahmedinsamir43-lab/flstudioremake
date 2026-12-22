import { useEffect, useRef } from 'react'
import { engine } from '../../app/services'
import { clamp } from '../../core/timing'

const WIDTH = 200
const HEIGHT = 36
const COLUMN = 2
const FLOOR_DB = -42

/**
 * The last seconds of the master output, drawn as a strip of steel that takes
 * on colour where it was hit hard. Doubles as the peak meter.
 */
export function OutputStrip() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const readout = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    const ratio = Math.min(2, Math.ceil(devicePixelRatio))
    element.width = WIDTH * ratio
    element.height = HEIGHT * ratio

    const count = WIDTH / COLUMN
    const history = new Float32Array(count)
    let palette: string[] = []
    let theme: string | undefined
    let held = -Infinity
    let heldUntil = 0

    const draw = () => {
      if (theme !== document.documentElement.dataset.theme) {
        theme = document.documentElement.dataset.theme
        const style = getComputedStyle(document.documentElement)
        palette = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => style.getPropertyValue(`--heat-${n}`))
      }
      context.clearRect(0, 0, element.width, element.height)
      for (let i = 0; i < count; i++) {
        const level = history[i]!
        if (level <= 0) continue
        // Squared, because decibels alone make everything look equally loud.
        const height = Math.max(1, level ** 2 * HEIGHT)
        context.fillStyle = palette[Math.min(7, Math.floor(level ** 2 * 8))]!
        context.fillRect(
          i * COLUMN * ratio,
          ((HEIGHT - height) / 2) * ratio,
          (COLUMN - 0.5) * ratio,
          height * ratio,
        )
      }
    }

    return engine.onFrame(() => {
      const { left, right } = engine.readMeter()
      const peak = Math.max(left, right)
      history.copyWithin(0, 1)
      history[count - 1] = clamp((peak - FLOOR_DB) / -FLOOR_DB, 0, 1)
      draw()

      const now = performance.now()
      if (peak > held || now > heldUntil) {
        held = peak
        heldUntil = now + 1200
        if (readout.current) {
          readout.current.textContent = held < -60 ? '-∞' : held.toFixed(1)
        }
      }
    })
  }, [])

  return (
    <div
      className="flex items-center gap-2.5"
      role="img"
      aria-label="Output level"
      data-hint="What leaves the speakers: loudness over the last seconds and the highest peak in dB"
    >
      <canvas ref={canvas} className="rounded-sm bg-well max-[72rem]:hidden" style={{ width: WIDTH, height: HEIGHT }} />
      <span className="tabular w-11 text-right text-sm text-ink-2">
        <span ref={readout}>-∞</span>
      </span>
    </div>
  )
}
