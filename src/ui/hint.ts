/**
 * The hint line explains whatever is under the pointer or has focus. Any
 * element takes part by carrying `data-hint`. Written straight to the DOM,
 * because it changes with every mouse move.
 */
let line: HTMLElement | null = null
let restore: ReturnType<typeof setTimeout> | undefined
let current = ''

const show = (text: string) => {
  if (line && line.textContent !== text) line.textContent = text
}

export function attachHintLine(element: HTMLElement | null): () => void {
  line = element
  const onPoint = (event: Event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-hint]') : null
    current = target?.getAttribute('data-hint') ?? ''
    if (restore === undefined) show(current)
  }
  // A switch often describes its next state, so its hint changes with the click.
  const onClick = (event: Event) => requestAnimationFrame(() => onPoint(event))
  addEventListener('pointerover', onPoint)
  addEventListener('click', onClick)
  addEventListener('focusin', onPoint)
  return () => {
    line = null
    removeEventListener('pointerover', onPoint)
    removeEventListener('click', onClick)
    removeEventListener('focusin', onPoint)
  }
}

/** For elements like a canvas, where the thing under the pointer changes without an event. */
export function describe(element: HTMLElement, text: string): void {
  if (element.dataset.hint === text) return
  element.dataset.hint = text
  if (!element.matches(':hover')) return
  current = text
  if (restore === undefined) show(text)
}

/** Short feedback for an action, like what an undo took back. */
export function announce(message: string): void {
  clearTimeout(restore)
  show(message)
  restore = setTimeout(() => {
    restore = undefined
    show(current)
  }, 1800)
}
