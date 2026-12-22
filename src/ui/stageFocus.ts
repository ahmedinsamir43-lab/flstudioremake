import { useEffect, useRef } from 'react'

/** Gives the keyboard to the stage, unless somebody is typing or a menu has just opened. */
function focusStage(frame: HTMLElement | null): void {
  if (document.querySelector('dialog[open], [popover]:popover-open')) return
  if (document.activeElement?.matches('input, textarea')) return
  frame?.querySelector<HTMLElement>('[data-stage]')?.focus({ preventScroll: true })
}

/**
 * For the element around an editor. The keys belong to its stage, the element
 * with `data-stage`, from the start and again after every click on a control.
 */
export function useStageFocus() {
  const frame = useRef<HTMLDivElement>(null)
  const byPointer = useRef(false)
  useEffect(() => focusStage(frame.current), [])
  return {
    ref: frame,
    onPointerDown: () => {
      byPointer.current = true
    },
    onKeyDown: () => {
      byPointer.current = false
    },
    onChange: (event: React.FormEvent<HTMLElement>) => {
      if (byPointer.current && event.target instanceof HTMLSelectElement) focusStage(frame.current)
    },
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      // Only after a real click. Who walks with Tab stays where they are.
      const { target, detail } = event
      if (detail > 0 && target instanceof Element && target.closest('button')) focusStage(frame.current)
    },
  }
}
