import { useEffect, useRef, useState } from 'react'
import { useTransport } from '../../app/hooks'
import { engine } from '../../app/services'
import { attachHintLine } from '../../ui/hint'

export function StatusBar() {
  const line = useRef<HTMLSpanElement>(null)
  useEffect(() => attachHintLine(line.current), [])

  // The context starts with the first sound. Its latency is only known a moment later.
  const ready = useTransport((s) => s.ready)
  const [audio, setAudio] = useState('Audio starts with the first sound')
  useEffect(() => {
    const update = () => {
      const { info } = engine
      if (info) {
        setAudio(`${(info.sampleRate / 1000).toFixed(1)} kHz, ${Math.round(info.latencyMs)} ms latency`)
      }
    }
    update()
    const timer = setTimeout(update, 600)
    return () => clearTimeout(timer)
  }, [ready])

  return (
    <div className="flex h-7 shrink-0 items-center justify-between gap-6 border-t border-line bg-ground px-4 text-xs text-ink-2">
      <span ref={line} role="status" className="truncate" />
      <span className="tabular shrink-0 text-ink-3">{audio}</span>
    </div>
  )
}
