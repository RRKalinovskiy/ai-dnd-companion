import { createHash } from 'node:crypto'

import {
  CombatStateSchema,
  type Combatant,
  type CombatState
} from '../shared/contracts'
import {
  CombatOutcomeSchema,
  CombatResultSchema,
  type CombatEnemyResult,
  type CombatLootLine,
  type CombatObjectiveResult,
  type CombatOutcome,
  type CombatPartyMemberState,
  type CombatResult
} from '../shared/phase6'

/**
 * Phase 6 combat result builder (freeze §7.2, V0 plan E5.3).
 *
 * Pure and deterministic: it never reads the clock, never calls randomUUID,
 * never mutates its input and never ends/deletes a campaign. `resultId` and
 * `digest` are derived from the canonical result body, so calling the builder
 * twice with the same ended combat returns byte-identical data.
 *
 * Outcome ownership:
 * - `victory` is mechanical: every enemy is defeated and no PC has the `dead`
 *   condition. A PC at 0 HP is unconscious, not dead.
 * - `tpk` is mechanical: every PC has the explicit `dead` condition
 *   (companions do not prevent it).
 * - `character-death` is mechanical: at least one PC is dead, at least one
 *   remains alive (V1 lifecycle; V0 only renders it from fixtures).
 * - `defeat`, `retreat` and `enemies-fled` leave at least one enemy standing
 *   and no dead PC; the state alone cannot tell them apart, so they need an
 *   explicit engine outcome.
 *
 * V0 produces only `victory | defeat | retreat | enemies-fled`. Terminal
 * outcomes require the explicit `dead` condition (death saves or another
 * terminal mechanic); 0 HP alone is `unconscious`. The V1 terminal outcomes
 * stay buildable for contract fixtures and the result card, but the builder
 * fails closed with `v0Only` on by default: pass `v0Only: false` only from a
 * V1/contract-fixture caller.
 */

export const COMBAT_OUTCOMES = [
  'victory',
  'defeat',
  'retreat',
  'enemies-fled',
  'character-death',
  'tpk'
] as const satisfies readonly CombatOutcome[]

export const V0_PLAYABLE_OUTCOMES = [
  'victory',
  'defeat',
  'retreat',
  'enemies-fled'
] as const satisfies readonly CombatOutcome[]

export const CONTRACT_ONLY_OUTCOMES = [
  'character-death',
  'tpk'
] as const satisfies readonly CombatOutcome[]

export type V0CombatOutcome = (typeof V0_PLAYABLE_OUTCOMES)[number]
export type ContractOnlyCombatOutcome = (typeof CONTRACT_ONLY_OUTCOMES)[number]

export interface CombatOutcomeCampaignEffect {
  /** `none` until `CampaignService` is asked to end the campaign. */
  readonly campaignEffect: 'none' | 'ending'
  /** Explicit mapping to `CampaignEnding.cause`; `null` for playable outcomes. */
  readonly endingCause: 'character-death' | 'tpk' | null
  readonly v0Playable: boolean
}

/**
 * Contract mapping only. Building or rendering a result never applies it:
 * `CampaignService.end` is the sole owner of `CampaignState.ending`.
 */
export const COMBAT_OUTCOME_CAMPAIGN_EFFECT: Readonly<
  Record<CombatOutcome, CombatOutcomeCampaignEffect>
> = Object.freeze({
  victory: Object.freeze({
    campaignEffect: 'none',
    endingCause: null,
    v0Playable: true
  }),
  defeat: Object.freeze({
    campaignEffect: 'none',
    endingCause: null,
    v0Playable: true
  }),
  retreat: Object.freeze({
    campaignEffect: 'none',
    endingCause: null,
    v0Playable: true
  }),
  'enemies-fled': Object.freeze({
    campaignEffect: 'none',
    endingCause: null,
    v0Playable: true
  }),
  'character-death': Object.freeze({
    campaignEffect: 'ending',
    endingCause: 'character-death',
    v0Playable: false
  }),
  tpk: Object.freeze({
    campaignEffect: 'ending',
    endingCause: 'tpk',
    v0Playable: false
  })
})

export type CombatResultErrorCode =
  | 'invalid-input'
  | 'combat-not-ended'
  | 'no-party'
  | 'invalid-outcome'
  | 'outcome-mismatch'
  | 'v0-outcome-not-allowed'
  | 'invalid-result'

export class CombatResultError extends Error {
  readonly code: CombatResultErrorCode

  constructor(code: CombatResultErrorCode, message: string) {
    super(message)
    this.name = 'CombatResultError'
    this.code = code
  }
}

