/** Four pads, struck harder and harder, in the colours of the temper scale. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden>
      {[2, 4, 6, 8].map((level, i) => (
        <rect
          key={level}
          x={i * 5.2}
          y={20 - (i + 1) * 5}
          width="4.2"
          height={(i + 1) * 5}
          rx="1"
          fill={`var(--heat-${level})`}
        />
      ))}
    </svg>
  )
}

export const Wordmark = () => (
  <span className="flex items-center gap-2.5">
    <Mark />
    <span className="font-stamp text-[1.625rem] leading-none font-bold tracking-[0.02em]">BEATFORGE</span>
  </span>
)
