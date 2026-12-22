import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { IconButton } from './Button'
import { cx } from './cx'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** A side sheet keeps the page behind it readable. */
  side?: boolean
  /** For content in two columns. */
  wide?: boolean
}

export function Dialog({ title, onClose, children, side, wide }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
      className={cx(
        'animate-rise border-line-strong bg-panel text-ink',
        side
          ? 'mr-0 ml-auto h-dvh max-h-none w-80 border-l'
          : cx(
              'm-auto max-w-[calc(100vw-2rem)] rounded-lg border',
              wide ? 'w-[52rem]' : 'w-[30rem]',
            ),
      )}
    >
      <div className="flex h-full flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-line pr-3 pl-5">
          <h2 className="text-base font-medium">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </dialog>
  )
}