export interface BuildCombatResultInput {
  /** The ended `CombatState`; active/setup states are rejected. */
  combat: CombatState
  /**
   * The starting snapshot, or its combatant list. Only the party (`player` +
   * `companion`) is read, and only for `partyBefore`; `partyAfter` always comes
   * from `combat`.
   */
  before: CombatState | readonly Combatant[]
  /**
   * Explicit engine outcome. Required to distinguish `defeat`, `retreat` and
   * `enemies-fled`, which look identical in state. Mechanical outcomes are
   * checked against the state and rejected when inconsistent.
   */
  outcome?: CombatOutcome
  /** Engine-computed rewards. The builder does not invent loot or XP. */
  loot?: readonly CombatLootLine[]
  xp?: number
  /** Overrides the outcome-based objective default. */
  objective?: CombatObjectiveResult
  /** Authored events; placed before log-derived events and de-duplicated. */
  keyEvents?: readonly string[]
  /**
   * V0 runtime guard. Defaults to `true`, so a production caller that forgets
   * the flag still cannot build `character-death`/`tpk`. Contract fixtures and
   * the result card pass `false` explicitly.
   */
  v0Only?: boolean
}

export type CombatResultInput = BuildCombatResultInput

export type CombatResultBody = Omit<CombatResult, 'resultId' | 'digest'>

const PLACEHOLDER_RESULT_ID = '00000000-0000-4000-8000-000000000000'
const PLACEHOLDER_DIGEST = 'sha256:pending'
const MAX_KEY_EVENTS = 50
const MAX_KEY_EVENT_LENGTH = 500
const DIGEST_PREFIX = 'sha256:'
const SHA256_HEX_LENGTH = 64

export function isV0PlayableOutcome(
  outcome: CombatOutcome
): outcome is V0CombatOutcome {
  return (V0_PLAYABLE_OUTCOMES as readonly CombatOutcome[]).includes(outcome)
}

export function campaignEndingCauseForOutcome(
  outcome: CombatOutcome
): 'character-death' | 'tpk' | null {
  return COMBAT_OUTCOME_CAMPAIGN_EFFECT[outcome].endingCause
}

/**
 * Standalone outcome resolver. `buildCombatResult` uses the same rules after
 * parsing the state, so callers can show a prediction without building a full
 * result.
 */
export function resolveCombatOutcome(
  combat: CombatState,
  explicitOutcome?: CombatOutcome
): CombatOutcome {
  return resolveParsedOutcome(parseCombatState(combat), explicitOutcome)
}

export function buildCombatResult(input: BuildCombatResultInput): CombatResult {
  const combat = parseCombatState(input.combat)
  assertEnded(combat)

  const beforeCombatants = readBeforeCombatants(input.before)
  const partyBefore = beforeCombatants.filter(isPartyMember).map(toPartyMember)
  const partyAfter = combat.combatants.filter(isPartyMember).map(toPartyMember)

  if (partyBefore.length === 0) {
    throw new CombatResultError(
      'no-party',
      'Стартовый снимок боя не содержит ни одного участника партии.'
    )
  }
  if (partyAfter.length === 0) {
    throw new CombatResultError(
      'no-party',
      'Завершённый бой не содержит ни одного участника партии.'
    )
  }

  const outcome = resolveParsedOutcome(combat, input.outcome)
  if (input.v0Only !== false && !isV0PlayableOutcome(outcome)) {
    throw new CombatResultError(
      'v0-outcome-not-allowed',
      `Исход ${outcome} доступен только контрактным фикстурам, не V0-бою.`
    )
  }

  const body: CombatResultBody = {
    combatId: combat.id,
    encounterId: combat.encounterId,
    outcome,
    rounds: combat.round,
    partyBefore,
    partyAfter,
    enemies: combat.combatants.filter(isEnemy).map(toEnemyResult),
    loot: copyLoot(input.loot ?? []),
    xp: input.xp ?? 0,
    objective: input.objective ?? defaultObjective(outcome, combat),
    keyEvents: collectKeyEvents(combat, input.keyEvents ?? [])
  }

  const sanitized = validateBody(body)
  const digest = computeCombatResultDigest(sanitized)
  const resultId = resultIdFromDigest(digest)
  const parsed = CombatResultSchema.safeParse({ ...sanitized, resultId, digest })
  if (!parsed.success) {
    throw new CombatResultError(
      'invalid-result',
      `Собранный CombatResult не прошёл схему: ${formatIssues(parsed.error)}.`
    )
  }

  return parsed.data
}

/**
 * Stable `sha256:<64 hex>` over the canonical body. The body excludes
 * `resultId` and `digest`, so the id can be derived from the digest without a
 * cycle. Object keys are sorted; arrays keep their contract order.
 */
