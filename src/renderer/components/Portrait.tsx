import type { CSSProperties } from 'react'
import { getCharacterPortrait, initialsFor } from '../assets/registry'
import './Portrait.css'

export type PortraitSize = 'xs' | 'sm' | 'md' | 'lg'

export interface PortraitProps {
  /** Stable content id, for example `pc-liyel` or `comp-dorna`. */
  characterId?: string | null
  /** Display name, also used as a fallback lookup key. */
  name: string
  size?: PortraitSize
  className?: string
  /** Set when the adjacent text already names the character. */
  decorative?: boolean
}

/**
 * Circular character portrait with an initials fallback. Final artwork can be
 * dropped into `assets/portraits` without touching any screen.
 */
export function Portrait({
  characterId,
  name,
  size = 'md',
  className,
  decorative = false
}: PortraitProps): JSX.Element {
  const asset = getCharacterPortrait(characterId) ?? getCharacterPortrait(name)
  const classes = ['portrait', `portrait--${size}`, className].filter(Boolean).join(' ')
  const style = { '--portrait-accent': asset?.accent ?? 'var(--accent-strong)' } as CSSProperties

  return (
    <span
      className={classes}
      style={style}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name}
    >
      {asset === undefined ? (
        <span className="portrait__initials" aria-hidden="true">
          {initialsFor(name)}
        </span>
      ) : (
        <img src={asset.src} alt="" loading="lazy" draggable={false} />
      )}
    </span>
  )
}
