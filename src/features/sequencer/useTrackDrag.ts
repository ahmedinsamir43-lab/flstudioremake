import type { PointerEvent } from 'react'
import { moveTrack } from '../../core/commands'
import { edit } from '../../state/projectStore'

/** Movement in pixels before a press on a track head becomes a drag. */
const SLOP = 6
let dragCount = 0

/**
 * Sorts tracks by dragging a head up or down. The list reorders under the
 * pointer, and the whole drag is one undo step.
 *
 * Listens on the window, because React may move the pressed element in the DOM
 * while it sorts, and an element that moves loses its pointer capture.
 */
export function startTrackDrag(event: PointerEvent<HTMLElement>, trackId: string): void {
  if (event.button !== 0 || event.pointerType === 'touch') return
  if ((event.target as Element).closest('button, input, [role=slider], [popover]')) return
  const list = event.currentTarget.closest('[data-rows]')
  if (!list) return
  const startY = event.clientY
  const key = `move-track-${++dragCount}`
  let moving = false

  const onMove = (move: globalThis.PointerEvent) => {
    if (!moving && Math.abs(move.clientY - startY) < SLOP) return
    moving = true
    document.body.style.cursor = 'grabbing'
    const rows = [...list.querySelectorAll('[data-track]')]
    const under = rows.findIndex((row) => move.clientY < row.getBoundingClientRect().bottom)
    const index = under === -1 ? rows.length - 1 : under
    edit('move track', (p) => moveTrack(p, trackId, index), key)
    rows[index]?.scrollIntoView({ block: 'nearest' })
  }
  const end = () => {
    document.body.style.cursor = ''
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
  }
  addEventListener('pointermove', onMove)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}
