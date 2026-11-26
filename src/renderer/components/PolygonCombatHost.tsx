import type { ReactElement } from 'react'
import type { Cell, CombatState } from '@shared/contracts'

import { useI18n } from '../../i18n'
import CombatWindow from './CombatWindow'

export interface PolygonCombatHostProps {
  /** Sandbox combat slice from `polygon:start`/`polygon:dispatch`. */
  combat: CombatState | null
  /** Local visibility flag; closing never touches the real snapshot. */
  open: boolean
  busy?: boolean
  error?: string | null
  /** Hero spell ids offered by the polygon console. */
  spells?: readonly string[]
  onBegin: () => void
  onMove: (combatantId: string, to: Cell) => void
  onAttack: (actorId: string, targetId: string) => void
  onNextTurn: () => void
  onEnd: () => void
  onCastSpell?: (spellId: string, targetIds: readonly string[]) => void
  onClose: () => void
}

/**
 * Release-safe Polygon host.
 *
 * It reuses the real `CombatWindow` in test mode, but draws a Polygon badge
 * and routes every action through the `polygon:*` callbacks instead of the
 * game store. The window is an overlay: closing it restores the previous
 * screen and leaves the authoritative snapshot untouched.
 */
export function PolygonCombatHost({
  combat,
  open,
  busy = false,
  error = null,
  spells = [],
  onBegin,
  onMove,
  onAttack,
  onNextTurn,
  onEnd,
  onCastSpell,
  onClose
}: PolygonCombatHostProps): ReactElement | null {
  const { t } = useI18n()

  if (!open || combat === null) {
    return null
  }

  return (
    <CombatWindow
      mode="test"
      modeLabel={t('polygon.badge')}
      combat={combat}
      busy={busy}
      error={error}
      spellChoices={spells}
      onBegin={onBegin}
      onMove={onMove}
      onAttack={onAttack}
      onNextTurn={onNextTurn}
      onEnd={onEnd}
      onClose={onClose}
      {...(onCastSpell === undefined ? {} : { onCastSpell })}
    />
  )
}

export default PolygonCombatHost
