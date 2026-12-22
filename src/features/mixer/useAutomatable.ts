import { automatable } from '../../app/automation'
import { useProject } from '../../state/projectStore'

/**
 * What the knobs of a channel need so that the song can move them. Asks for one
 * string, so that a channel only draws itself again if one of its own knobs
 * gets a curve or loses it.
 */
export function useAutomatable(channelId: string) {
  const moved = useProject((s) =>
    (s.project?.arrangement.clips ?? [])
      .flatMap((c) =>
        c.type === 'automation' && c.target.channelId === channelId
          ? [`${c.target.effectId}/${c.target.param}`]
          : [],
      )
      .join(' '),
  ).split(' ')
  return (effectId: string | null, param: string) =>
    automatable({ channelId, effectId, param }, moved.includes(`${effectId}/${param}`))
}
