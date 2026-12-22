import { create } from 'zustand'
import { EXPORT_DEFAULTS, readExportSettings, type ExportSettings } from '../core/exportSettings'

export type Theme = 'system' | 'day' | 'night'

export interface Settings {
  theme: Theme
  /** 0 to 1 */
  metronomeLevel: number
  libraryOpen: boolean
  /** Recorded hits land on the grid. Off keeps them exactly as played. */
  quantizeRecording: boolean
  /** The user connected a MIDI keyboard before. */
  midi: boolean
  /** The piano keys below the piano roll are open, and the letters play them. */
  keyStrip: boolean
  /** Those keys also write their notes at the cursor while the beat stands still. */
  stepInput: boolean
  favourites: readonly string[]
  export: ExportSettings
}

const KEY = 'beatforge.settings'

/** A small screen has no letters to play with, so the keys wait to be asked for. */
const hasKeyboard = typeof window === 'undefined' || window.innerWidth >= 768

const defaults: Settings = {
  theme: 'night',
  metronomeLevel: 0.5,
  libraryOpen: true,
  quantizeRecording: true,
  midi: false,
  keyStrip: hasKeyboard,
  stepInput: true,
  favourites: [],
  export: EXPORT_DEFAULTS,
}

function read(): Settings {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (typeof raw !== 'object' || raw === null) return defaults
    const saved = raw as Partial<Record<keyof Settings, unknown>>
    return {
      theme: saved.theme === 'day' || saved.theme === 'system' ? saved.theme : defaults.theme,
      metronomeLevel:
        typeof saved.metronomeLevel === 'number'
          ? Math.min(1, Math.max(0, saved.metronomeLevel))
          : defaults.metronomeLevel,
      libraryOpen: saved.libraryOpen !== false,
      quantizeRecording: saved.quantizeRecording !== false,
      midi: saved.midi === true,
      keyStrip: typeof saved.keyStrip === 'boolean' ? saved.keyStrip : defaults.keyStrip,
      stepInput: saved.stepInput !== false,
      favourites: Array.isArray(saved.favourites)
        ? saved.favourites.filter((id): id is string => typeof id === 'string')
        : [],
      export: readExportSettings(saved.export),
    }
  } catch {
    return defaults
  }
}

/** Preferences of this browser. They belong to the person, not to a project. */
export const useSettings = create<Settings>()(() => read())

useSettings.subscribe((settings) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Private windows may refuse. The settings then last until the tab closes.
  }
})

export const updateSettings = (patch: Partial<Settings>) => useSettings.setState(patch)

export function toggleFavourite(soundId: string): void {
  const { favourites } = useSettings.getState()
  updateSettings({
    favourites: favourites.includes(soundId)
      ? favourites.filter((id) => id !== soundId)
      : [...favourites, soundId],
  })
}
