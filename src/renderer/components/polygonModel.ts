import type {
  CharacterSheet,
  CombatState,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import type { PolygonApi } from '@shared/ipc'
import type { PolygonScenarioId } from '@shared/polygon'
import type { TestSessionState } from '@shared/testHarness'
import type { TranslationKey } from '../../i18n'

/**
 * Pure Polygon view rules.
 *
 * The topbar must offer the demo only when a hero is loaded and no real fight
 * owns the session. These helpers stay free of React and IPC so the same guard
 * is covered by the renderer flow test and used by `App`.
 */

export interface PolygonAvailability {
  hasHero: boolean
  combat: CombatState | null | undefined
  busy: boolean
}

/** Live means an unfinished real encounter; an ended result no longer blocks. */
export function isLiveCombat(combat: CombatState | null | undefined): boolean {
  return combat !== null && combat !== undefined && combat.status !== 'ended'
}

export function hasSelectedHero(snapshot: GameSnapshot | null | undefined): boolean {
  return (
    snapshot !== null &&
    snapshot !== undefined &&
    snapshot.character.id.trim().length > 0
  )
}

export function canStartPolygon(input: PolygonAvailability): boolean {
  return input.hasHero && !isLiveCombat(input.combat) && !input.busy
}

export function polygonHintKey(input: PolygonAvailability): TranslationKey {
  if (!input.hasHero) return 'polygon.noHero'
  if (isLiveCombat(input.combat)) return 'polygon.disabledCombat'
  if (input.busy) return 'polygon.busy'
  return 'polygon.hint'
}

/**
 * Spells offered by the Polygon console. Prepared ids are authoritative when
 * present; legacy sheets without the field may cast anything they know. The
 * engine still checks slots, range and targeting and returns a typed error.
 */
export function polygonSpellIds(
  sheet: CharacterSheet | null | undefined
): readonly string[] {
  if (sheet === null || sheet === undefined) return []
  const prepared = sheet.preparedSpellIds
  const spells =
    prepared === undefined
      ? sheet.spells
      : sheet.spells.filter((spell) => prepared.includes(spell.id))
  return spells.map((spell) => spell.id)
}

/** Short renderer-side message for a typed main failure. */
export function describePolygonError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    const message = error.message.replace(/\s+/g, ' ').trim()
    if (message.length > 0 && message.length <= 300) {
      return message
    }
  }
  return fallback
}

export interface PolygonFlowResult {
  state: TestSessionState | null
  error: string | null
}

/**
 * Thin renderer flow around `window.dnd.polygon`. It never falls back to
 * `game:dispatch`: a failure leaves the current sandbox window untouched and
 * only surfaces the typed main message.
 */
export async function startPolygonFlow(
  api: Pick<PolygonApi, 'start'>,
  errorFallback: string,
  scenarioId?: PolygonScenarioId
): Promise<PolygonFlowResult> {
  try {
    const state = await api.start(
      scenarioId === undefined ? undefined : { scenarioId }
    )
    return { state, error: null }
  } catch (error: unknown) {
    return { state: null, error: describePolygonError(error, errorFallback) }
  }
}

export async function dispatchPolygonFlow(
  api: Pick<PolygonApi, 'dispatch'>,
  intent: GameIntent,
  errorFallback: string
): Promise<PolygonFlowResult> {
  try {
    const state = await api.dispatch({ intent })
    return { state, error: null }
  } catch (error: unknown) {
    return { state: null, error: describePolygonError(error, errorFallback) }
  }
}

export async function closePolygonFlow(
  api: Pick<PolygonApi, 'close'>
): Promise<boolean> {
  try {
    const result = await api.close()
    return result.closed
  } catch {
    // The session is in-memory; the renderer hides it and a later start
    // replaces it. A failed close must not trap the player in the overlay.
    return false
  }
}
