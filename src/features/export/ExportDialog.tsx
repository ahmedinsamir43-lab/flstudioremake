import { useState } from 'react'
import {
  cancelExport,
  rangeOf,
  saveResult,
  secondsOf,
  startExport,
  useExport,
  type ExportResult,
  type Part,
} from '../../app/exportFile'
import { BITRATES, estimateSize, rateOf, SAMPLE_RATES, type ExportSettings } from '../../core/exportSettings'
import { channelColor, findChannel } from '../../core/mixer'
import type { Project } from '../../core/schema'
import { stemsOf, type Stem } from '../../core/stems'
import { ticksPerBar } from '../../core/timing'
import { BIT_DEPTHS } from '../../core/wav'
import { useProject } from '../../state/projectStore'
import { updateSettings, useSettings } from '../../state/settingsStore'
import { useView } from '../../state/viewStore'
import { Button } from '../../ui/Button'
import { Segmented, Select } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { trackStyle } from '../../ui/force'
import { Waveform } from '../../ui/Waveform'

const clock = (seconds: number) =>
  `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`

const megabytes = (bytes: number) =>
  bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`

/** Everything that decides whether something is heard, and is easily forgotten. */
const isPartial = ({ tracks, mixer, arrangement }: Project) =>
  [...tracks.map((t) => t.channel), ...mixer, ...arrangement.rows, ...arrangement.groups].some(
    (one) => one.mute || one.solo,
  )

export function ExportDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const { running, result, problem } = useExport()
  const close = () => {
    cancelExport()
    onClose()
  }
  return (
    <Dialog title="Export" onClose={close} busy={running !== null}>
      {running ? (
        <Progress {...running} />
      ) : result ? (
        <Result project={project} result={result} onClose={close} />
      ) : (
        <Choices project={project} problem={problem} />
      )}
    </Dialog>
  )
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <dt className="text-ink-2 max-sm:mt-3 max-sm:mb-1.5 max-sm:first:mt-0 sm:pt-1.5">{label}</dt>
    <dd className="min-w-0">{children}</dd>
  </>
)

function Choices({ project, problem }: { project: Project; problem: string | null }) {
  const patternId = useProject((s) => s.patternId)
  const settings = useSettings((s) => s.export)
  const ranges = {
    song: rangeOf(project, 'song', patternId),
    loop: rangeOf(project, 'loop', patternId),
    pattern: rangeOf(project, 'pattern', patternId),
  }
  const [wanted, setPart] = useState<Part>(() => {
    const { view } = useView.getState()
    return ranges.song && (view === 'song' || view === 'mixer') ? 'song' : 'pattern'
  })
  const part = ranges[wanted] ? wanted : 'pattern'
  const range = ranges[part]
  const [split, setSplit] = useState(false)
  /** Groups are off, or everything in them would come twice. */
  const [changed, setChanged] = useState<Readonly<Record<string, boolean>>>({})
  if (!range) return null

  const set = (patch: Partial<ExportSettings>) => updateSettings({ export: { ...settings, ...patch } })
  const seconds = secondsOf(project, range)
  const isAudio = settings.format !== 'midi'
  const stems = stemsOf(project, range)
  const isOn = ({ channelId, kind }: Stem) => changed[channelId] ?? kind === 'insert'
  const chosen = stems.filter(isOn)
  const files = split && isAudio ? chosen.length : 1
  const bar = ticksPerBar(project.timeSignature)
  const { loop } = project.arrangement

  return (
    <div className="flex flex-col gap-5 p-5 text-sm">
      <dl className="items-start gap-4 sm:grid sm:grid-cols-[5.5rem_1fr]">
        <Row label="What">
          <Segmented
            label="What"
            value={part}
            onChange={setPart}
            options={[
              {
                value: 'song',
                label: 'Song',
                disabled: !ranges.song,
                hint: ranges.song ? 'The whole arrangement' : 'The arrangement is empty',
              },
              {
                value: 'loop',
                label: 'Loop',
                disabled: !ranges.loop,
                hint: ranges.loop
                  ? 'The part of the arrangement that is marked above its bars'
                  : 'Drag along the strip above the bars of the arrangement to mark a loop',
              },
              { value: 'pattern', label: 'Pattern', hint: 'The pattern that is open, once' },
            ]}
          />
          <p className="tabular pt-1.5 text-ink-3" data-range>
            {part === 'pattern' && 'pattern' in range && `${range.pattern.name}, `}
            {part === 'loop' && loop && `Bars ${loop.start / bar + 1} to ${Math.ceil(loop.end / bar)}, `}
            {clock(seconds)}
          </p>
        </Row>
        <Row label="Format">
          <Segmented
            label="Format"
            value={settings.format}
            onChange={(format) => set({ format })}
            options={[
              { value: 'wav', label: 'WAV', hint: 'Every sample as it is. For mixing, mastering and other programs' },
              { value: 'mp3', label: 'MP3', hint: 'Small, for sending around and listening' },
              { value: 'midi', label: 'MIDI', hint: 'The notes without the sound, for other programs' },
            ]}
          />
        </Row>
        {isAudio && (
          <>
            <Row label="Quality">
              <div className="flex flex-wrap gap-2">
                {settings.format === 'wav' ? (
                  <Select
                    label="Bit depth"
                    data-hint="24 is right almost always. 16 is what a CD has, 32 is for programs that ask for it"
                    value={settings.depth}
                    onChange={(event) => set({ depth: Number(event.target.value) as ExportSettings['depth'] })}
                  >
                    {BIT_DEPTHS.map((depth) => (
                      <option key={depth} value={depth}>
                        {depth === 32 ? '32 bit float' : `${depth} bit`}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Select
                    label="Bitrate"
                    data-hint="More sounds better and takes more room"
                    value={settings.kbps}
                    onChange={(event) => set({ kbps: Number(event.target.value) as ExportSettings['kbps'] })}
                  >
                    {BITRATES.map((kbps) => (
                      <option key={kbps} value={kbps}>
                        {kbps} kbit/s
                      </option>
                    ))}
                  </Select>
                )}
                <Select
                  label="Sample rate"
                  data-hint="44.1 kHz is right for music, 48 kHz for video"
                  value={rateOf(settings)}
                  onChange={(event) =>
                    set({ sampleRate: Number(event.target.value) as ExportSettings['sampleRate'] })
                  }
                >
                  {SAMPLE_RATES.filter((rate) => settings.format === 'wav' || rate <= 48000).map((rate) => (
                    <option key={rate} value={rate}>
                      {rate / 1000} kHz
                    </option>
                  ))}
                </Select>
              </div>
              {settings.format === 'mp3' && (
                <p className="pt-1.5 text-ink-3">
                  Written by LAME,{' '}
                  <a
                    href="licenses/lame.txt"
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2 hover:text-ink"
                  >
                    free software under the LGPL
                  </a>
                </p>
              )}
            </Row>
            <Row label="End">
              <Segmented
                label="End"
                value={settings.ending}
                onChange={(ending) => set({ ending })}
                options={[
                  { value: 'ring', label: 'Rings out', hint: 'Waits until the last echo is gone' },
                  { value: 'cut', label: 'On the bar', hint: 'Stops exactly at the bar line' },
                  {
                    value: 'loop',
                    label: 'Seamless loop',
                    hint: 'Stops at the bar line, and what rings over begins the file. Repeats without a gap, best as WAV',
                  },
                ]}
              />
            </Row>
            <Row label="Files">
              <Segmented
                label="Files"
                value={split ? 'stems' : 'mix'}
                onChange={(value) => setSplit(value === 'stems')}
                options={[
                  { value: 'mix', label: 'One mix', hint: 'What you hear, in one file' },
                  {
                    value: 'stems',
                    label: 'One per channel',
                    hint: 'Every channel of the mixer with its effects, without those of the master, together in a ZIP',
                  },
                ]}
              />
              {split && (
                <ul className="mt-2 max-h-48 overflow-y-auto rounded-md border border-line" aria-label="Channels">
                  {stems.map((stem) => {
                    const channel = findChannel(project, stem.channelId)
                    return (
                      <li key={stem.channelId} style={trackStyle(channel ? channelColor(project, channel) : 'ash')}>
                        <label className="flex h-8 items-center gap-2.5 px-2.5 hover:bg-raised">
                          <input
                            type="checkbox"
                            className="accent-accent"
                            checked={isOn(stem)}
                            onChange={(event) =>
                              setChanged({ ...changed, [stem.channelId]: event.target.checked })
                            }
                          />
                          <span className="h-3.5 w-1.5 rounded-xs bg-track" />
                          <span className="min-w-0 flex-1 truncate">{stem.name}</span>
                          {stem.kind === 'group' && <span className="text-ink-3">Group</span>}
                        </label>
                      </li>
                    )
                  })}
                  {!stems.length && <li className="px-2.5 py-1.5 text-ink-3">No channel is heard here</li>}
                </ul>
              )}
            </Row>
          </>
        )}
      </dl>
      {isPartial(project) && (
        <p className="text-ink-2">Something is muted or on solo. The file will sound just like that</p>
      )}
      {problem && (
        <p role="alert" className="text-record">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
        <p className="tabular text-ink-3">
          {isAudio && files > 0 && `${files > 1 ? `${files} files, ` : ''}about ${megabytes(estimateSize(settings, seconds) * files)}`}
        </p>
        <Button
          variant="primary"
          disabled={files === 0}
          onClick={() => void startExport(part, settings, split && isAudio ? chosen : null)}
        >
          Export
        </Button>
      </div>
    </div>
  )
}

function Progress({ step, share }: { step: string; share: number }) {
  return (
    <div className="flex flex-col gap-4 p-5 text-sm">
      <div className="flex justify-between">
        <span aria-live="polite">{step}</span>
        <span className="tabular text-ink-3">{Math.round(share * 100)} %</span>
      </div>
      <div
        role="progressbar"
        aria-label="Export"
        aria-valuenow={Math.round(share * 100)}
        className="h-1.5 overflow-hidden rounded-xs bg-well"
      >
        <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${share})` }} />
      </div>
      <Button className="self-end" onClick={cancelExport}>
        Cancel
      </Button>
    </div>
  )
}

