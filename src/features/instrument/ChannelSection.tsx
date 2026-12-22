import { SlidersVertical } from 'lucide-react'
import { moveToChannel, openInMixer } from '../../app/mixerActions'
import { EFFECT_INFO } from '../../core/effects'
import { channelLabel, findChannel, sourcesOf, stripOrder } from '../../core/mixer'
import type { Track } from '../../core/schema'
import { useProject } from '../../state/projectStore'
import { Button } from '../../ui/Button'
import { Select } from '../../ui/controls'
import { PanelSection } from './PanelSection'

/** Where the track goes from here, and what waits for it there. */
export function ChannelSection({ track }: { track: Track }) {
  const project = useProject((s) => s.project)
  const channel = project && findChannel(project, track.channelId)
  if (!project || !channel) return null
  const isAlone = sourcesOf(project, channel.id).length === 1
  const others = stripOrder(project).filter((c) => c.kind === 'insert' && c.id !== channel.id)
  const active = channel.effects.filter((e) => e.enabled)
  return (
    <PanelSection
      title="Mixer"
      aside={
        <Button
          variant="quiet"
          className="h-8! px-2! text-ink-2!"
          data-hint={`Volume, sends and effects of ${channelLabel(project, channel.id)}`}
          onClick={() => openInMixer(channel.id)}
        >
          <SlidersVertical size={16} strokeWidth={1.75} />
          Open
        </Button>
      }
    >
      <Select
        compact
        label="Mixer channel"
        data-hint="Tracks in the same channel share its fader and its effects"
        className="w-full"
        value={channel.id}
        onChange={(event) => moveToChannel(track.id, event.target.value === 'own' ? null : event.target.value)}
      >
        <option value={channel.id}>{isAlone ? 'A channel of its own' : channelLabel(project, channel.id)}</option>
        {!isAlone && <option value="own">A channel of its own</option>}
        {others.map((other) => (
          <option key={other.id} value={other.id}>
            {`Together with ${channelLabel(project, other.id)}`}
          </option>
        ))}
      </Select>
      <p className="mt-2 text-xs text-ink-3">
        {active.length ? active.map((e) => EFFECT_INFO[e.type].label).join(', ') : 'No effects'}
      </p>
    </PanelSection>
  )
}
