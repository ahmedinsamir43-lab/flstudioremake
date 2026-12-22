import { PanelRight, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { newChannel } from '../../app/mixerActions'
import {
  canRoute,
  channelColor,
  channelLabel,
  isUsed,
  MASTER,
  openPaths,
  stripOrder,
} from '../../core/mixer'
import type { MixerChannel, Project } from '../../core/schema'
import { chosenChannel, setMixer, useMixer } from '../../state/mixerStore'
import { useProject } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { useStageFocus } from '../../ui/stageFocus'
import { EffectRack } from './EffectRack'
import { MasterStrip, Strip, type Peer } from './Strip'

const NOTHING: readonly Peer[] = []

const peersOf = (project: Project, kind: MixerChannel['kind']): Peer[] =>
  project.mixer
    .filter((c) => c.kind === kind)
    .map((c) => ({ id: c.id, name: channelLabel(project, c.id), color: channelColor(project, c) }))

/** Where the sounds of a song find their place next to each other. */
export function Mixer() {
  const project = useProject((s) => s.project)
  const trackId = useProject((s) => s.trackId)
  const picked = useMixer((s) => s.picked)
  const effectId = useMixer((s) => s.effectId)
  const rack = useMixer((s) => s.rack)
  const focus = useStageFocus()
  if (!project) return null
  const channelId = chosenChannel(project, trackId, picked)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...focus}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        <Button
          variant="quiet"
          className="h-8! px-2!"
          data-hint="A group carries several channels, so one fader and one effect act on all of them"
          onClick={() => newChannel('group')}
        >
          <Plus size={16} strokeWidth={1.75} />
          Group
        </Button>
        <Button
          variant="quiet"
          className="h-8! px-2!"
          data-hint="A return gets a share of every channel that sends to it, so one reverb serves the whole song"
          onClick={() => newChannel('return')}
        >
          <Plus size={16} strokeWidth={1.75} />
          Return
        </Button>
        <IconButton
          label="Effects"
          hint={rack ? 'Hide the effects of the chosen channel' : 'Show the effects of the chosen channel'}
          pressed={rack}
          className="ml-auto"
          onClick={() => setMixer({ rack: !rack })}
        >
          <PanelRight size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <Strips project={project} channelId={channelId} effectId={effectId} />
        {rack && <EffectRack key={channelId} project={project} channelId={channelId} />}
      </div>
    </div>
  )
}

interface StripsProps {
  project: Project
  channelId: string
  effectId: string | null
}

function Strips({ project, channelId, effectId }: StripsProps) {
  const { mixer, tracks, master } = project
  const { rows, groups: rowGroups } = project.arrangement
  // Everything else in a project may change without a strip having to be drawn again.
  const { order, returns, groups, isOpen } = useMemo(
    () => ({
      order: stripOrder(project),
      returns: peersOf(project, 'return'),
      groups: peersOf(project, 'group'),
      isOpen: openPaths(project),
    }),
    [mixer, tracks, rows, rowGroups], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const byName = new Map(groups.map((g) => [g.id, g]))
  const openId = (effects: MixerChannel['effects']) =>
    effects.some((e) => e.id === effectId) ? effectId : null

  return (
    <div
      data-stage
      tabIndex={0}
      aria-label="Channels"
      className="flex min-w-0 flex-1 overflow-auto bg-ground outline-none"
    >
      {order.map((channel) => (
        <Strip
          key={channel.id}
          channel={channel}
          name={channelLabel(project, channel.id)}
          color={channelColor(project, channel)}
          groupColor={
            channel.kind === 'group' ? channelColor(project, channel) : (byName.get(channel.output ?? '')?.color ?? null)
          }
          silent={!isOpen(channel, channel.output)}
          selected={channel.id === channelId}
          openId={openId(channel.effects)}
          returns={returns}
          groups={groupsFor(project, channel, groups)}
          removable={!isUsed(project, channel.id)}
        />
      ))}
      <div className="min-w-4 flex-1" />
      <div className="sticky right-0 z-10 flex max-md:static">
        <MasterStrip
          gainDb={master.gainDb}
          effects={master.effects}
          selected={channelId === MASTER}
          openId={openId(master.effects)}
          returnCount={returns.length}
        />
      </div>
    </div>
  )
}

/** The same list for every strip that may flow into all of them, so none is drawn again for it. */
function groupsFor(project: Project, channel: MixerChannel, groups: readonly Peer[]): readonly Peer[] {
  if (!groups.length) return NOTHING
  const allowed = groups.filter((g) => g.id !== channel.id && canRoute(project, channel.id, g.id))
  return allowed.length === groups.length ? groups : allowed
}