interface ResultProps {
  project: Project
  result: ExportResult
  onClose: () => void
}

function Result({ project, result, onClose }: ResultProps) {
  const { name, file, sounds, missing } = result
  const isZip = sounds.some((s) => s.channelId !== null)
  const peak = Math.max(...sounds.map((s) => s.peak))
  const facts = [
    ...(isZip ? [`${sounds.length} ${sounds.length === 1 ? 'file' : 'files'}`] : []),
    ...(sounds.length
      ? [clock(Math.max(...sounds.map((s) => s.seconds))), `peak ${(20 * Math.log10(peak)).toFixed(1)} dB`]
      : []),
    megabytes(file.size),
  ]
  const longest = Math.max(...sounds.map((s) => s.seconds))
  const colorOf = (id: string) => {
    const channel = findChannel(project, id)
    return channel ? channelColor(project, channel) : 'ash'
  }
  return (
    <div className="flex flex-col gap-4 p-5 text-sm" data-export-result>
      {sounds.length > 0 && (
        <ul className="max-h-72 overflow-y-auto rounded-md bg-well px-3 py-2" aria-label="What is in it">
          {sounds.map(({ channelId, name, peaks, seconds }, i) =>
            channelId === null ? (
              <li key={i}>
                <Waveform peaks={peaks} className="h-16 w-full text-accent" />
              </li>
            ) : (
              <li key={i} className="flex h-8 items-center gap-3" style={trackStyle(colorOf(channelId))}>
                <span className="w-24 shrink-0 truncate text-ink-2">{name}</span>
                <span className="min-w-0 flex-1">
                  {/* Against each other as long and as loud as they are. */}
                  <span className="block" style={{ width: `${(seconds / longest) * 100}%` }}>
                    <Waveform peaks={peaks.map((p) => p / peak)} className="h-7 w-full text-track" />
                  </span>
                </span>
              </li>
            ),
          )}
        </ul>
      )}
      <div>
        <p className="font-medium break-words">{name}</p>
        <p className="tabular text-ink-3">{facts.join(', ')}</p>
      </div>
      {missing.length > 0 && (
        <p className="text-record">Without {missing.join(', ')}, which could not be found</p>
      )}
      <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
        <Button variant="quiet" className="px-0!" data-hint="Back to the settings" onClick={cancelExport}>
          Export something else
        </Button>
        <span className="flex gap-2">
          <Button data-hint="If the browser did not save it" onClick={() => saveResult(result)}>
            Save again
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </span>
      </div>
    </div>
  )
}
