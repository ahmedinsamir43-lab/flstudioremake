import { create } from 'zustand'
import { findTrack } from '../core/commands'
import { DRUM_CHANNEL } from '../core/midi'
import { findSound } from '../library/catalog'
import { useProject } from '../state/projectStore'
import { updateSettings, useSettings } from '../state/settingsStore'
import { showToast } from '../state/toastStore'
import { pressKey } from './keyboard'
import { pressTrack } from './playing'

/**
 * MIDI keyboards and pads. Keys play the selected track with their force. If
 * that is a drum, or the message comes from a pad on the drum channel, the keys
 * from C1 up play the tracks one by one, the way drum pads are wired.
 */

type Status = 'unsupported' | 'off' | 'asking' | 'denied' | 'on'

interface MidiState {
  status: Status
  /** Names of what is plugged in. */
  inputs: readonly string[]
  hint: string
}

const FIRST_PAD = 36
const SUSTAIN = 64
const ALL_NOTES_OFF = 123

const hintFor = (status: Status, inputs: readonly string[]): string => {
  switch (status) {
    case 'unsupported':
      return 'This browser has no MIDI. Chrome, Edge and Firefox do'
    case 'asking':
      return 'Waiting for your browser to allow MIDI'
    case 'denied':
      return 'MIDI is blocked for this page. Allow it in the site settings of your browser'
    case 'on':
      return inputs.length
        ? `${inputs.join(', ')} plays the selected track. Click to disconnect`
        : 'No MIDI keyboard found yet. Plug one in and it works at once'
    default:
      return 'Connect a MIDI keyboard. It plays the selected track, and records while recording'
  }
}

const supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator
const first: Status = supported ? 'off' : 'unsupported'
export const useMidi = create<MidiState>(() => ({ status: first, inputs: [], hint: hintFor(first, []) }))

const show = (status: Status, inputs: readonly string[] = []) =>
  useMidi.setState({ status, inputs, hint: hintFor(status, inputs) })

let access: MIDIAccess | null = null
/** Keys that are down, by channel and pitch. */
const down = new Map<number, () => void>()
let sustain = false
const sustained = new Set<() => void>()

function releaseAll(): void {
  for (const release of [...down.values(), ...sustained]) release()
  down.clear()
  sustained.clear()
  sustain = false
}

function noteOn(channel: number, pitch: number, velocity: number): void {
  const { project, trackId } = useProject.getState()
  if (!project) return
  const track = findTrack(project, trackId)
  const melodic = track && findSound(track.instrument.soundId)?.pitched
  noteOff(channel, pitch)
  let release: () => void
  if (!melodic || channel === DRUM_CHANNEL) {
    const target = project.tracks[pitch - FIRST_PAD] ?? track
    if (!target) return
    release = pressTrack(target.id, { velocity })
  } else {
    release = pressKey(track.id, [pitch], velocity)
  }
  down.set(channel * 128 + pitch, release)
}

function noteOff(channel: number, pitch: number): void {
  const key = channel * 128 + pitch
  const release = down.get(key)
  if (!release) return
  down.delete(key)
  if (sustain) sustained.add(release)
  else release()
}

/** Exported for the tests, which have no keyboard to plug in. */
export function receive(data: ArrayLike<number>): void {
  const [status = 0, a = 0, b = 0] = [data[0], data[1], data[2]]
  const channel = status & 0x0f
  switch (status >> 4) {
    case 9:
      if (b > 0) noteOn(channel, a, b)
      else noteOff(channel, a)
      break
    case 8:
      noteOff(channel, a)
      break
    case 11:
      if (a === SUSTAIN) {
        sustain = b >= 64
        if (!sustain) {
          for (const release of sustained) release()
          sustained.clear()
        }
      }
      if (a === ALL_NOTES_OFF) releaseAll()
  }
}

const onMessage = (event: MIDIMessageEvent) => {
  if (event.data) receive(event.data)
}

function listen(): void {
  if (!access) return
  const names: string[] = []
  for (const input of access.inputs.values()) {
    if (input.state === 'disconnected') continue
    input.onmidimessage = onMessage
    names.push(input.name ?? 'MIDI keyboard')
  }
  // A cable that is pulled never sends the end of its notes.
  if (names.length < useMidi.getState().inputs.length) releaseAll()
  show('on', names)
}

export async function connectMidi(): Promise<void> {
  if (!supported) {
    showToast(hintFor('unsupported', []))
    return
  }
  show('asking')
  try {
    access = await navigator.requestMIDIAccess()
    access.onstatechange = listen
    updateSettings({ midi: true })
    listen()
    const { inputs, hint } = useMidi.getState()
    // Who plugs in a piano wants to play it first, and says when to write.
    if (inputs.length) updateSettings({ stepInput: false })
    showToast(inputs.length ? `${inputs.join(', ')} connected` : hint)
  } catch (error) {
    console.error('MIDI access was refused', error)
    show('denied')
    showToast(hintFor('denied', []), { tone: 'error' })
  }
}

export function disconnectMidi(): void {
  releaseAll()
  if (access) {
    access.onstatechange = null
    for (const input of access.inputs.values()) input.onmidimessage = null
  }
  access = null
  updateSettings({ midi: false })
  show('off')
}

export const toggleMidi = async () =>
  useMidi.getState().status === 'on' ? disconnectMidi() : connectMidi()

/** Connects by itself where that needs no question, because it was allowed before. */
export async function restoreMidi(): Promise<void> {
  if (!supported || !useSettings.getState().midi) return
  try {
    const { state } = await navigator.permissions.query({ name: 'midi' as PermissionName })
    if (state !== 'granted') return
    access = await navigator.requestMIDIAccess()
    access.onstatechange = listen
    listen()
  } catch {
    // Some browsers cannot be asked. The button still works there.
  }
}
