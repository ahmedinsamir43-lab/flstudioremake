import { useEffect, useState } from 'react'
import { connectMidi, disconnectMidi, useMidi } from '../../app/midiInput'
import { engine } from '../../app/services'
import { updateSettings, useSettings, type Theme } from '../../state/settingsStore'
import { showToast } from '../../state/toastStore'
import { Button } from '../../ui/Button'
import { Fader, Segmented } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const theme = useSettings((s) => s.theme)
  const metronomeLevel = useSettings((s) => s.metronomeLevel)
  const quantizeRecording = useSettings((s) => s.quantizeRecording)
  const { info } = engine

  return (
    <Dialog title="Settings" onClose={onClose}>
      <div className="flex flex-col divide-y divide-line px-5">
        <Row label="Appearance" detail="Night is the workshop after hours, Day is for bright rooms">
          <Segmented<Theme>
            label="Appearance"
            value={theme}
            onChange={(next) => updateSettings({ theme: next })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'day', label: 'Day' },
              { value: 'night', label: 'Night' },
            ]}
          />
        </Row>
        <Row label="Metronome level" detail="Only you hear the click">
          <Fader
            label="Metronome level"
            className="w-40"
            value={metronomeLevel}
            min={0}
            max={1}
            step={0.05}
            onChange={(level) => updateSettings({ metronomeLevel: level })}
          />
        </Row>
        <Row label="Recorded hits" detail="Either way, Quantize moves them to the grid later">
          <Segmented<'grid' | 'free'>
            label="Recorded hits"
            value={quantizeRecording ? 'grid' : 'free'}
            onChange={(next) => updateSettings({ quantizeRecording: next === 'grid' })}
            options={[
              { value: 'grid', label: 'On the grid' },
              { value: 'free', label: 'As played' },
            ]}
          />
        </Row>
        <MidiRow />
        <Row
          label="Audio"
          detail={
            info
              ? `${info.sampleRate.toLocaleString('en')} Hz, ${Math.round(info.latencyMs)} ms output latency`
              : 'Not running yet. It starts with the first sound'
          }
        />
        <StorageRow />
      </div>
    </Dialog>
  )
}

function Row(props: { label: string; detail?: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-18 items-center justify-between gap-6 py-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{props.label}</div>
        {props.detail && <div className="text-sm text-ink-3">{props.detail}</div>}
      </div>
      {props.children}
    </div>
  )
}

function MidiRow() {
  const { status, inputs, hint } = useMidi()
  return (
    <Row
      label="MIDI keyboard"
      detail={status === 'on' && inputs.length ? `${inputs.join(', ')} plays the selected track` : hint}
    >
      {(status === 'off' || status === 'denied') && (
        <Button onClick={() => void connectMidi()}>{status === 'off' ? 'Connect' : 'Try again'}</Button>
      )}
      {status === 'on' && <Button onClick={disconnectMidi}>Disconnect</Button>}
    </Row>
  )
}

/** Browsers may evict site data when the disk fills up, unless they are asked not to. */
function StorageRow() {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted)
  }, [])
  const protect = async () => {
    const granted = await navigator.storage.persist()
    setPersisted(granted)
    if (!granted) showToast('The browser declined. Save important projects to a file as well')
  }
  return (
    <Row
      label="Project storage"
      detail={
        persisted
          ? 'Protected. The browser will not clear your projects on its own'
          : 'Projects live in this browser, which may clear them when the disk is full'
      }
    >
      {persisted === false && <Button onClick={() => void protect()}>Protect</Button>}
    </Row>
  )
}
