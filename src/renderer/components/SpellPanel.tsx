import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import type {
  Ability,
  CharacterSheet as CharacterSheetData,
  Combatant,
  CombatEconomy,
  GameSnapshot,
  Spell,
  SpellEffect
} from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'
import { spellLimitsFor } from '@core/characterProgression'
import { useI18n } from '../../i18n'
import type { TranslationParams } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'
import {
  localizeCastingTime,
  localizeComponents,
  localizeDuration,
  localizeRange,
  localizeSpellSchool
} from '../../i18n/spellMetaRu'
import { useGame } from '../hooks/useGame'
import { useGameStore } from '../store/gameStore'
import './SpellPanel.css'

export interface SpellPanelProps {
  /** Character id or combatant id. Defaults to the player character. */
  actorId?: string
  /** Heading level for the panel title; embedded sheets use 4. */
  headingLevel?: 2 | 3 | 4
  className?: string
  /** Anchor target used by the character sheet's spell section. */
  id?: string
}

type CastCost = 'action' | 'bonus' | 'reaction' | 'free' | 'other'
type TargetMode = 'none' | 'enemy' | 'ally' | 'any'

interface SlotOption {
  level: number
  remaining: number
  max: number
}

interface SpellContext {
  sheet: CharacterSheetData | null
  actor: Combatant | null
  active: Combatant | null
  spells: Spell[]
}

const AUTOMATION_KEYS: Record<Spell['automation'], string> = {
  full: 'builder.automation.full',
  guided: 'builder.automation.guided',
  reference: 'builder.automation.reference'
}

const AUTOMATION_BADGES: Record<Spell['automation'], string> = {
  full: 'badge badge--success',
  guided: 'badge badge--warning',
  reference: 'badge'
}

const ABILITY_KEYS: Record<Ability, string> = {
  str: 'stats.str',
  dex: 'stats.dex',
  con: 'stats.con',
  int: 'stats.int',
  wis: 'stats.wis',
  cha: 'stats.cha'
}

const SPELLCASTING_ABILITY: Record<string, Ability> = {
  artificer: 'int',
  bard: 'cha',
  cleric: 'wis',
  druid: 'wis',
  paladin: 'cha',
  ranger: 'wis',
  sorcerer: 'cha',
  warlock: 'cha',
  wizard: 'int'
}

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

const COST_KEYS: Record<CastCost, string> = {
  action: 'spells.cost.action',
  bonus: 'spells.cost.bonus',
  reaction: 'spells.cost.reaction',
  free: 'spells.cost.free',
  other: 'spells.cost.other'
}

const EFFECT_KIND_KEYS: Record<SpellEffect['kind'], string> = {
  attack: 'spells.effectKind.attack',
  save: 'spells.effectKind.save',
  heal: 'spells.effectKind.heal',
  condition: 'spells.effectKind.condition',
  utility: 'spells.effectKind.utility'
}

const TARGET_KEYS: Record<SpellEffect['target'], string> = {
  self: 'spells.effectTarget.self',
  one: 'spells.effectTarget.one',
  'all-enemies': 'spells.effectTarget.allEnemies'
}

type Translate = (key: string, params?: TranslationParams) => string

const CONDITION_LABELS_KIND = 'condition' as const

const DAMAGE_TYPE_KEYS: Record<string, string> = {
  acid: 'sheet.damage.acid',
  bludgeoning: 'sheet.damage.bludgeoning',
  cold: 'sheet.damage.cold',
  fire: 'sheet.damage.fire',
  force: 'sheet.damage.force',
  lightning: 'sheet.damage.lightning',
  necrotic: 'sheet.damage.necrotic',
  piercing: 'sheet.damage.piercing',
  poison: 'sheet.damage.poison',
  psychic: 'sheet.damage.psychic',
  radiant: 'sheet.damage.radiant',
  slashing: 'sheet.damage.slashing',
  thunder: 'sheet.damage.thunder'
}

function levelLabel(level: number, t: Translate): string {
  return level === 0 ? t('spells.cantrip') : t('spells.level', { level })
}

function spellName(spell: Spell): string {
  return localizedName('spell', spell.id, spell.name)
}

function spellDescription(spell: Spell): string {
  return localizedDescription('spell', spell.id, spell.description)
}

