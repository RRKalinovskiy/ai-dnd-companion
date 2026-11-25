import type { TranslationKey } from '../../i18n'

/**
 * Topbar new-game action copy.
 *
 * A live session is not a "new character" action any more: the only legal
 * creation path is a new world with its first hero, so the button opens the
 * world/hero menu and says "Change world". Without a session the same button
 * still starts the new-game flow and keeps the original label.
 */
export interface TopbarNewGameActionModel {
  readonly labelKey: TranslationKey
  readonly hintKey: TranslationKey
  readonly ariaLabelKey: TranslationKey
  readonly disabled: boolean
}

export function buildTopbarNewGameAction(
  hasCharacter: boolean,
  blocked = false
): TopbarNewGameActionModel {
  const base: Pick<
    TopbarNewGameActionModel,
    'labelKey' | 'hintKey' | 'ariaLabelKey'
  > = hasCharacter
    ? {
        labelKey: 'app.changeWorld',
        hintKey: 'app.changeWorldHint',
        ariaLabelKey: 'app.changeWorld'
      }
    : {
        labelKey: 'action.newCharacter',
        hintKey: 'app.createCharacterHint',
        ariaLabelKey: 'action.newCharacter'
      }

  return {
    labelKey: base.labelKey,
    hintKey: blocked ? 'app.createCharacterBlocked' : base.hintKey,
    ariaLabelKey: base.ariaLabelKey,
    disabled: blocked
  }
}
