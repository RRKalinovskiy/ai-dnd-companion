import type { ReactNode } from 'react'
import type { ItemRarity } from '@shared/phase6'

import { useI18n } from '../../i18n'
import { rarityLabel } from './tradeWindowModel'
import './RarityFrame.css'

export interface RarityFrameProps {
  rarity: ItemRarity
  /** Item name used in the accessible label and tooltip. */
  label: string
  /** Exactly one `ItemIcon`; the frame never adds another icon copy. */
  children: ReactNode
  className?: string
}

/**
 * Colour-coded item frame for the five frozen rarities. It is deliberately a
 * single wrapper: the caller supplies one `ItemIcon`, and the frame owns the
 * border, accessible name and rarity tooltip.
 */
export function RarityFrame({
  rarity,
  label,
  children,
  className
}: RarityFrameProps): JSX.Element {
  const { t } = useI18n()
  const title = `${label} · ${rarityLabel(rarity, t)}`
  const classes = ['rarity-frame', `rarity-frame--${rarity}`, className]
    .filter(Boolean)
    .join(' ')

  return (
    <span
      className={classes}
      data-rarity={rarity}
      role="img"
      aria-label={title}
      title={title}
    >
      {children}
    </span>
  )
}

export default RarityFrame
