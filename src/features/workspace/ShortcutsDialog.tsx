import { OCTAVE_DOWN, OCTAVE_UP, PIANO_KEYS, useKeyLabels } from '../../app/keyboard'
import { Dialog } from '../../ui/Dialog'

/** Keys in one string are pressed together, a list means any of them. */
type Shortcut = readonly [keys: string | readonly string[], meaning: string]

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const COMMAND = isMac ? '⌘' : 'Ctrl'

const EVERYWHERE: readonly Shortcut[] = [
  ['Space', 'Play and stop'],
  ['R', 'Record'],
  [['1', '…', '9'], 'Play a track, louder with Shift'],
  ['L', 'Loop'],
  ['M', 'Metronome'],
  [`${COMMAND} Z`, 'Undo'],
  [`${COMMAND} Shift Z`, 'Redo'],
  [`${COMMAND} S`, 'Save now'],
  [`${COMMAND} E`, 'Export'],
  ['?', 'This list'],
]

const BEAT: readonly Shortcut[] = [
  [['←', '↑', '↓', '→'], 'Move between steps'],
  ['Enter', 'Set or clear a step'],
  [['+', '-'], 'Harder or softer'],
  ['Alt Enter', 'Roll'],
  ['Delete', 'Clear the step'],
  ['Q', 'Quantize the track'],
  [[`${COMMAND} C`, 'X', 'V'], 'Copy, cut and paste the steps of a track'],
  [`${COMMAND} D`, 'Duplicate the pattern'],
]

const NOTES: readonly Shortcut[] = [
  ['Enter', 'Write the last note again'],
  ['Backspace', 'Take back the last note'],
  [['←', '→'], 'Move the cursor, or the selected notes'],
  [['↑', '↓'], 'One note up or down, an octave with Shift'],
  [['Shift ←', 'Shift →'], 'Shorter or longer'],
  [['Home', 'End'], 'Go to the start, or behind the last note'],
  [[',', '.'], 'Select the previous or next note'],
  ['Delete', 'Delete the selected notes'],
  [`${COMMAND} A`, 'Select all'],
  ['Escape', 'Select nothing'],
  [[`${COMMAND} C`, 'X', 'V'], 'Copy, cut and paste'],
  [`${COMMAND} D`, 'Repeat the selection behind itself'],
  ['Q', 'Quantize'],
  [['B', 'V'], 'Draw, or select with a frame'],
]

const SONG: readonly Shortcut[] = [
  ['Enter', 'Place the chosen pattern at the playhead'],
  [['←', '→'], 'Move the playhead, or the selected clips'],
  [['↑', '↓'], 'Change the row, or move the clips there'],
  [['Shift ←', 'Shift →'], 'Shorter or longer'],
  [[',', '.'], 'Select the previous or next clip'],
  [['Home', 'End'], 'Go to the start or the end of the song'],
  ['S', 'Cut at the playhead'],
  ['Delete', 'Delete the selected clips'],
  [[`${COMMAND} C`, 'X', 'V'], 'Copy, cut and paste at the playhead'],
  [`${COMMAND} D`, 'Repeat the selection behind itself'],
  [['B', 'V', 'C'], 'Draw, select with a frame, or cut'],
]

const MIXER: readonly Shortcut[] = [
  [['←', '→'], 'Choose the previous or next channel'],
  [['↑', '↓'], 'Louder or quieter, more with Shift'],
  [['1', '…', '9'], 'Play a track to hear its channel'],
]

/** Everything the keyboard can do, on one page. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const labels = useKeyLabels()
  const letter = (code: string) => labels[code] ?? ''
  const white = [0, 2, 4, 5, 7, 9, 11, 12].map((step) => letter(PIANO_KEYS[step]!))
  const black = [1, 3, 6, 8, 10].map((step) => letter(PIANO_KEYS[step]!))
  const piano: readonly Shortcut[] = [
    [white, 'White keys from C, and on to the right'],
    [black, 'Black keys between them'],
    [[letter(OCTAVE_DOWN), letter(OCTAVE_UP)], 'One octave down or up'],
    ['Shift', 'Held down, notes are louder'],
    ['I', 'Switch between writing and only playing'],
    ['N', 'Show or hide the keys. Hidden, L loops again'],
  ]
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="grid gap-x-10 gap-y-6 p-5 md:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Group title="Piano roll, letters as a piano" shortcuts={piano} />
          <Group title="Everywhere" shortcuts={EVERYWHERE} />
        </div>
        <div className="flex flex-col gap-6">
          <Group title="Piano roll, notes" shortcuts={NOTES} />
          <Group title="Beat" shortcuts={BEAT} />
          <Group title="Arrangement" shortcuts={SONG} />
          <Group title="Mixer" shortcuts={MIXER} />
        </div>
      </div>
    </Dialog>
  )
}

function Group({ title, shortcuts }: { title: string; shortcuts: readonly Shortcut[] }) {
  return (
    <section>
      <h3 className="pb-2 text-sm font-medium">{title}</h3>
      <dl className="flex flex-col gap-2 text-sm">
        {shortcuts.map(([keys, meaning]) => (
          <div key={meaning} className="flex items-start gap-3">
            <dt className="flex w-32 shrink-0 flex-wrap gap-1">
              {(typeof keys === 'string' ? [keys] : keys).map((combination) => (
                <span key={combination} className="flex gap-0.5">
                  {combination.split(' ').map((key) => (
                    <kbd
                      key={key}
                      className="inline-flex h-5 min-w-5 items-center justify-center rounded-xs border border-line bg-raised px-1 font-sans text-xs text-ink"
                    >
                      {key}
                    </kbd>
                  ))}
                </span>
              ))}
            </dt>
            <dd className="min-w-0 flex-1 text-ink-2">{meaning}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
