import { memo } from 'react'

interface Props {
  /** Loudest absolute sample per column, 0 to 1. */
  peaks: readonly number[]
  /** Share of the sound that is played. The rest is drawn faded. */
  length?: number
  className?: string
}

export const Waveform = memo(function Waveform({ peaks, length = 1, className }: Props) {
  const width = peaks.length
  const outline = (from: number, to: number) => {
    const top: string[] = []
    const bottom: string[] = []
    for (let x = from; x < to; x++) {
      const y = Math.max(0.6, (peaks[x] ?? 0) * 19)
      top.push(`${x},${(20 - y).toFixed(1)}`)
      bottom.unshift(`${x},${(20 + y).toFixed(1)}`)
    }
    return [...top, ...bottom].join(' ')
  }
  const cut = Math.max(1, Math.round(width * length))
  return (
    <svg
      viewBox={`0 0 ${width - 1} 40`}
      preserveAspectRatio="none"
      className={className}
      fill="currentColor"
      aria-hidden
    >
      {cut < width && <polygon points={outline(cut - 1, width)} opacity="0.25" />}
      <polygon points={outline(0, cut)} />
    </svg>
  )
})
