import { create } from 'zustand'
import { describeProblem, describeTask, readAnswer } from '../core/assistant'
import { applyProposal, ProposalError } from '../core/proposal'
import type { Pattern, Project } from '../core/schema'
import { factorySounds, findSound, getLibrary } from '../library/catalog'
import { present, useProject } from '../state/projectStore'
import { setView, useView } from '../state/viewStore'
import { announce } from '../ui/hint'
import { isPitchedTrack } from '../library/songKey'

/**
 * The way to an AI chat and back leads through the clipboard. What comes back is
 * shown in the song at once, like the result of a tool, and waits for a yes or no.
 */

interface Selection {
  patternId: string | null
  trackId: string | null
}

export interface Suggestion {
  summary: string
  /** The song without it and with it, and what was open then. */
  base: Project
  result: Project
  before: Selection
  after: Selection
  /** The song without it is on the screen, to compare. */
  isBefore: boolean
}

interface AssistantState {
  /** Stays while the user is away in the chat. */
  wish: string
  suggestion: Suggestion | null
  /** Why the last answer could not be used, and what to tell the chat about it if it can help. */
  problem: { message: string; reply: string | null } | null
}

export const useAssistant = create<AssistantState>()(() => ({
  wish: '',
  suggestion: null,
  problem: null,
}))

export const setWish = (wish: string) => useAssistant.setState({ wish })

export function openAssistant(): void {
  // Whoever asks for more builds on what was suggested, not on what was before it.
  compareSuggestion(false)
  useAssistant.setState({ problem: null })
  setView({ asking: true })
}

/** Somebody may have a thousand samples. The names of these are enough for a chat. */
const OWN_SOUNDS_MAX = 60

/** The text for the chat, or null without a wish. */
export function taskForChat(): string | null {
  const { wish } = useAssistant.getState()
  const { project, patternId, trackId } = useProject.getState()
  if (!project || !wish.trim()) return null
  const own = getLibrary().sounds.filter((sound) => !sound.id.startsWith('factory.'))
  const sounds = [...factorySounds, ...own.slice(0, OWN_SOUNDS_MAX)]
  return describeTask({ wish, project, patternId, trackId, sounds, findSound })
}

/** True while the change comes from here. */
let isOwn = false

function show(suggestion: Suggestion, isBefore: boolean): void {
  const { base, result, before, after } = suggestion
  const wanted = isBefore ? base : result
  isOwn = true
  if (useProject.getState().project !== wanted) {
    present('suggestion', base, wanted, isBefore ? before : after)
  }
  isOwn = false
  useAssistant.setState({ suggestion: { ...suggestion, isBefore } })
}

/** Where there is something new to see: the pattern and the track it is about. Null if it is about none. */
function placeOf(base: Project, result: Project, before: Selection): Selection | null {
  const lanesBefore = new Map(base.patterns.map((p) => [p.id, p.lanes]))
  const isChanged = (pattern: Pattern) => lanesBefore.get(pattern.id) !== pattern.lanes
  const changed = result.patterns.filter(isChanged)
  const pattern = changed.find((p) => p.id === before.patternId) ?? changed[0]
  if (!pattern) return null
  const old = lanesBefore.get(pattern.id) ?? {}
  const tracks = result.tracks.filter((t) => pattern.lanes[t.id] !== old[t.id])
  const track =
    tracks.find((t) => t.id === before.trackId) ?? tracks.find((t) => isPitchedTrack(t)) ?? tracks[0]
  return { patternId: pattern.id, trackId: track?.id ?? before.trackId }
}

/** Takes what was copied from the chat. Returns whether it became a suggestion. */
export function takeAnswer(text: string): boolean {
  const { project: base, patternId, trackId } = useProject.getState()
  if (!base || !text.trim()) return false
  try {
    const proposal = readAnswer(text)
    const result = applyProposal(base, proposal, findSound)
    const before = { patternId, trackId }
    const place = placeOf(base, result, before)
    const suggestion = { summary: proposal.summary, base, result, before, after: place ?? before }
    show({ ...suggestion, isBefore: false }, false)
    // A song is seen best as a whole. A beat that also got a place in it is still a beat.
    const isSong = result.arrangement !== base.arrangement && place?.patternId !== patternId
    const { view, editor } = useView.getState()
    if (isSong) setView({ view: 'song' })
    else if (place && (view === 'song' || view === 'mixer')) setView({ view: editor })
    useAssistant.setState({ wish: '', problem: null })
    setView({ asking: false })
    return true
  } catch (error) {
    if (!(error instanceof ProposalError)) throw error
    const reply = error.problems.length ? describeProblem(error) : null
    useAssistant.setState({ problem: { message: error.message, reply } })
    return false
  }
}

export function compareSuggestion(isBefore: boolean): void {
  const { suggestion } = useAssistant.getState()
  if (suggestion) show(suggestion, isBefore)
}

const close = () => useAssistant.setState({ suggestion: null })

export function discardSuggestion(): void {
  compareSuggestion(true)
  close()
}

export function keepSuggestion(): void {
  compareSuggestion(false)
  close()
  announce('Suggestion kept. Ctrl Z takes it back')
}

// Whoever goes on working with a suggestion has accepted it.
useProject.subscribe((now, before) => {
  if (!isOwn && now.project !== before.project && useAssistant.getState().suggestion) close()
})
