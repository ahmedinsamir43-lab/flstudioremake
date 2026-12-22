import { compareSuggestion, discardSuggestion, keepSuggestion, useAssistant } from '../../app/assistant'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'

/** What the chat wrote, while it waits for a yes or a no. Can be about the whole song, so every view shows it. */
export function SuggestionBar() {
  const suggestion = useAssistant((s) => s.suggestion)
  if (!suggestion) return null
  const { summary, isBefore } = suggestion
  return (
    <div
      role="region"
      aria-label="Suggestion"
      className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-panel px-3 py-1.5 text-sm"
    >
      <span className="font-medium">Suggestion</span>
      <span role="status" className="line-clamp-2 min-w-0 flex-1 basis-60 text-ink-2">
        {summary}
      </span>
      <span className="flex items-center gap-1.5">
        <Button
          variant="quiet"
          className={cx('h-8! px-2.5!', isBefore && 'bg-raised! text-ink!')}
          aria-pressed={isBefore}
          data-hint="Shows and plays the song as it was, to compare"
          onClick={() => compareSuggestion(!isBefore)}
        >
          Before
        </Button>
        <Button
          variant="quiet"
          className="h-8! px-2.5!"
          data-hint="Leaves the song as it was"
          onClick={discardSuggestion}
        >
          Discard
        </Button>
        <Button
          variant="primary"
          className="h-8! px-2.5!"
          data-hint="Keeps it. Undo still takes it back"
          onClick={keepSuggestion}
        >
          Keep
        </Button>
      </span>
    </div>
  )
}
