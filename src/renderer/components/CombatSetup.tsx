import { useId } from 'react'
import type { ReactElement } from 'react'
import type { CombatState, Combatant } from '@shared/contracts'

import { useI18n } from '../../i18n'
import {
  bossPhaseLabel,
  bossStatus,
  combatantSide,
  isLiving,
  kindLabel,
  mapLabel,
  sideLabel,
  tokenForCombatant,
  type Translate
} from './combatWindowModel'

export interface CombatSetupProps {
  combat: CombatState
  busy?: boolean
  onBegin: () => void
}

function tokenPosition(
  combat: CombatState,
  combatant: Combatant,
  t: Translate
): string {
  const token = tokenForCombatant(combat.tokens, combatant.id)
  if (token === undefined) return t('combat.setup.outsideGrid')
  return t('combat.setup.cellPosition', {
    x: token.cell.x + 1,
    y: token.cell.y + 1
  })
}

function canBeginCombat(combat: CombatState, busy: boolean): boolean {
  return (
    combat.status === 'setup' &&
    !busy &&
    combat.combatants.some((combatant) => isLiving(combatant))
  )
}

function beginTitle(combat: CombatState, busy: boolean, t: Translate): string {
  if (combat.status === 'active') return t('combat.setup.alreadyActive')
  if (combat.status === 'ended') return t('combat.setup.alreadyEnded')
  if (busy) return t('combat.setup.busyTitle')
  if (!combat.combatants.some((combatant) => isLiving(combatant))) {
    return t('combat.setup.allDown')
  }
  return t('combat.setup.beginTitle')
}

/**
 * Setup/placement summary for an engine-created combat.
 *
 * The engine has already placed every token. This screen never starts a
 * combat on its own: it only confirms the pending `setup` state with
 * `onBegin`, so there is no manual "create encounter" path in the renderer.
 */
export function CombatSetup({
  combat,
  busy = false,
  onBegin
}: CombatSetupProps): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  const noteId = useId()

  const party = combat.combatants.filter(
    (combatant) => combatantSide(combatant) === 'party'
  )
  const enemies = combat.combatants.filter(
    (combatant) => combatantSide(combatant) === 'enemy'
  )
  const neutral = combat.combatants.filter(
    (combatant) => combatantSide(combatant) === 'neutral'
  )
  const boss = bossStatus(combat)
  const canBegin = canBeginCombat(combat, busy)
  const objective = combat.setup?.objective

  return (
    <section className="cw-setup" aria-labelledby={headingId}>
      <header className="cw-setup__head">
        <p className="cw-panel__eyebrow">{t('combat.setup.eyebrow')}</p>
        <h2 className="cw-panel__title" id={headingId}>
          {t('combat.setup.title')}
        </h2>
        <p className="cw-panel__meta">
          {combat.setup === undefined
            ? mapLabel(undefined, t)
            : t('combat.mapMeta', {
                map: mapLabel(combat.setup.mapId, t),
                width: combat.setup.width,
                height: combat.setup.height
              })}
        </p>
      </header>

      {objective !== undefined && objective.trim().length > 0 ? (
        <p className="cw-setup__objective">
          <span className="cw-setup__objective-label">
            {t('combat.setup.objective')}
          </span>
          {objective}
        </p>
      ) : null}

      <dl
        className="cw-setup__summary"
        aria-label={t('combat.setup.summaryAria')}
      >
        <div className="cw-setup__summary-item">
          <dt>{sideLabel('party', t)}</dt>
          <dd>
            {party.filter((combatant) => isLiving(combatant)).length} / {party.length}
          </dd>
        </div>
        <div className="cw-setup__summary-item">
          <dt>{sideLabel('enemy', t)}</dt>
          <dd>
            {enemies.filter((combatant) => isLiving(combatant)).length} / {enemies.length}
          </dd>
        </div>
        <div className="cw-setup__summary-item">
          <dt>{sideLabel('neutral', t)}</dt>
          <dd>{neutral.length}</dd>
        </div>
        <div className="cw-setup__summary-item">
          <dt>{t('combat.initiative')}</dt>
          <dd>{t('combat.setup.notRolled')}</dd>
        </div>
      </dl>

      {boss !== null ? (
        <div className="cw-setup__boss">
          <span className="badge badge--danger">{t('combat.boss')}</span>
          <div className="cw-setup__boss-body">
            <strong>{boss.combatant?.name ?? boss.phase.name}</strong>
            <span>{bossPhaseLabel(boss.phase, t)}</span>
            <span>
              {t('combat.bossThreshold', { percent: boss.phase.atHpPercent })}
            </span>
          </div>
        </div>
      ) : null}

      <div className="cw-setup__placements">
        <h3 className="cw-setup__subheading">{t('combat.setup.tokens')}</h3>
        <ul
          className="cw-setup__list"
          aria-label={t('combat.setup.placementsAria')}
        >
          {combat.combatants.map((combatant) => {
            const side = combatantSide(combatant)
            const down = !isLiving(combatant)
            return (
              <li
                key={combatant.id}
                className={`cw-setup__placement cw-setup__placement--${side}${
                  down ? ' is-down' : ''
                }`}
              >
                <span className="cw-setup__placement-name">{combatant.name}</span>
                <span className="cw-setup__placement-kind">
                  {kindLabel(combatant.kind, t)}
                </span>
                <span className="cw-setup__placement-cell">
                  {tokenPosition(combat, combatant, t)}
                </span>
                <span className="sr-only">
                  {t('combat.setup.placementStatus', {
                    side: sideLabel(side, t),
                    status: down
                      ? t('combat.setup.down')
                      : t('combat.setup.ready')
                  })}
                </span>
              </li>
            )
          })}
        </ul>
      </div>

      <p className="cw-setup__note" id={noteId}>
        {t('combat.setup.note')}
      </p>

      <button
        type="button"
        className="btn btn--primary cw-setup__begin"
        disabled={!canBegin}
        title={beginTitle(combat, busy, t)}
        aria-describedby={noteId}
        onClick={onBegin}
      >
        {busy ? t('combat.setup.beginBusy') : t('combat.setup.begin')}
      </button>

      <p className="cw-setup__hint" role="status" aria-live="polite">
        {busy ? t('combat.setup.hintBusy') : t('combat.setup.hint')}
      </p>
    </section>
  )
}

export default CombatSetup
