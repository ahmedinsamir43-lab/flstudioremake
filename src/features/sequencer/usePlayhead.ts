import { useEffect, type RefObject } from 'react'
import { engine } from '../../app/services'
import { TICKS_PER_STEP } from '../../core/schema'
import { removeSwing } from '../../core/timing'

/**
 * Moves the playhead and flashes the pads that sound. Runs in the engine's
 * animation loop and writes to the DOM directly: while a beat plays, React
 * renders nothing.
 *
 * Inside `root`, `[data-playhead]` is moved over the column of the current step
 * as given by the cells of `[data-ruler]`, and hits are found by `[data-note]`, a roll part by part.
 */
export function usePlayhead(root: RefObject<HTMLElement | null>, swing: number, follow = false) {
  useEffect(() => {
    let shown = -1
    let hidden = true
    return engine.onFrame(({ playing, tick, hits }) => {
      const container = root.current
      const head = container?.querySelector<HTMLElement>('[data-playhead]')
      if (!container || !head) return

      for (const hit of hits) {
        if (!hit.noteId) continue
        const fill = container.querySelectorAll(`[data-note="${hit.noteId}"]`)[hit.part]
        fill?.animate([{ opacity: 1 }, { opacity: 0 }], {
          pseudoElement: '::after',
          duration: 260,
          easing: 'ease-out',
        })
      }

      const visible = tick !== null && (playing || tick > 0)
      const step = visible ? Math.floor(removeSwing(tick, swing) / TICKS_PER_STEP) : -1
      if (step === shown && hidden === !visible) return
      shown = step
      hidden = !visible
      head.style.opacity = visible ? '1' : '0'
      const cell = container.querySelector<HTMLElement>(`[data-ruler] [data-step="${step}"]`)
      for (const lit of container.querySelectorAll('[data-ruler] [data-current]')) {
        lit.removeAttribute('data-current')
      }
      if (!cell) return
      cell.setAttribute('data-current', '')
      head.style.width = `${cell.offsetWidth}px`
      head.style.transform = `translateX(${cell.offsetLeft}px)`
      if (follow) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }, [root, swing, follow])
}
