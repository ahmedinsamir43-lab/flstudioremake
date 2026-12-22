import type { PointerEvent } from 'react'

/**
 * Follows a pointer from a press to its release, wherever it goes. `onMove`
 * gets every move, `onEnd` whether the gesture was finished or called off.
 */
export function followPointer(
  event: PointerEvent<Element>,
  onMove: (event: globalThis.PointerEvent) => void,
  onEnd: (done: boolean) => void = () => {},
): void {
  const { pointerId } = event
  const element = event.currentTarget
  element.setPointerCapture(pointerId)
  const move = (next: Event) => {
    if ((next as globalThis.PointerEvent).pointerId === pointerId)
      onMove(next as globalThis.PointerEvent)
  }
  const finish = (next: Event) => {
    if ((next as globalThis.PointerEvent).pointerId !== pointerId) return
    element.removeEventListener('pointermove', move)
    element.removeEventListener('pointerup', finish)
    element.removeEventListener('pointercancel', finish)
    onEnd(next.type === 'pointerup')
  }
  element.addEventListener('pointermove', move)
  element.addEventListener('pointerup', finish)
  element.addEventListener('pointercancel', finish)
}
