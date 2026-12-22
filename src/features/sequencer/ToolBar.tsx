import { Dices } from 'lucide-react'
import {
  compareTool,
  discardTool,
  keepTool,
  keepToolAsPattern,
  setToolOptions,
  throwAgain,
  TOOL_NAMES,
  useTools,
} from '../../app/tools'
import { findTrack } from '../../core/commands'
import type { Amount, Scope, ToolId, ToolOptions } from '../../core/tools'
import { Button } from '../../ui/Button'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'

const AMOUNTS: readonly { value: Amount; label: string }[] = [
  { value: 1, label: 'A little' },
  { value: 2, label: 'More' },
  { value: 3, label: 'A lot' },
]

/** What a tool does, while it waits for a yes or a no. Lies below the bar of the patterns. */
export function ToolBar() {
  const run = useTools((s) => s.run)
  const { rhythm } = useTools((s) => s.options.bassline)
  if (!run) return null
  const track = findTrack(run.base, run.trackId)
  // One long note for each chord leaves nothing to chance.
  const hasDice = run.id !== 'bassline' || rhythm !== 'long'
  return (
    <div
      role="region"
      aria-label={TOOL_NAMES[run.id]}
      className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5 text-sm"
    >
      <span className="font-medium">{TOOL_NAMES[run.id]}</span>
      <Options id={run.id} trackName={track?.name} />
      <Button
        variant="quiet"
        className="h-8! gap-1.5! px-2!"
        disabled={!run.result || !hasDice}
        data-hint="The same settings, but it comes out differently"
        onClick={throwAgain}
      >
        <Dices size={16} strokeWidth={1.75} />
        Another one
      </Button>
      <span
        role="status"
        data-tool-message
        className={cx('min-w-0 flex-1 basis-40 truncate', run.result ? 'text-ink-3' : 'text-record')}
      >
        {run.message}
      </span>
      <span className="flex items-center gap-1.5">
        <Button
          variant="quiet"
          className={cx('h-8! px-2.5!', run.isBefore && 'bg-raised! text-ink!')}
          aria-pressed={run.isBefore}
          disabled={!run.result}
          data-hint="Shows and plays the pattern as it was, to compare"
          onClick={() => compareTool(!run.isBefore)}
        >
          Before
        </Button>
        <Button
          variant="quiet"
          className="h-8! px-2.5!"
          data-hint="Leaves the pattern as it was"
          onClick={discardTool}
        >
          {run.result ? 'Discard' : 'Close'}
        </Button>
        <Button
          className="h-8! px-2.5!"
          disabled={!run.result}
          data-hint="Leaves this pattern as it was and puts the result into a new one behind it"
          onClick={keepToolAsPattern}
        >
          New pattern
        </Button>
        <Button
          variant="primary"
          className="h-8! px-2.5!"
          disabled={!run.result}
          data-hint="Keeps it in this pattern. Undo still takes it back"
          onClick={keepTool}
        >
          Keep
        </Button>
      </span>
    </div>
  )
}

function Options({ id, trackName }: { id: ToolId; trackName: string | undefined }) {
  const options = useTools((s) => s.options)
  switch (id) {
    case 'fill':
      return (
        <Segmented
          label="Length of the fill"
          value={options.fill.beats}
          onChange={(beats) => setToolOptions('fill', { beats })}
          options={([1, 2, 4] as const).map((beats) => ({
            value: beats,
            label: beats === 1 ? '1 beat' : `${beats} beats`,
          }))}
        />
      )
    case 'variation':
    case 'humanize':
      return <AmountChoice id={id} value={options[id]} trackName={trackName} />
    case 'bassline':
      return (
        <Segmented
          label="Rhythm of the bass"
          value={options.bassline.rhythm}
          onChange={(rhythm) => setToolOptions('bassline', { rhythm })}
          options={[
            { value: 'kick', label: 'With the kick' },
            { value: 'eighths', label: 'Eighths' },
            { value: 'long', label: 'Long notes' },
          ]}
        />
      )
  }
}

interface AmountProps {
  id: 'variation' | 'humanize'
  value: ToolOptions['variation' | 'humanize']
  trackName: string | undefined
}

function AmountChoice({ id, value, trackName }: AmountProps) {
  const scopes: { value: Scope; label: string }[] = [
    ...(trackName === undefined ? [] : [{ value: 'track' as const, label: trackName }]),
    { value: 'all', label: 'All tracks' },
  ]
  return (
    <>
      <Segmented
        label="How much"
        value={value.amount}
        onChange={(amount) => setToolOptions(id, { amount })}
        options={AMOUNTS}
      />
      <Segmented
        label="Which tracks"
        value={value.scope}
        onChange={(scope) => setToolOptions(id, { scope })}
        options={scopes}
      />
    </>
  )
}
