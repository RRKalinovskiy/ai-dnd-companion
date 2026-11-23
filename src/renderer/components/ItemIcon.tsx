import { getItemIcon } from '../assets/registry'
import './ItemIcon.css'

export type ItemIconSize = 'sm' | 'md' | 'lg'

export interface ItemIconProps {
  /** Stable item id, for example `potion-of-healing`. */
  itemId?: string | null
  /** Display name, also used as a fallback lookup key. */
  name: string
  size?: ItemIconSize
  className?: string
  /** Set when the adjacent text already names the item. */
  decorative?: boolean
  /** Render the neutral diamond when no artwork exists. */
  showFallback?: boolean
}

/**
 * Shop or inventory illustration with a neutral fallback. The trade window can
 * ship with a small set of examples while the full icon library is authored.
 */
export function ItemIcon({
  itemId,
  name,
  size = 'md',
  className,
  decorative = true,
  showFallback = true
}: ItemIconProps): JSX.Element | null {
  const asset = getItemIcon(itemId) ?? getItemIcon(name)
  const classes = ['item-icon', `item-icon--${size}`, className].filter(Boolean).join(' ')

  if (asset === undefined) {
    if (!showFallback) return null
    return (
      <span className={`${classes} item-icon--fallback`} aria-hidden="true" title={name}>
        ◆
      </span>
    )
  }

  return (
    <span
      className={classes}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name}
    >
      <img src={asset.src} alt="" loading="lazy" draggable={false} />
    </span>
  )
}
