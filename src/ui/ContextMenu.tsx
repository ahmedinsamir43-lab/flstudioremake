import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { create } from 'zustand'
import { MENU_BOX, MenuItems, moveInMenu, type MenuItem } from './Menu'

interface Open {
  x: number
  y: number
  items: readonly MenuItem[]
}

const useContextMenu = create<{ open: Open | null }>()(() => ({ open: null }))

/** Opens a menu where the pointer is, or at the element if a key asked for it. */
export function openContextMenu(event: MouseEvent<HTMLElement>, items: readonly MenuItem[]): void {
  event.preventDefault()
  event.stopPropagation()
  const box = event.currentTarget.getBoundingClientRect()
  const isPointer = event.clientX > 0 || event.clientY > 0
  const { x, y } = isPointer ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom }
  // The press that opened it is still going on, and its end would close the menu again.
  setTimeout(() => useContextMenu.setState({ open: { x, y, items } }))
}

/** The one menu that right clicks share. Stands once in the app. */
export function ContextMenu() {
  const open = useContextMenu((s) => s.open)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = menu.current
    if (!open || !element) return
    element.showPopover()
    element.style.left = `${Math.max(8, Math.min(open.x, innerWidth - element.offsetWidth - 8))}px`
    element.style.top = `${Math.max(8, Math.min(open.y, innerHeight - element.offsetHeight - 8))}px`
    element.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }, [open])

  if (!open) return null
  const close = () => useContextMenu.setState({ open: null })
  return (
    <div
      ref={menu}
      popover="auto"
      role="menu"
      onToggle={(event) => event.newState === 'closed' && close()}
      onKeyDown={moveInMenu}
      onContextMenu={(event) => event.preventDefault()}
      className={MENU_BOX}
    >
      <MenuItems items={open.items} onDone={() => menu.current?.hidePopover()} />
    </div>
  )
}
