import { X } from 'lucide-react'
import { dismissToast, useToasts } from '../state/toastStore'
import { IconButton } from './Button'
import { cx } from './cx'

export function Toaster() {
  const toasts = useToasts((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-28 z-50 flex flex-col items-center gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={cx(
            'pointer-events-auto flex min-h-10 animate-rise items-center gap-3 rounded-lg border bg-ink py-1 pr-1.5 pl-4 text-sm text-panel',
            toast.tone === 'error' ? 'border-record' : 'border-transparent',
          )}
        >
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              className="h-7 rounded-sm px-2 font-semibold underline underline-offset-3"
              onClick={() => {
                toast.action?.run()
                dismissToast(toast.id)
              }}
            >
              {toast.action.label}
            </button>
          )}
          <IconButton
            label="Dismiss"
            className="size-7! text-panel! hover:bg-ink-2!"
            onClick={() => dismissToast(toast.id)}
          >
            <X size={14} strokeWidth={1.75} />
          </IconButton>
        </div>
      ))}
    </div>
  )
}
