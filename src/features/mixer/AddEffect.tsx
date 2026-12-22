import type { ComponentProps } from 'react'
import { addEffect } from '../../app/mixerActions'
import { EFFECT_INFO, EFFECT_TYPES } from '../../core/effects'
import { Menu } from '../../ui/Menu'

interface Props {
  channelId: string
  trigger: ComponentProps<typeof Menu>['trigger']
}

/** The list of effects, behind any button that adds one. */
export const AddEffect = ({ channelId, trigger }: Props) => (
  <Menu
    items={EFFECT_TYPES.map((type) => ({
      label: EFFECT_INFO[type].label,
      hint: EFFECT_INFO[type].hint,
      onSelect: () => addEffect(channelId, type),
    }))}
    trigger={trigger}
  />
)