export function computeCombatResultDigest(body: CombatResultBody): string {
  const hash = createHash('sha256').update(canonicalJson(body), 'utf8').digest('hex')
  return `${DIGEST_PREFIX}${hash}`
}

function resolveParsedOutcome(
  combat: CombatState,
  explicitOutcome?: CombatOutcome
): CombatOutcome {
  assertEnded(combat)

  const pcs = combat.combatants.filter((combatant) => combatant.kind === 'player')
  if (pcs.length === 0) {
    throw new CombatResultError(
      'no-party',
      'В бою нет ни одного персонажа игрока (kind=player).'
    )
  }

  const livingEnemies = combat.combatants.filter(
    (combatant) => combatant.kind === 'enemy' && isAlive(combatant)
  )
  // 0 HP alone is unconscious. Only the explicit `dead` condition is terminal,
  // so death saves (V1) or a terminal effect must have set it first.
  const allPcsDead = pcs.every(isDead)
  const anyPcDead = pcs.some(isDead)

  if (explicitOutcome !== undefined) {
    const parsed = CombatOutcomeSchema.safeParse(explicitOutcome)
    if (!parsed.success) {
      throw new CombatResultError(
        'invalid-outcome',
        `Неизвестный исход боя: ${JSON.stringify(explicitOutcome)}.`
      )
    }
    const outcome = parsed.data

    switch (outcome) {
      case 'tpk':
        if (!allPcsDead) {
          throw new CombatResultError(
            'outcome-mismatch',
            'Исход tpk требует, чтобы все персонажи игрока были мертвы (condition dead).'
          )
        }
        return 'tpk'
      case 'character-death':
        if (allPcsDead) {
          throw new CombatResultError(
            'outcome-mismatch',
            'Гибель всех PC — это tpk, а не character-death.'
          )
        }
        if (!anyPcDead) {
          throw new CombatResultError(
            'outcome-mismatch',
            'Исход character-death требует хотя бы одного мёртвого персонажа игрока (condition dead).'
          )
        }
        return 'character-death'
      case 'victory':
        if (anyPcDead) {
          throw new CombatResultError(
            'outcome-mismatch',
            'Гибель PC не может быть заявлена как victory; используйте character-death/tpk.'
          )
        }
        if (livingEnemies.length > 0) {
          throw new CombatResultError(
            'outcome-mismatch',
            'Исход victory требует, чтобы все враги были повержены.'
          )
        }
        return 'victory'
      case 'defeat':
      case 'retreat':
      case 'enemies-fled':
        if (anyPcDead) {
          throw new CombatResultError(
            'outcome-mismatch',
            `Исход ${outcome} несовместим с гибелью PC; используйте character-death.`
          )
        }
        if (livingEnemies.length === 0) {
          throw new CombatResultError(
            'outcome-mismatch',
            `Исход ${outcome} требует хотя бы одного живого врага.`
          )
        }
        return outcome
    }
  }

  if (allPcsDead) {
    return 'tpk'
  }
  if (anyPcDead) {
    return 'character-death'
  }
  if (livingEnemies.length === 0) {
    return 'victory'
  }
  return 'defeat'
}

function parseCombatState(value: CombatState): CombatState {
  const parsed = CombatStateSchema.safeParse(value)
  if (!parsed.success) {
    throw new CombatResultError(
      'invalid-input',
      `Некорректное состояние боя: ${formatIssues(parsed.error)}.`
    )
  }
  return parsed.data
}

function assertEnded(combat: CombatState): void {
  if (combat.status !== 'ended') {
    throw new CombatResultError(
      'combat-not-ended',
      'CombatResult строится только из завершённого боя (status=ended).'
    )
  }
}

function readBeforeCombatants(
  before: CombatState | readonly Combatant[]
): readonly Combatant[] {
  if (Array.isArray(before)) {
    return before as readonly Combatant[]
  }

  const state = before as CombatState
  const parsed = CombatStateSchema.safeParse(state)
  if (!parsed.success) {
    throw new CombatResultError(
      'invalid-input',
      `Некорректный стартовый снимок боя: ${formatIssues(parsed.error)}.`
    )
  }
  return parsed.data.combatants
}

function isPartyMember(combatant: Combatant): boolean {
  return combatant.kind === 'player' || combatant.kind === 'companion'
}

function isEnemy(combatant: Combatant): boolean {
  return combatant.kind === 'enemy'
}

function isAlive(combatant: Combatant): boolean {
  return combatant.hp.current > 0 && !isDead(combatant)
}