function automationOf(spell: Spell): Spell['automation'] {
  return spell.effect?.automation ?? spell.automation
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function conditionLabel(value: string): string {
  return localizedName(CONDITION_LABELS_KIND, value, titleCaseId(value))
}

/** Latin-only SRD text is untranslated; show the original with an EN marker. */
function isEnglishText(text: string): boolean {
  return /[A-Za-z]/.test(text) && !/[\u0400-\u04FF]/.test(text)
}

function EnBadge(): ReactElement {
  const { t } = useI18n()
  return (
    <span
      className="badge badge--info spell-panel__en-badge"
      lang="en"
      title={t('sheet.enBadgeTitle')}
    >
      EN
    </span>
  )
}

function abilityLabel(value: Ability, t: Translate): string {
  return t(ABILITY_KEYS[value])
}

function damageTypeLabel(value: string, t: Translate): string {
  const key = DAMAGE_TYPE_KEYS[value.toLowerCase()]
  return key === undefined ? value : t(key)
}

function describeEffect(effect: SpellEffect, t: Translate): string {
  const parts: string[] = [t(EFFECT_KIND_KEYS[effect.kind]), t(TARGET_KEYS[effect.target])]

  if (effect.saveAbility !== undefined) {
    parts.push(t('spells.effectSave', { ability: abilityLabel(effect.saveAbility, t) }))
  }
  if (effect.damage !== undefined) {
    parts.push(
      effect.damageType !== undefined
        ? t('spells.effectDamageTyped', {
            damage: effect.damage,
            type: damageTypeLabel(effect.damageType, t)
          })
        : t('spells.effectDamage', { damage: effect.damage })
    )
  }
  if (effect.heal !== undefined) {
    parts.push(t('spells.effectHeal', { heal: effect.heal }))
  }
  if (effect.condition !== undefined) {
    parts.push(t('spells.effectCondition', { condition: conditionLabel(effect.condition) }))
  }
  if (effect.halfOnSave) {
    parts.push(t('spells.effectHalfOnSave'))
  }

  return parts.join(' · ')
}

/**
 * Casting-time stems in Russian (written as code points) and English. Spells
 * store English SRD text, but older saves may carry localized values.
 */
const BONUS_CAST = /(?:\u0431\u043e\u043d\u0443\u0441|bonus)/u
const REACTION_CAST = /(?:\u0440\u0435\u0430\u043a\u0446|reaction)/u
const FREE_CAST = /(?:\u0441\u0432\u043e\u0431\u043e\u0434|free)/u
const ACTION_CAST = /(?:\u0434\u0435\u0439\u0441\u0442\u0432|action)/u

function castCost(castingTime: string): CastCost {
  const value = castingTime.toLocaleLowerCase('ru')
  if (BONUS_CAST.test(value)) return 'bonus'
  if (REACTION_CAST.test(value)) return 'reaction'
  if (FREE_CAST.test(value)) return 'free'
  if (ACTION_CAST.test(value)) return 'action'
  return 'other'
}

function targetModeFor(effect: SpellEffect | undefined): TargetMode {
  if (effect === undefined || effect.target !== 'one') return 'none'
  if (effect.kind === 'heal') return 'ally'
  if (effect.kind === 'attack' || effect.kind === 'save' || effect.kind === 'condition') {
    return 'enemy'
  }
  if (effect.damage !== undefined || effect.condition !== undefined) return 'enemy'
  return 'any'
}

function livingTargets(combatants: readonly Combatant[], mode: TargetMode): Combatant[] {
  if (mode === 'none') return []
  return combatants.filter((combatant) => {
    const dead = combatant.conditions.includes('dead')
    if (mode === 'ally') return combatant.kind !== 'enemy' && !dead
    if (mode === 'enemy') return combatant.kind === 'enemy' && combatant.hp.current > 0
    return !dead
  })
}

function availableSlots(sheet: CharacterSheetData, spell: Spell): SlotOption[] {
  if (spell.level === 0) return []

  const options: SlotOption[] = []
  for (let level = spell.level; level <= 9; level += 1) {
    const resource = sheet.spellSlots[String(level)]
    if (resource === undefined) continue
    const remaining = Math.max(0, resource.max - resource.used)
    if (remaining > 0) {
      options.push({ level, remaining, max: resource.max })
    }
  }
  return options
}

function findSheet(snapshot: GameSnapshot, sheetId: string): CharacterSheetData | null {
  if (snapshot.character.id === sheetId) return snapshot.character
  return snapshot.companions.find((companion) => companion.sheet.id === sheetId)?.sheet ?? null
}

function sortSpells(spells: readonly Spell[]): Spell[] {
  return [...spells].sort((left, right) => {
    if (left.level !== right.level) return left.level - right.level
    return spellName(left).localeCompare(spellName(right), 'ru')
  })
}

function resolveSpellContext(
  snapshot: GameSnapshot | null,
  requestedActorId: string | undefined
): SpellContext {
  if (snapshot === null) {
    return {
      sheet: null,
      actor: null,
      active: null,
      spells: []
    }
  }

  const combatants = snapshot.combat?.combatants ?? []
  const active = combatants.find((combatant) => combatant.isActive) ?? null
  const requested = requestedActorId?.trim() ?? ''
  const requestedSheet = requested.length > 0 ? findSheet(snapshot, requested) : null
  const playerCombatant = combatants.find((combatant) => combatant.kind === 'player') ?? null
  const matchedActor =
    requested.length > 0
      ? (combatants.find(
          (combatant) => combatant.id === requested || combatant.characterId === requested
        ) ?? null)
      : null
  const actor = requested.length > 0 ? matchedActor : playerCombatant

  const sheetId =
    actor?.characterId ?? actor?.id ?? (requested.length > 0 ? requested : snapshot.character.id)
  const sheet = requestedSheet ?? findSheet(snapshot, sheetId)

  return {
    sheet,
    actor,
    active,
    spells: sheet !== null ? sortSpells(sheet.spells) : []
  }
}

const INCAPACITATING_CONDITIONS = new Set([
  'incapacitated',
  'stunned',
  'paralyzed',
  'petrified',
  'unconscious'
])

function isIncapacitating(conditions: readonly string[]): boolean {
  return conditions.some((condition) => INCAPACITATING_CONDITIONS.has(condition))
}

interface CastCheckInput {
  snapshot: GameSnapshot | null
  loading: boolean
  sheet: CharacterSheetData | null
  actor: Combatant | null
  active: Combatant | null
  economy: CombatEconomy
  spell: Spell | null
  prepared: boolean
  cost: CastCost
  slotOptions: readonly SlotOption[]
  selectedSlotLevel: number | undefined
  targetMode: TargetMode
  targetCandidates: readonly Combatant[]
  selectedTarget: Combatant | null
  enemyCount: number
  isCasting: boolean
  t: Translate
}

function castBlockReason(input: CastCheckInput): string | null {
  const { t } = input
  if (input.isCasting) return t('spells.castingInProgress')
  if (input.loading) {
    return input.snapshot === null ? t('spells.loading') : t('spells.stateUpdating')
  }
  if (input.snapshot === null) return t('spells.notLoaded')
  if (input.sheet === null) return t('spells.sheetMissing')
  if (input.spell === null) return t('spells.empty')
  if (!input.prepared) {
    return t('spells.notPreparedHint', { name: spellName(input.spell) })
  }

  const combat = input.snapshot.combat
  if (combat === null) return `${t('combat.notStarted')} — ${t('spells.combatOnly')}`
  if (combat.status === 'ended') return t('combat.ended')
  if (combat.status !== 'active') return t('spells.combatPending')

  if (input.actor === null) return t('spells.actorNotInCombat')
  if (input.actor.hp.current <= 0) return t('spells.actorDown')
  if (isIncapacitating(input.actor.conditions)) {
    return t('spells.actorIncapacitated')
  }
  if (input.active === null) return t('spells.activeTurnMissing')
  if (input.active.id !== input.actor.id) {
    return t('spells.notYourTurn', { name: input.active.name })
  }

  if (input.cost === 'other') {
    return t('spells.castTimeUnfit', {
      time: localizeCastingTime(input.spell.castingTime)
    })
  }

  if (input.cost === 'action') {
    if (input.economy.actionUsed) {
      return t('spells.actionUsed')
    }
    if (input.economy.bonusActionSpellCast && input.spell.level > 0) {
      return t('spells.bonusSpellRestriction')
    }
  }
  if (input.cost === 'bonus') {
    if (input.economy.bonusActionUsed) {
      return t('spells.bonusActionUsed')
    }
    if (input.economy.leveledSpellCast) {
      return t('spells.leveledSpellRestriction')
    }
  }
  if (input.cost === 'reaction' && input.economy.reactionUsed) {
    return t('spells.reactionUsed')
  }

  if (input.spell.level > 0 && input.slotOptions.length === 0) {
    return t('spells.noSlots', { level: input.spell.level })
  }
  if (input.spell.level > 0 && input.selectedSlotLevel === undefined) {
    return t('spells.selectSlot')
  }

  if (input.targetMode !== 'none' && input.targetCandidates.length === 0) {
    if (input.targetMode === 'ally') return t('spells.noAllies')
    if (input.targetMode === 'enemy') return t('spells.noLivingEnemies')
    return t('spells.noLivingTargets')
  }
  if (input.targetMode !== 'none' && input.selectedTarget === null) {
    return t('spells.selectTarget')
  }
  if (input.spell.effect?.target === 'all-enemies' && input.enemyCount === 0) {
    return t('spells.noLivingEnemies')
  }

  return null
}

function errorMessage(value: unknown, fallback: string): string {
  if (value instanceof Error && value.message.trim().length > 0) return value.message
  if (typeof value === 'string' && value.trim().length > 0) return value
  return fallback
}

export default function SpellPanel({
  actorId,
  headingLevel = 2,
  className,
  id = 'panel-spells'
}: SpellPanelProps): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  const targetSelectId = useId()
  const slotSelectId = useId()
  const reasonId = useId()
  const concentrationId = useId()

  const { snapshot, loading, error, reload } = useGame()
  const castSpell = useGameStore((state) => state.castSpell)

  const [selectedSpellId, setSelectedSpellId] = useState('')
  const [targetId, setTargetId] = useState('')
  const [slotLevel, setSlotLevel] = useState<number | undefined>(undefined)
  const [levelFilter, setLevelFilter] = useState<string>('all')
  const [isCasting, setIsCasting] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)

  const context = resolveSpellContext(snapshot, actorId)
  const preparedIds = context.sheet?.preparedSpellIds
  const preparedSet = preparedIds === undefined ? null : new Set(preparedIds)
  const isPrepared = (spell: Spell): boolean =>
    preparedSet === null || preparedSet.has(spell.id)
  const preparedSpells =
    preparedSet === null ? context.spells : context.spells.filter(isPrepared)
  const cantrips = context.spells.filter((spell) => spell.level === 0)
  const leveledSpells = context.spells.filter((spell) => spell.level > 0)
  const preparedCantrips = cantrips.filter(isPrepared).length
  const preparedLeveled = leveledSpells.filter(isPrepared).length
  const unpreparedCount = context.spells.length - preparedSpells.length
  const casterClass = context.sheet?.classes.find(
    (entry) => SPELLCASTING_ABILITY[entry.classId] !== undefined
  )
  const casterAbility =
    casterClass === undefined ? undefined : SPELLCASTING_ABILITY[casterClass.classId]
  const spellLimits =
    casterClass !== undefined && casterAbility !== undefined && context.sheet !== null
      ? spellLimitsFor(
          casterClass.classId,
          casterClass.level,
          abilityModifier(context.sheet.abilities[casterAbility])
        )
      : null
  const showLimits = preparedSet !== null && spellLimits !== null
  const cantripCapacity = showLimits ? spellLimits.cantrips : cantrips.length
  const preparedCapacity = showLimits ? spellLimits.prepared : leveledSpells.length
  const visibleSpells =
    levelFilter === 'all'
      ? context.spells
      : context.spells.filter((spell) => String(spell.level) === levelFilter)
  const visiblePreparedCount = visibleSpells.filter(isPrepared).length
  const noPreparedAtLevel =
    levelFilter !== 'all' && visibleSpells.length > 0 && visiblePreparedCount === 0
  const selectedSpell =
    preparedSpells.find((spell) => spell.id === selectedSpellId) ?? preparedSpells[0] ?? null
  const cost = selectedSpell === null ? 'other' : castCost(selectedSpell.castingTime)
  const slots =
    context.sheet !== null && selectedSpell !== null
      ? availableSlots(context.sheet, selectedSpell)
      : []
  const selectedSlotLevel =
    selectedSpell !== null && selectedSpell.level > 0
      ? (slots.find((slot) => slot.level === slotLevel)?.level ?? slots[0]?.level)
      : undefined
  const targetMode = targetModeFor(selectedSpell?.effect)
  const combatants = snapshot?.combat?.combatants ?? []
  const targetCandidates = livingTargets(combatants, targetMode)
  const selectedTarget =
    targetCandidates.find((combatant) => combatant.id === targetId) ?? targetCandidates[0] ?? null
  const enemyCount = combatants.filter(
    (combatant) => combatant.kind === 'enemy' && combatant.hp.current > 0
  ).length
  const economy = context.actor?.economy ?? EMPTY_COMBAT_ECONOMY
  const rawConcentrationSpellId = context.actor?.concentrationSpellId
  const concentrationSpellId =
    rawConcentrationSpellId !== undefined && rawConcentrationSpellId.length > 0
      ? rawConcentrationSpellId
      : null
  const concentrationSpell =
    concentrationSpellId !== null
      ? (context.spells.find((spell) => spell.id === concentrationSpellId) ?? null)
      : null
  const concentration =
    concentrationSpellId !== null
      ? {
          id: concentrationSpellId,
          name:
            concentrationSpell !== null
              ? spellName(concentrationSpell)
              : localizedName('spell', concentrationSpellId, titleCaseId(concentrationSpellId)),
          spell: concentrationSpell
        }
      : null
  const replacesConcentration =
    concentration !== null &&
    selectedSpell !== null &&
    selectedSpell.concentration &&
    selectedSpell.id !== concentration.id
  const concentrationWarning =
    concentration !== null && selectedSpell !== null && selectedSpell.concentration
      ? selectedSpell.id === concentration.id
        ? t('spells.concentrationRefresh', { name: spellName(selectedSpell) })
        : t('spells.concentrationReplace', {
            name: spellName(selectedSpell),
            target: concentration.name
          })
      : null
  const describedByIds = [reasonId, concentration !== null ? concentrationId : null]
    .filter((value): value is string => value !== null)
    .join(' ')

  const blockReason = castBlockReason({
    snapshot,
    loading,
    sheet: context.sheet,
    actor: context.actor,
    active: context.active,
    economy,
    spell: selectedSpell,
    prepared: selectedSpell !== null && isPrepared(selectedSpell),
    cost,
    slotOptions: slots,
    selectedSlotLevel,
    targetMode,
    targetCandidates,
    selectedTarget,
    enemyCount,
    isCasting,
    t
  })
  const canCast = blockReason === null

  const combatStatus = snapshot?.combat?.status ?? null
  const statusLabel =
    snapshot === null
      ? loading
        ? t('common.loading')
        : t('common.noData')
      : combatStatus === 'active'
        ? t('combat.active')
        : combatStatus === 'setup'
          ? t('combat.setup')
          : combatStatus === 'ended'
            ? t('combat.ended')
            : t('combat.outOfCombat')
  const statusBadge =
    snapshot !== null && combatStatus === 'active'
      ? 'badge badge--danger'
      : snapshot !== null && combatStatus === 'setup'
        ? 'badge badge--warning'
        : snapshot !== null && combatStatus === 'ended'
          ? 'badge badge--info'
          : 'badge'

  const turnLabel =
    context.active !== null
      ? context.active.id === context.actor?.id
        ? t('spells.yourTurn')
        : t('spells.turnOf', { name: context.active.name })
      : combatStatus === 'active'
        ? t('spells.turnUnassigned')
        : combatStatus === 'setup'
          ? t('combat.setup').toLowerCase()
          : combatStatus === 'ended'
            ? t('combat.ended').toLowerCase()
            : t('spells.outOfCombat')

  const HeadingTag = headingLevel === 2 ? 'h2' : headingLevel === 3 ? 'h3' : 'h4'

  function selectSpell(spellId: string): void {
    setSelectedSpellId(spellId)
    setFeedback(null)
  }

  async function handleCast(): Promise<void> {
    const actor = context.actor
    const spell = selectedSpell
    const target = selectedTarget
    if (blockReason !== null || actor === null || spell === null) return

    const slot = spell.level === 0 ? undefined : selectedSlotLevel
    if (spell.level > 0 && slot === undefined) return

    const targetIds = targetMode === 'none' ? [] : target !== null ? [target.id] : []
    if (targetMode !== 'none' && targetIds.length === 0) return

    setIsCasting(true)
    setFeedback(null)

    try {
      const succeeded = await castSpell(actor.id, spell.id, targetIds, slot)
      if (succeeded) {
        setFeedback({
          kind: 'success',
          text: t('spells.castSuccess', { name: spellName(spell) })
        })
      } else {
        const latestError = useGameStore.getState().error
        setFeedback({
          kind: 'error',
          text: latestError ?? t('spells.castRejected')
        })
      }
    } catch (caught) {
      setFeedback({
        kind: 'error',
        text: errorMessage(caught, t('spells.castFailed'))
      })
    } finally {
      setIsCasting(false)
    }
  }

  return (
    <section
      id={id}
      className={className !== undefined ? `spell-panel ${className}` : 'spell-panel'}
      aria-labelledby={headingId}
    >
      <header className="spell-panel__header">
        <div className="spell-panel__heading">
          <p className="panel__eyebrow">{t('spells.eyebrow')}</p>
          <HeadingTag className="spell-panel__title" id={headingId}>
            {t('spells.castTitle')}
          </HeadingTag>
          <p className="spell-panel__subtitle">
            {snapshot === null
              ? loading
                ? t('app.loading')
                : t('spells.sessionMissing')
              : t('spells.subtitle', {
                  name: context.sheet?.name ?? t('common.character'),
                  turn: turnLabel
                })}
          </p>
        </div>
        <span className={statusBadge}>{statusLabel}</span>
      </header>

      <div className="spell-panel__body">
        {snapshot === null ? (
          <div className="spell-panel__empty">
            <p>{loading ? t('spells.loading') : t('spells.notLoaded')}</p>
            {error !== null ? (
              <p className="spell-panel__store-error" role="alert">
                {error}
              </p>
            ) : null}
            {!loading ? (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => {
                  void reload()
                }}
              >
                {t('spells.reload')}
              </button>
            ) : null}
          </div>
        ) : context.sheet === null ? (
          <p className="spell-panel__empty">{t('spells.sheetMissing')}</p>
        ) : context.spells.length === 0 ? (
          <p className="spell-panel__empty">{t('spells.empty')}</p>
        ) : (
          <>
            <div className="spell-panel__filter">
              <label className="field__label" htmlFor={`${reasonId}-level-filter`}>
                {t('spells.levelFilter')}
              </label>
              <select
                id={`${reasonId}-level-filter`}
                className="select"
                value={levelFilter}
                onChange={(event) => setLevelFilter(event.target.value)}
              >
                <option value="all">
                  {t('spells.allLevels', { count: context.spells.length })}
                </option>
                {Array.from({ length: 10 }, (_, level) => {
                  const count = context.spells.filter((spell) => spell.level === level).length
                  return count > 0 ? (
                    <option key={level} value={String(level)}>
                      {level === 0
                        ? t('spells.cantripsFilter', { count })
                        : `${t('spells.level', { level })} (${count})`}
                    </option>
                  ) : null
                })}
              </select>
            </div>
            <div className="spell-panel__summary" aria-label={t('spells.preparation')}>
              {cantrips.length > 0 ? (
                <span
                  className={preparedCantrips > cantripCapacity ? 'chip chip--warning' : 'chip'}
                  title={
                    showLimits
                      ? t('spells.cantripsInSheetLimit', {
                          count: cantrips.length,
                          limit: cantripCapacity
                        })
                      : t('spells.cantripsInSheet', { count: cantrips.length })
                  }
                >
                  {t('spells.cantripsPrepared', {
                    prepared: preparedCantrips,
                    total: cantripCapacity
                  })}
                </span>
              ) : null}
              {leveledSpells.length > 0 ? (
                <span
                  className={preparedLeveled > preparedCapacity ? 'chip chip--warning' : 'chip'}
                  title={
                    showLimits
                      ? t('spells.spellsInSheetLimit', {
                          count: leveledSpells.length,
                          limit: preparedCapacity
                        })
                      : t('spells.spellsInSheet', { count: leveledSpells.length })
                  }
                >
                  {t('spells.preparedCount', {
                    prepared: preparedLeveled,
                    total: preparedCapacity
                  })}
                </span>
              ) : null}
              {preparedSet !== null && unpreparedCount > 0 ? (
                <span className="chip chip--warning">
                  {t('spells.unpreparedCount', { count: unpreparedCount })}
                </span>
              ) : null}
              {preparedSet === null ? (
                <span className="chip chip--success">{t('spells.allAvailable')}</span>
              ) : null}
            </div>
            <p className="spell-panel__hint">
              {preparedSet === null
                ? t('spells.hintNoPreparedList')
                : unpreparedCount > 0
                  ? t('spells.hintUnprepared', {
                      cantrips: cantripCapacity,
                      prepared: preparedCapacity
                    })
                  : t('spells.hintAllPrepared')}
            </p>
            {visibleSpells.length === 0 ? (
              <p className="spell-panel__empty">{t('spells.emptyLevel')}</p>
            ) : (
            <ul className="spell-panel__spell-list" aria-label={t('spells.listLabel')}>
              {visibleSpells.map((spell) => {
                const automation = automationOf(spell)
                const prepared = isPrepared(spell)
                const isSelected = spell.id === selectedSpell?.id
                return (
                  <li key={spell.id}>
                    <button
                      type="button"
                      className={
                        prepared
                          ? 'spell-panel__option'
                          : 'spell-panel__option spell-panel__option--unprepared'
                      }
                      aria-pressed={isSelected}
                      disabled={isCasting || !prepared}
                      title={
                        prepared
                          ? undefined
                          : t('spells.unpreparedTitle')
                      }
                      onClick={() => selectSpell(spell.id)}
                    >
                      <span className="spell-panel__option-head">
                        <span className="spell-panel__option-name">{spellName(spell)}</span>
                        <span className="spell-panel__option-level">
                          {levelLabel(spell.level, t)}
                        </span>
                      </span>
                      <span className="spell-panel__badges">
                        <span className="badge">{localizeSpellSchool(spell.school)}</span>
                        <span className="badge">{localizeCastingTime(spell.castingTime)}</span>
                        {spell.concentration ? (
                          <span className="badge badge--warning">
                            {t('spells.concentration')}
                          </span>
                        ) : null}
                        {!prepared ? (
                          <span className="badge badge--warning">
                            {t('spells.notPrepared')}
                          </span>
                        ) : null}
                        <span className={AUTOMATION_BADGES[automation]}>
                          {t(AUTOMATION_KEYS[automation])}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            )}

            {selectedSpell === null ? (
              <p className="spell-panel__empty">{t('spells.nonePrepared')}</p>
            ) : noPreparedAtLevel ? (
              <p className="spell-panel__empty">{t('spells.noPreparedAtLevel')}</p>
            ) : (
              <>
                <div className="spell-panel__detail">
                  <div className="spell-panel__detail-head">
                    <p className="spell-panel__detail-name">{spellName(selectedSpell)}</p>
                    <span className="badge">{levelLabel(selectedSpell.level, t)}</span>
                  </div>
                  <p className="spell-panel__description">
                    {isEnglishText(spellDescription(selectedSpell)) ? <EnBadge /> : null}
                    {spellDescription(selectedSpell)}
                  </p>
                  <dl className="spell-panel__facts">
                    <div className="spell-panel__fact">
                      <dt>{t('spells.castingTime')}</dt>
                      <dd>
                        {localizeCastingTime(selectedSpell.castingTime)} · {t(COST_KEYS[cost])}
                      </dd>
                    </div>
                    <div className="spell-panel__fact">
                      <dt>{t('spells.range')}</dt>
                      <dd>{localizeRange(selectedSpell.range)}</dd>
                    </div>
                    <div className="spell-panel__fact">
                      <dt>{t('spells.duration')}</dt>
                      <dd>{localizeDuration(selectedSpell.duration)}</dd>
                    </div>
                    <div className="spell-panel__fact">
                      <dt>{t('spells.components')}</dt>
                      <dd>
                        {selectedSpell.components.length > 0
                          ? localizeComponents(selectedSpell.components)
                          : '—'}
                      </dd>
                    </div>
                    <div className="spell-panel__fact spell-panel__fact--wide">
                      <dt>{t('spells.effect')}</dt>
                      <dd>
                        {selectedSpell.effect !== undefined
                          ? describeEffect(selectedSpell.effect, t)
                          : t('spells.effectManual', {
                              mode: t(AUTOMATION_KEYS[automationOf(selectedSpell)])
                            })}
                      </dd>
                    </div>
                  </dl>
                </div>

                {context.actor !== null ? (
                  <div className="spell-panel__economy" aria-label={t('spells.economy')}>
                    <span className={economy.actionUsed ? 'chip' : 'chip chip--success'}>
                      {t('spells.economyAction', {
                        state: economy.actionUsed ? t('common.used') : t('common.available')
                      })}
                    </span>
                    <span className={economy.bonusActionUsed ? 'chip' : 'chip chip--success'}>
                      {t('spells.economyBonus', {
                        state: economy.bonusActionUsed ? t('common.used') : t('common.available')
                      })}
                    </span>
                    <span className={economy.reactionUsed ? 'chip' : 'chip chip--success'}>
                      {t('spells.economyReaction', {
                        state: economy.reactionUsed ? t('common.used') : t('common.available')
                      })}
                    </span>
                    {economy.bonusActionSpellCast ? (
                      <span
                        className="chip chip--warning"
                        title={t('spells.bonusCastTitle')}
                      >
                        {t('spells.bonusCastDone')}
                      </span>
                    ) : null}
                    {economy.leveledSpellCast ? (
                      <span
                        className="chip chip--warning"
                        title={t('spells.leveledCastTitle')}
                      >
                        {t('spells.leveledCastDone')}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {concentration !== null ? (
                  <div className="spell-panel__concentration" id={concentrationId}>
                    <p className="spell-panel__concentration-head">
                      <span className="badge badge--warning">{t('spells.concentration')}</span>
                      <span className="spell-panel__concentration-name">{concentration.name}</span>
                    </p>
                    {concentration.spell !== null ? (
                      <p className="spell-panel__concentration-meta">
                        {levelLabel(concentration.spell.level, t)} ·{' '}
                        {localizeSpellSchool(concentration.spell.school)}
                      </p>
                    ) : null}
                    {concentrationWarning !== null ? (
                      <p
                        className={
                          replacesConcentration
                            ? 'spell-panel__notice spell-panel__notice--warning'
                            : 'spell-panel__notice'
                        }
                      >
                        {concentrationWarning}
                      </p>
                    ) : null}
                  </div>
                ) : selectedSpell.concentration ? (
                  <p className="spell-panel__notice">{t('spells.concentrationRequired')}</p>
                ) : null}

                <div className="spell-panel__form">
                  <div className="spell-panel__fields">
                    {targetMode !== 'none' ? (
                      <div className="spell-panel__field">
                        <label htmlFor={targetSelectId}>
                          {targetMode === 'ally'
                            ? t('spells.targetHeal')
                            : targetMode === 'enemy'
                              ? t('spells.targetEnemy')
                              : t('spells.target')}
                        </label>
                        <select
                          id={targetSelectId}
                          className="select"
                          value={selectedTarget?.id ?? ''}
                          disabled={targetCandidates.length === 0 || isCasting}
                          onChange={(event) => setTargetId(event.target.value)}
                        >
                          {targetCandidates.length === 0 ? (
                            <option value="">{t('spells.noTargets')}</option>
                          ) : (
                            targetCandidates.map((combatant) => (
                              <option key={combatant.id} value={combatant.id}>
                                {combatant.name} · {combatant.hp.current}/{combatant.hp.max}{' '}
                                {t('common.hpShort')}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    ) : selectedSpell.effect?.target === 'all-enemies' ? (
                      <p className="spell-panel__notice">
                        {t('spells.targetAllEnemies', { count: enemyCount })}
                      </p>
                    ) : selectedSpell.effect?.target === 'self' ? (
                      <p className="spell-panel__notice">{t('spells.targetSelf')}</p>
                    ) : selectedSpell.effect === undefined ? (
                      <p className="spell-panel__notice">{t('spells.targetManual')}</p>
                    ) : null}

                    {selectedSpell.level > 0 ? (
                      slots.length > 0 ? (
                        <div className="spell-panel__field">
                          <label htmlFor={slotSelectId}>{t('spells.slotLevel')}</label>
                          <select
                            id={slotSelectId}
                            className="select"
                            value={selectedSlotLevel ?? ''}
                            disabled={isCasting}
                            onChange={(event) => setSlotLevel(Number(event.target.value))}
                          >
                            {slots.map((slot) => (
                              <option key={slot.level} value={slot.level}>
                                {t('spells.slotOption', {
                                  level: slot.level,
                                  remaining: slot.remaining,
                                  max: slot.max
                                })}
                              </option>
                            ))}
                          </select>
                          {selectedSlotLevel !== undefined &&
                          selectedSlotLevel > selectedSpell.level ? (
                            <p className="field__hint">
                              {t('spells.slotOverLevel', { level: selectedSlotLevel })}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="spell-panel__notice spell-panel__notice--warning">
                          {t('spells.noSlots', { level: selectedSpell.level })}
                        </p>
                      )
                    ) : (
                      <p className="spell-panel__notice">{t('spells.cantripNoSlot')}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn btn--primary spell-panel__cast"
                    disabled={!canCast}
                    aria-disabled={!canCast}
                    aria-busy={isCasting}
                    aria-describedby={describedByIds}
                    onClick={() => {
                      void handleCast()
                    }}
                  >
                    {isCasting ? t('spells.casting') : t('spells.cast')}
                  </button>

                  <p
                    id={reasonId}
                    className={`spell-panel__reason${
                      blockReason !== null
                        ? ' spell-panel__reason--blocked'
                        : ' spell-panel__reason--ready'
                    }`}
                    aria-live="polite"
                  >
                    {blockReason ?? t('spells.ready', { name: spellName(selectedSpell) })}
                  </p>

                  {feedback !== null ? (
                    <p
                      className={`spell-panel__feedback spell-panel__feedback--${feedback.kind}`}
                      role={feedback.kind === 'error' ? 'alert' : 'status'}
                    >
                      {feedback.kind === 'success'
                        ? `${t('common.success')}: `
                        : `${t('common.error')}: `}
                      {feedback.text}
                    </p>
                  ) : null}

                  {error !== null && feedback === null ? (
                    <p className="spell-panel__store-error" role="alert">
                      {t('errors.host', { message: error })}
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}
