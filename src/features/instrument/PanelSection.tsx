import type { ReactNode } from 'react'

interface Props {
  title: string
  /** Sits right of the title. */
  aside?: ReactNode
  children: ReactNode
}

export function PanelSection({ title, aside, children }: Props) {
  return (
    <section aria-label={title} className="border-b border-line px-3 pt-2.5 pb-3 last:border-0">
      <div className="mb-2 flex h-8 items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-ink-2">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}
