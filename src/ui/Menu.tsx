import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from './cx'

export interface MenuItem {
  label: string
  shortcut?: string
  /** For the hint line, if the label does not say it all. */
  hint?: string
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

interface Props {
  items: readonly MenuItem[]
  /** Gets the props for the button that opens the menu. */
  trigger: (props: {
    onClick: () => void
    'aria-expanded': boolean
    'aria-haspopup': 'menu'
    popoverTarget: string
  }) => ReactNode
  align?: 'start' | 'end'
  /** Something other than a list of actions, below it. A click there closes the menu as well. */
  footer?: ReactNode
}

export const MENU_BOX =
  'fixed inset-auto m-0 max-h-[80vh] min-w-48 overflow-y-auto rounded-lg border border-line-strong bg-raised p-1 text-ink shadow-[0_8px_24px_rgb(0_0_0/0.3)] open:animate-rise'

/** Walks through a menu with the arrow keys. */
export function moveInMenu(event: KeyboardEvent<HTMLElement>): void {
  event.stopPropagation()
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
}

export const MenuItems = ({ items, onDone }: { items: readonly MenuItem[]; onDone: () => void }) =>
  items.map((item) => (
    <button
      key={item.label}
      type="button"
      role="menuitem"
      disabled={item.disabled}
      data-hint={item.hint}
      onClick={() => {
        onDone()
        item.onSelect()
      }}
      className={cx(
        'flex h-8 w-full items-center justify-between gap-6 rounded-md px-2.5 text-left text-sm hover:bg-well focus-visible:bg-well focus-visible:outline-none disabled:opacity-40',
        item.danger && 'text-record',
      )}
    >
      {item.label}
      {item.shortcut && <span className="text-xs text-ink-3">{item.shortcut}</span>}
    </button>
  ))

/** Built on the popover API: top layer, light dismiss and Escape for free. */
export function Menu({ items, trigger, align = 'start', footer }: Props) {
  const id = useId()
  const anchor = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const box = anchor.current?.getBoundingClientRect()
    const menu = list.current
    if (!box || !menu) return
    const left = align === 'end' ? box.right - menu.offsetWidth : box.left
    const below = box.bottom + 4
    const fits = below + menu.offsetHeight < innerHeight
    menu.style.left = `${Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8))}px`
    menu.style.top = `${fits ? below : box.top - menu.offsetHeight - 4}px`
    menu.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }, [open, align])

  return (
    <span ref={anchor} className="inline-flex">
      {trigger({
        popoverTarget: id,
        'aria-expanded': open,
        'aria-haspopup': 'menu',
        onClick: () => {},
      })}
      <div
        ref={list}
        id={id}
        popover="auto"
        role="menu"
        onToggle={(event) => setOpen(event.newState === 'open')}
        onKeyDown={moveInMenu}
        className={MENU_BOX}
      >
        {/* Only while it is open, there may be a menu on each of a hundred strips. */}
        {open && <MenuItems items={items} onDone={() => list.current?.hidePopover()} />}
        {footer && open && (
          <div className="mt-1 border-t border-line pt-1" onClick={() => list.current?.hidePopover()}>
            {footer}
          </div>
        )}
      </div>
    </span>
  )
}