/** Only the explicit terminal condition counts as death. */
function isDead(combatant: Combatant): boolean {
  return combatant.conditions.includes('dead')
}

/** `defeated` covers both death and being down at 0 HP. */
function isDefeated(combatant: Combatant): boolean {
  return isDead(combatant) || combatant.hp.current <= 0
}

function toPartyMember(combatant: Combatant): CombatPartyMemberState {
  return {
    id: combatant.id,
    name: combatant.name,
    hp: combatant.hp.current,
    maxHp: combatant.hp.max,
    conditions: [...combatant.conditions],
    // 0 HP is unconscious, not dead: `alive` reflects death only, while
    // `conditions` carries `unconscious`/`dead` for the card.
    alive: !isDead(combatant)
  }
}

function toEnemyResult(combatant: Combatant): CombatEnemyResult {
  return {
    id: combatant.id,
    name: combatant.name,
    defeated: isDefeated(combatant)
  }
}

function copyLoot(loot: readonly CombatLootLine[]): CombatLootLine[] {
  return loot.map((line) => ({ itemId: line.itemId, quantity: line.quantity }))
}

function defaultObjective(
  outcome: CombatOutcome,
  combat: CombatState
): CombatObjectiveResult {
  const objective = combat.setup?.objective?.trim() ?? ''
  if (objective === '') {
    return 'none'
  }

  switch (outcome) {
    case 'victory':
      return 'complete'
    case 'enemies-fled':
      return 'partial'
    default:
      return 'failed'
  }
}

function collectKeyEvents(
  combat: CombatState,
  extra: readonly string[]
): string[] {
  const events: string[] = []
  const seen = new Set<string>()

  const add = (raw: string): void => {
    const text = raw.replace(/\s+/gu, ' ').trim().slice(0, MAX_KEY_EVENT_LENGTH)
    if (text === '' || seen.has(text)) {
      return
    }
    seen.add(text)
    events.push(text)
  }

  for (const event of extra) {
    add(event)
  }
  for (const line of combat.log) {
    if (isKeyEventLine(line)) {
      add(line)
    }
  }

  const telegraph = combat.phase?.telegraph
  if (telegraph !== undefined && telegraph !== null) {
    add(telegraph.announcement)
  }

  return events.slice(0, MAX_KEY_EVENTS)
}

function isKeyEventLine(line: string): boolean {
  const text = line.trim()
  return (
    /^Фаза\s+\d+\s*:/u.test(text) ||
    /повержен/iu.test(text) ||
    /^Бой\s+[«"]/u.test(text) ||
    /^Бой\s+(начался|завершён)/u.test(text)
  )
}

function validateBody(body: CombatResultBody): CombatResultBody {
  const parsed = CombatResultSchema.safeParse({
    ...body,
    resultId: PLACEHOLDER_RESULT_ID,
    digest: PLACEHOLDER_DIGEST
  })
  if (!parsed.success) {
    throw new CombatResultError(
      'invalid-result',
      `Собранный CombatResult не прошёл схему: ${formatIssues(parsed.error)}.`
    )
  }

  return {
    combatId: parsed.data.combatId,
    encounterId: parsed.data.encounterId,
    outcome: parsed.data.outcome,
    rounds: parsed.data.rounds,
    partyBefore: parsed.data.partyBefore,
    partyAfter: parsed.data.partyAfter,
    enemies: parsed.data.enemies,
    loot: parsed.data.loot,
    xp: parsed.data.xp,
    objective: parsed.data.objective,
    keyEvents: parsed.data.keyEvents
  }
}

function resultIdFromDigest(digest: string): string {
  const hex = digest.startsWith(DIGEST_PREFIX)
    ? digest.slice(DIGEST_PREFIX.length)
    : digest

  if (hex.length !== SHA256_HEX_LENGTH || !/^[0-9a-f]+$/u.test(hex)) {
    throw new CombatResultError(
      'invalid-result',
      'Ожидался sha256 digest из 64 hex-символов.'
    )
  }

  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)
  const value =
    `${hex.slice(0, 12)}4${hex.slice(13, 16)}` +
    `${variant}${hex.slice(17, 32)}`

  return (
    `${value.slice(0, 8)}-${value.slice(8, 12)}-` +
    `${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20, 32)}`
  )
}

function canonicalJson(value: unknown): string {
  if (value === null) {
    return 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function formatIssues(error: {
  issues: Array<{ path: Array<string | number>; message: string }>
}): string {
  const issue = error.issues[0]
  if (issue === undefined) {
    return '<root>'
  }
  const path = issue.path.length > 0 ? issue.path.join('.') : '<root>'
  return `${path}: ${issue.message}`
}
