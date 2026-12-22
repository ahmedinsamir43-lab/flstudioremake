import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { deleteSample, detectRoot, editSample, updateSample, useSamples } from '../../app/samples'
import { engine } from '../../app/services'
import { pitchLabel } from '../../core/music'
import { TAGS_MAX, type SampleDetails as Details, type SampleInfo } from '../../core/samples'
import { NAME_MAX, type MusicalKey } from '../../core/schema'
import { clamp } from '../../core/timing'
import { SAMPLE_CATEGORIES } from '../../library/describe'
import { Button } from '../../ui/Button'
import { inputClass, Segmented, Select } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { Waveform } from '../../ui/Waveform'
import { KeyFields } from '../workspace/ProjectFields'

const C_MAJOR: MusicalKey = { root: 0, scale: 'major' }
const ROOTS = Array.from({ length: 97 }, (_, i) => i + 12)

/** Opens for whichever sample is being edited. */
export function SampleDetails() {
  const sample = useSamples((s) => s.samples.find((entry) => entry.id === s.editing))
  // A key makes it a fresh form for every sample.
  return sample ? <Form key={sample.id} sample={sample} /> : null
}

function Form({ sample }: { sample: SampleInfo }) {
  const { id } = sample
  const [note, setNote] = useState('')
  const close = () => editSample(null)
  const change = (details: Partial<Details>) => void updateSample(id, details)
  const root = Math.round(sample.root)
  const cents = Math.round((sample.root - root) * 100)

  const detect = async () => {
    const found = await detectRoot(id)
    setNote(found ? '' : 'No clear pitch in this sample')
  }

  return (
    <Dialog title="Sample details" onClose={close}>
      <div className="px-5 pt-5">
        <button
          type="button"
          aria-label={`Play ${sample.name}`}
          onClick={() => void engine.audition(id)}
          className="block h-16 w-full rounded-md bg-well px-3 py-2 text-ink-2 transition-colors hover:text-ink"
        >
          <Waveform peaks={sample.peaks} className="size-full" />
        </button>
      </div>
      <dl className="grid grid-cols-[7rem_1fr] items-center gap-x-4 gap-y-3 px-5 py-5 text-sm">
        <dt className="text-ink-2">Name</dt>
        <dd>
          <input
            aria-label="Sample name"
            className={inputClass}
            defaultValue={sample.name}
            maxLength={NAME_MAX}
            onChange={(event) => {
              const name = event.target.value.trim()
              if (name) change({ name })
            }}
          />
        </dd>
        <dt className="text-ink-2">Category</dt>
        <dd>
          <input
            aria-label="Category"
            list="sample-categories"
            className={inputClass}
            defaultValue={sample.category}
            maxLength={32}
            // Only when it is finished, or the library would jump with every letter.
            onBlur={(event) => {
              const category = event.target.value.trim()
              if (category && category !== sample.category) change({ category })
            }}
          />
          <datalist id="sample-categories">
            {SAMPLE_CATEGORIES.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
        </dd>
        <dt className="text-ink-2">Plays</dt>
        <dd>
          <Segmented
            label="Plays"
            value={sample.pitched ? 'notes' : 'same'}
            options={[
              { value: 'same', label: 'Always the same', hint: 'For drums, loops and effects' },
              { value: 'notes', label: 'As notes', hint: 'Follows the keys, from its root note' },
            ]}
            onChange={(value) => change({ pitched: value === 'notes' })}
          />
        </dd>
        {sample.pitched && (
          <>
            <dt className="self-start pt-2 text-ink-2">Root note</dt>
            <dd>
              <div className="flex items-center gap-2">
                <Select
                  label="Root note"
                  className="w-20"
                  value={root}
                  onChange={(event) => change({ root: Number(event.target.value) + cents / 100 })}
                >
                  {ROOTS.map((pitch) => (
                    <option key={pitch} value={pitch}>
                      {pitchLabel(pitch, C_MAJOR)}
                    </option>
                  ))}
                </Select>
                <input
                  type="number"
                  aria-label="Fine tuning in cents"
                  data-hint="How many cents the recording is above its root note"
                  className={`${inputClass} w-20!`}
                  min={-50}
                  max={50}
                  value={cents}
                  onChange={(event) =>
                    change({ root: root + clamp(Number(event.target.value) || 0, -49, 49) / 100 })
                  }
                />
                <span className="text-xs text-ink-3">cents</span>
                <Button
                  className="ml-auto"
                  onClick={() => void detect()}
                  data-hint="Listen to the sample and find its note"
                >
                  Detect
                </Button>
              </div>
              {note && <p className="mt-1.5 text-xs text-ink-2">{note}</p>}
            </dd>
          </>
        )}
        <dt className="self-start pt-2 text-ink-2">Key</dt>
        <dd>
          {sample.key ? (
            <div className="flex gap-1.5">
              <div className="min-w-0 flex-1">
                <KeyFields value={sample.key} onChange={(key) => change({ key })} />
              </div>
              <Button variant="quiet" onClick={() => change({ key: null })}>
                Clear
              </Button>
            </div>
          ) : (
            <Button onClick={() => change({ key: { root: root % 12, scale: 'minor' } })}>
              Set a key
            </Button>
          )}
        </dd>
        <dt className="text-ink-2">Tempo</dt>
        <dd className="flex items-center gap-2">
          <input
            type="number"
            aria-label="Tempo in BPM"
            className={`${inputClass} w-24!`}
            min={30}
            max={400}
            step="any"
            defaultValue={sample.bpm ?? ''}
            onChange={(event) => {
              const bpm = Number(event.target.value)
              if (!event.target.value) change({ bpm: null })
              else if (bpm >= 30 && bpm <= 400) change({ bpm })
            }}
          />
          <span className="text-xs text-ink-3">BPM, for loops</span>
        </dd>
        <dt className="text-ink-2">Tags</dt>
        <dd>
          <input
            aria-label="Tags"
            data-hint="Words to find it by, with commas between them"
            className={inputClass}
            defaultValue={sample.tags.join(', ')}
            onBlur={(event) => {
              const words = event.target.value.toLowerCase().split(',')
              const tags = [...new Set(words.map((word) => word.trim().slice(0, 24)).filter(Boolean))]
              change({ tags: tags.slice(0, TAGS_MAX) })
            }}
          />
        </dd>
        <dt className="self-start pt-2 text-ink-2">Source</dt>
        <dd>
          <input
            aria-label="Source and licence"
            data-hint="Where it is from and what you may do with it. It goes along in project files"
            className={inputClass}
            defaultValue={sample.license}
            maxLength={200}
            onBlur={(event) => change({ license: event.target.value.trim() })}
          />
          <p className="mt-1.5 text-xs text-ink-3">
            Whether you may release music with a sample depends on its licence. Note it here
          </p>
        </dd>
      </dl>
      <div className="flex justify-between border-t border-line px-5 py-4">
        <Button variant="quiet" onClick={() => void deleteSample(id).then((gone) => gone && close())}>
          <Trash2 size={16} strokeWidth={1.75} />
          Delete sample
        </Button>
        <Button variant="primary" onClick={close}>
          Done
        </Button>
      </div>
    </Dialog>
  )
}
