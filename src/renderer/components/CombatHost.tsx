import type { ReactElement } from 'react'
import type { Cell, CombatState } from '@shared/contracts'

import CombatWindow from './CombatWindow'

export interface CombatHostProps {
  /** Current snapshot combat slice; `null` means there is no combat to show. */
  combat: CombatState | null
  /** Local visibility flag. Closing hides the window; it never ends combat. */
  open: boolean
  busy?: boolean
  error?: string | null
  onBegin: () => void
  onMove: (combatantId: string, to: Cell) => void
  onAttack: (actorId: string, targetId: string) => void
  onNextTurn: () => void
  onEnd: () => void
  onClose: () => void
  /** Opens the existing spell panel above the combat window. */
  onOpenSpells?: () => void
  /** Optional V1 hook; the host does not call AI in this task. */
  onHandoffToAi?: () => void
}

/**
 * Game-mode host for the prop-driven `CombatWindow`.
 *
 * App owns the snapshot and dispatches intents; this component only decides
 * whether the single combat window is mounted. There is deliberately no
 * second combat surface in the main workspace.
 */
export function CombatHost({
  combat,
  open,
  busy = false,
  error = null,
  onBegin,
  onMove,
  onAttack,
  onNextTurn,
  onEnd,
  onClose,
  onOpenSpells,
  onHandoffToAi
}: CombatHostProps): ReactElement | null {
  if (!open || combat === null) {
    return null
  }

  return (
    <CombatWindow
      mode="game"
      combat={combat}
      busy={busy}
      error={error}
      onBegin={onBegin}
      onMove={onMove}
      onAttack={onAttack}
      onNextTurn={onNextTurn}
      onEnd={onEnd}
      onClose={onClose}
      {...(onOpenSpells === undefined ? {} : { onOpenSpells })}
      {...(onHandoffToAi === undefined ? {} : { onHandoffToAi })}
    />
  )
}

export default CombatHost
