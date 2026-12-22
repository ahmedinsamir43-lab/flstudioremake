import { ArrowUpRight, ClipboardPaste, Copy } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { setWish, takeAnswer, taskForChat, useAssistant } from '../../app/assistant'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'

const EXAMPLES = [
  ['Trap beat', 'A modern trap beat with a dark piano melody, hard 808s and fast hi-hats at 140 BPM'],
  ['Melody', 'A sad melody over the chords of this pattern, with space to breathe'],
  ['Drum variation', 'A variation of the drums in this pattern, with a fill at the end'],
  ['Whole song', 'Make a song out of these patterns, with an intro, verses, hooks and a break'],
] as const

const CHATS = [
  ['Claude', 'https://claude.ai/new'],
  ['ChatGPT', 'https://chatgpt.com/'],
  ['Gemini', 'https://gemini.google.com/app'],
] as const

const FIELD =
  'w-full resize-none rounded-md border border-line bg-well px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-line-strong'

/** Browsers can say no to both, for example on a page that is not served securely. */
const copy = (text: string) =>
  navigator.clipboard?.writeText(text).then(
    () => true,
    () => false,
  ) ?? Promise.resolve(false)
const paste = () => navigator.clipboard?.readText?.().catch(() => null) ?? Promise.resolve(null)

export function AssistantDialog({ onClose }: { onClose: () => void }) {
  const wish = useAssistant((s) => s.wish)
  const problem = useAssistant((s) => s.problem)
  /** What the clipboard holds now, or the text itself if the browser did not let us put it there. */
  const [copied, setCopied] = useState<'task' | 'reply' | null>(null)
  const [byHand, setByHand] = useState<string | null>(null)
  const [answer, setAnswer] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const answerField = useRef<HTMLTextAreaElement>(null)

  const copyOut = async (what: 'task' | 'reply', text: string | null) => {
    if (!text) return
    const isCopied = await copy(text)
    setCopied(isCopied ? what : null)
    setByHand(isCopied ? null : text)
  }
  const take = (text: string) => {
    setHint(null)
    setCopied(null)
    if (!takeAnswer(text)) setAnswer('')
  }
  const pasteAnswer = async () => {
    if (answer.trim()) return take(answer)
    const text = await paste()
    if (text?.trim()) return take(text)
    setHint(
      text === null
        ? 'Your browser does not allow that. Paste it into the field'
        : 'The clipboard is empty',
    )
    answerField.current?.focus()
  }

  return (
    <Dialog title="Ask an AI" onClose={onClose}>
      <div className="flex flex-col gap-6 p-5 text-sm">
        <p className="text-ink-2">
          Works with the AI chat you already use, also with a free account. You carry the text there and
          back yourself, so there is no key and nothing to pay.
        </p>

        <Step number={1} title="Say what you want">
          <textarea
            aria-label="Your wish"
            data-hint="In any language. Names of tracks and patterns help"
            rows={3}
            maxLength={2000}
            value={wish}
            placeholder={EXAMPLES[0][1]}
            onChange={(event) => {
              setWish(event.target.value)
              setCopied(null)
            }}
            className={FIELD}
          />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Examples">
            {EXAMPLES.map(([label, text]) => (
              <Button
                key={label}
                className="h-7! px-2! text-xs!"
                data-hint={text}
                onClick={() => {
                  setWish(text)
                  setCopied(null)
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </Step>

        <Step number={2} title="Send it to your chat">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              variant={copied === 'task' || problem ? 'secondary' : 'primary'}
              disabled={!wish.trim()}
              data-hint="Copies your wish together with your song, the sounds and how to answer"
              onClick={() => void copyOut('task', taskForChat())}
            >
              <Copy size={16} strokeWidth={1.75} />
              Copy the task
            </Button>
            <span role="status" className="text-ink-2">
              {copied === 'task' && 'Copied. Paste it into your chat'}
            </span>
          </div>
          {byHand !== null && (
            <textarea
              aria-label="Copy this text"
              readOnly
              rows={3}
              value={byHand}
              onFocus={(event) => event.target.select()}
              className={FIELD}
            />
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {CHATS.map(([name, url]) => (
              <a
                key={name}
                href={url}
                target="_blank"
                rel="noreferrer"
                data-hint={`Opens ${name} in a new tab. Any other AI chat works too`}
                className="inline-flex h-8 items-center gap-1 text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink"
              >
                {name}
                <ArrowUpRight size={14} strokeWidth={1.75} />
              </a>
            ))}
          </div>
        </Step>

        <Step number={3} title="Bring the answer back">
          <textarea
            ref={answerField}
            aria-label="The answer of the chat"
            rows={2}
            value={answer}
            placeholder="Copy the whole answer of the chat and paste it here"
            onChange={(event) => {
              const text = event.target.value
              setAnswer(text)
              // More than a key press at once can only be the clipboard.
              if (text.length > answer.length + 1) take(text)
            }}
            className={FIELD}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              variant={copied === 'task' ? 'primary' : 'secondary'}
              data-hint="Puts what the chat wrote into your song, where you can hear it before you keep it"
              onClick={() => void pasteAnswer()}
            >
              <ClipboardPaste size={16} strokeWidth={1.75} />
              Paste the answer
            </Button>
            {hint && <span className="text-ink-2">{hint}</span>}
          </div>
          {problem && (
            <Problem
              {...problem}
              isCopied={copied === 'reply'}
              onCopy={() => void copyOut('reply', problem.reply)}
            />
          )}
        </Step>
      </div>
    </Dialog>
  )
}

interface ProblemProps {
  message: string
  reply: string | null
  isCopied: boolean
  onCopy: () => void
}

function Problem({ message, reply, isCopied, onCopy }: ProblemProps) {
  const box = useRef<HTMLDivElement>(null)
  // On a phone it would stay out of sight, below the edge of the dialog.
  useEffect(() => {
    void box.current?.scrollIntoView({ block: 'end' })
  }, [message])
  return (
    <div
      ref={box}
      role="alert"
      className="flex flex-col items-start gap-2 rounded-md border border-line bg-raised p-3"
    >
      <p>{message}</p>
      {reply !== null && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            variant="primary"
            data-hint="Tells the chat what was wrong, so that it can write the answer again"
            onClick={onCopy}
          >
            <Copy size={16} strokeWidth={1.75} />
            Copy a reply
          </Button>
          <span role="status" className="text-ink-2">
            {isCopied ? 'Copied. Paste it into the same chat' : 'The chat can put this right'}
          </span>
        </div>
      )}
    </div>
  )
}

const Step = ({ number, title, children }: { number: number; title: string; children: ReactNode }) => (
  <section aria-label={title} className="flex flex-col gap-2.5">
    <h3 className="font-medium">
      <span className="tabular mr-2 text-ink-3">{number}</span>
      {title}
    </h3>
    {children}
  </section>
)
