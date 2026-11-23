import { useState } from 'react'
import type { ReactElement } from 'react'
import type {
  Ability,
  CharacterSheet as CharacterSheetData,
  ClassLevel,
  Combatant,
  Feature,
  Item,
  ProficiencyLevel,
  Resource,
  Skill,
  Spell
} from '@shared/contracts'
import { computeArmorClass } from '@core/equipment'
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
import { Portrait } from './Portrait'
import './CharacterSheet.css'

type SheetMode = 'compact' | 'full'

type Translate = (key: string, params?: TranslationParams) => string

interface CharacterSheetProps {
  sheet: CharacterSheetData
  /** Live combatant state for this sheet, when combat is running. */
  combatant?: Combatant | null
}

const ABILITY_ORDER: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']

const ABILITY_NAME_KEYS: Record<Ability, string> = {
  str: 'stats.strength',
  dex: 'stats.dexterity',
  con: 'stats.constitution',
  int: 'stats.intelligence',
  wis: 'stats.wisdom',
  cha: 'stats.charisma'
}

const SKILL_LABEL_KEYS: Record<Skill, string> = {
  acrobatics: 'builder.skill.acrobatics',
  'animal-handling': 'builder.skill.animalHandling',
  arcana: 'builder.skill.arcana',
  athletics: 'builder.skill.athletics',
  deception: 'builder.skill.deception',
  history: 'builder.skill.history',
  insight: 'builder.skill.insight',
  intimidation: 'builder.skill.intimidation',
  investigation: 'builder.skill.investigation',
  medicine: 'builder.skill.medicine',
  nature: 'builder.skill.nature',
  perception: 'builder.skill.perception',
  performance: 'builder.skill.performance',
  persuasion: 'builder.skill.persuasion',
  religion: 'builder.skill.religion',
  'sleight-of-hand': 'builder.skill.sleightOfHand',
  stealth: 'builder.skill.stealth',
  survival: 'builder.skill.survival'
}

const SKILL_ABILITY: Record<Skill, Ability> = {
  acrobatics: 'dex',
  'animal-handling': 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  'sleight-of-hand': 'dex',
  stealth: 'dex',
  survival: 'wis'
}

const SPECIES_LABEL_KEYS: Record<string, string> = {
  'Wood Elf': 'builder.species.woodElf',
  'Hill Dwarf': 'builder.species.hillDwarf',
  Human: 'builder.species.human',
  Elf: 'builder.species.elf',
  Dwarf: 'builder.species.dwarf',
  Halfling: 'builder.species.halfling',
  'Half-Elf': 'builder.species.halfElf',
  'Half-Orc': 'builder.species.halfOrc',
  Tiefling: 'builder.species.tiefling',
  Dragonborn: 'builder.species.dragonborn',
  Gnome: 'builder.species.gnome'
}

const BACKGROUND_LABEL_KEYS: Record<string, string> = {
  Entertainer: 'builder.background.entertainer',
  Acolyte: 'builder.background.acolyte',
  Urchin: 'builder.background.urchin',
  'Folk Hero': 'builder.background.folkHero',
  Charlatan: 'builder.background.charlatan',
  Wanderer: 'builder.background.wanderer',
  Soldier: 'builder.background.soldier',
  Sage: 'builder.background.sage',
  Noble: 'builder.background.noble',
  Outlander: 'builder.background.outlander'
}

const ACTION_LABEL_KEYS: Record<Feature['action'], string> = {
  action: 'builder.action.action',
  bonus: 'builder.action.bonus',
  reaction: 'builder.action.reaction',
  passive: 'builder.action.passive',
  free: 'builder.action.free'
}

const ACTION_GLYPHS: Record<Feature['action'], string> = {
  action: '⚔',
  bonus: '✦',
  reaction: '↺',
  passive: '◆',
  free: '◇'
}

const AUTOMATION_LABEL_KEYS: Record<Feature['automation'], string> = {
  full: 'builder.automation.full',
  guided: 'builder.automation.guided',
  reference: 'builder.automation.reference'
}

const AUTOMATION_BADGES: Record<Feature['automation'], string> = {
  full: 'badge badge--success',
  guided: 'badge badge--warning',
  reference: 'badge'
}

const RECHARGE_KEYS: Record<Resource['recharge'], string> = {
  short: 'sheet.recharge.short',
  long: 'sheet.recharge.long',
  turn: 'sheet.recharge.turn',
  none: 'sheet.recharge.none'
}

const SKILL_MULTIPLIER: Record<ProficiencyLevel, number> = {
  none: 0,
  proficient: 1,
  expertise: 2
}

const RESOURCE_KEYS: Record<string, string> = {
  'bardic-inspiration': 'sheet.resource.bardicInspiration',
  'superiority-dice': 'sheet.resource.superiorityDice',
  'action-surge': 'sheet.resource.actionSurge',
  'second-wind': 'sheet.resource.secondWind',
  'channel-divinity': 'sheet.resource.channelDivinity',
  'hit-dice': 'sheet.resource.hitDice'
}

const CONDITION_KIND = 'condition' as const

function conditionLabel(condition: string): string {
  return localizedName(CONDITION_KIND, condition, titleCaseId(condition))
}

function spellName(spell: Spell): string {
  return localizedName('spell', spell.id, spell.name)
}

function spellDescription(spell: Spell): string {
  return localizedDescription('spell', spell.id, spell.description)
}

function itemLabel(item: Item): string {
  return localizedName('item', item.id, item.name)
}

function featureName(feature: Feature, sheet: CharacterSheetData): string {
  const direct = localizedName('feature', feature.id, '')
  if (direct !== feature.id) return direct
  if (feature.classId !== undefined) {
    const candidate = `${feature.classId}-${feature.id}`
    const translated = localizedName('feature', candidate, '')
    if (translated !== candidate) return translated
  }
  for (const entry of sheet.classes) {
    const candidate = `${entry.classId}-${feature.id}`
    const translated = localizedName('feature', candidate, '')
    if (translated !== candidate) return translated
    if (entry.subclassId !== undefined) {
      const subclassCandidate = `${entry.classId}-${entry.subclassId}-${feature.id}`
      const subclassTranslated = localizedName('feature', subclassCandidate, '')
      if (subclassTranslated !== subclassCandidate) return subclassTranslated
    }
  }
  return feature.name
}

/** Mirrors `featureName`: unqualified ids on old saves keep a class prefix. */
function featureDescription(feature: Feature, sheet: CharacterSheetData): string {
  const direct = localizedDescription('feature', feature.id, '')
  if (direct !== feature.id) return direct
  if (feature.classId !== undefined) {
    const candidate = `${feature.classId}-${feature.id}`
    const translated = localizedDescription('feature', candidate, '')
    if (translated !== candidate) return translated
  }
  for (const entry of sheet.classes) {
    const candidate = `${entry.classId}-${feature.id}`
    const translated = localizedDescription('feature', candidate, '')
    if (translated !== candidate) return translated
    if (entry.subclassId !== undefined) {
      const subclassCandidate = `${entry.classId}-${entry.subclassId}-${feature.id}`
      const subclassTranslated = localizedDescription('feature', subclassCandidate, '')
      if (subclassTranslated !== subclassCandidate) return subclassTranslated
    }
  }
  return feature.description
}

/** Latin-only SRD text is untranslated; show the original with an EN marker. */
function isEnglishText(text: string): boolean {
  return /[A-Za-z]/.test(text) && !/[\u0400-\u04FF]/.test(text)
}

function EnBadge({ title }: { title: string }): ReactElement {
  return (
    <span className="badge badge--info sheet__en-badge" lang="en" title={title}>
      EN
    </span>
  )
}

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function formatClass(entry: ClassLevel): string {
  const base = localizedName('class', entry.classId, titleCaseId(entry.classId))
  const subclass = entry.subclassId
    ? localizedName('subclass', entry.subclassId, titleCaseId(entry.subclassId))
    : null
  return subclass === null ? `${base} ${entry.level}` : `${base} ${entry.level} · ${subclass}`
}

function resourceLabel(resourceId: string, t: Translate): string {
  const key = RESOURCE_KEYS[resourceId]
  return key === undefined ? titleCaseId(resourceId) : t(key)
}

function rechargeLabel(recharge: Resource['recharge'], t: Translate): string {
  return t(RECHARGE_KEYS[recharge])
}

function hpFillClass(percent: number): string {
  if (percent <= 25) return 'meter__fill meter__fill--danger'
  if (percent <= 50) return 'meter__fill meter__fill--warning'
  return 'meter__fill'
}

/* Equipment -------------------------------------------------------------- */

type ArmorType = 'light' | 'medium' | 'heavy' | 'shield'

const ARMOR_TYPE_KEYS: Record<ArmorType, string> = {
  light: 'sheet.armorType.light',
  medium: 'sheet.armorType.medium',
  heavy: 'sheet.armorType.heavy',
  shield: 'sheet.armorType.shield'
}

const ITEM_TYPE_KEYS: Record<string, string> = {
  armor: 'sheet.itemType.armor',
  shield: 'sheet.armorType.shield',
  weapon: 'sheet.itemType.weapon',
  gear: 'sheet.itemType.gear',
  tool: 'sheet.itemType.tool',
  focus: 'sheet.itemType.focus'
}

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

interface ArmorClassPart {
  label: string
  value: string
}

interface ArmorClassBreakdown {
  total: number
  parts: ArmorClassPart[]
  armor: Item | null
  hasEquipment: boolean
  strengthWarning: string | null
}

function itemNumber(item: Item, key: string): number | null {
  const value = item.properties[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function itemString(item: Item, key: string): string | null {
  const value = item.properties[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function itemFlag(item: Item, key: string): boolean {
  return item.properties[key] === true
}

function itemArmorType(item: Item): ArmorType | null {
  const value = itemString(item, 'armorType')
  if (value === 'light' || value === 'medium' || value === 'heavy' || value === 'shield') {
    return value
  }
  return item.type === 'shield' ? 'shield' : null
}

function damageTypeLabel(value: string, t: Translate): string {
  const key = DAMAGE_TYPE_KEYS[value.toLowerCase()]
  return key === undefined ? value : t(key)
}

function itemKindLabel(item: Item, t: Translate): string {
  const armorType = itemArmorType(item)
  if (armorType !== null) return t(ARMOR_TYPE_KEYS[armorType])
  const key = ITEM_TYPE_KEYS[item.type]
  return key === undefined ? titleCaseId(item.type) : t(key)
}

/** Short stat line for an inventory row; details also live in the row title. */
function itemDetail(item: Item, t: Translate): string[] {
  const details: string[] = []
  const armorType = itemArmorType(item)

  if (armorType === 'shield') {
    details.push(t('sheet.itemShieldAc', { bonus: itemNumber(item, 'acBonus') ?? 2 }))
  } else if (armorType !== null) {
    const baseAc = itemNumber(item, 'baseAc')
    if (baseAc !== null) details.push(t('sheet.itemArmorAc', { ac: baseAc }))
    if (armorType === 'medium') {
      details.push(t('sheet.itemDexCap', { max: itemNumber(item, 'maxDex') ?? 2 }))
    }
  }

  const damage = itemString(item, 'damage')
  if (damage !== null) {
    const damageType = itemString(item, 'damageType')
    details.push(
      damageType !== null ? `${damage} ${damageTypeLabel(damageType, t)}` : damage
    )
  }

  const weaponTags: string[] = []
  if (itemFlag(item, 'finesse')) weaponTags.push(t('sheet.weaponFinesse'))
  if (itemFlag(item, 'twoHanded')) weaponTags.push(t('sheet.weaponTwoHanded'))
  if (itemFlag(item, 'ranged')) weaponTags.push(t('sheet.weaponRanged'))
  if (weaponTags.length > 0) details.push(weaponTags.join(', '))

  const strength = itemNumber(item, 'strengthRequirement') ?? itemNumber(item, 'strength')
  if (strength !== null) details.push(t('sheet.itemStrength', { strength }))
  if (itemFlag(item, 'stealthDisadvantage')) details.push(t('sheet.itemStealthDisadvantage'))

  return details
}

function hasFeatureId(sheet: CharacterSheetData, featureId: string): boolean {
  return sheet.features.some(
    (feature) => feature.id === featureId || feature.id.endsWith(`-${featureId}`)
  )
}

/** Mirrors `core/equipment.ts` legacy handling so the recap agrees with the total. */
function hasUnarmoredDefense(
  sheet: CharacterSheetData,
  classId: 'barbarian' | 'monk'
): boolean {
  if (hasFeatureId(sheet, `${classId}-unarmored-defense`)) return true
  const legacy = sheet.features.find((feature) => feature.id === 'unarmored-defense')
  if (legacy === undefined) return false
  if (legacy.classId !== undefined) return legacy.classId === classId
  return sheet.classes.some((entry) => entry.classId === classId)
}

interface BodyArmorCandidate {
  item: Item
  kind: Exclude<ArmorType, 'shield'>
  baseAc: number
  maxDex: number | null
  ac: number
}

interface ArmorFormula {
  label: string
  base: number
  bonuses: ArmorClassPart[]
  total: number
}

function bodyArmorDexBonus(
  kind: Exclude<ArmorType, 'shield'>,
  maxDex: number | null,
  dexModifier: number
): number {
  if (kind === 'heavy') return 0
  if (kind === 'medium') return Math.min(dexModifier, Math.min(maxDex ?? 2, 2))
  return maxDex === null ? dexModifier : Math.min(dexModifier, maxDex)
}

function bestBodyArmor(
  equipped: readonly Item[],
  dexModifier: number
): BodyArmorCandidate | null {
  let best: BodyArmorCandidate | null = null

  for (const item of equipped) {
    const kind = itemArmorType(item)
    if (kind === null || kind === 'shield') continue
    const rawBaseAc = itemNumber(item, 'baseAc')
    if (rawBaseAc === null || rawBaseAc <= 0) continue

    const baseAc = Math.floor(rawBaseAc)
    const rawMaxDex = itemNumber(item, 'maxDex')
    const maxDex = rawMaxDex === null ? null : Math.max(0, Math.floor(rawMaxDex))
    const ac = baseAc + bodyArmorDexBonus(kind, maxDex, dexModifier)
    if (best === null || ac > best.ac) {
      best = { item, kind, baseAc, maxDex, ac }
    }
  }

  return best
}

function bestShield(equipped: readonly Item[]): { item: Item; bonus: number } | null {
  let best: { item: Item; bonus: number } | null = null

  for (const item of equipped) {
    if (itemArmorType(item) !== 'shield') continue
    const bonus = Math.max(0, Math.floor(itemNumber(item, 'acBonus') ?? 2))
    if (best === null || bonus > best.bonus) {
      best = { item, bonus }
    }
  }

  return best
}

/**
 * Display-only AC recap. The total comes from the canonical
 * `computeArmorClass`; the parts explain the same light/medium/heavy/shield,
 * Unarmored Defense and Draconic Resilience rules.
 */
function armorClassBreakdown(sheet: CharacterSheetData, t: Translate): ArmorClassBreakdown {
  const equipped = sheet.inventory.filter((item) => item.equipped)
  const dexModifier = abilityModifier(sheet.abilities.dex)
  const armor = bestBodyArmor(equipped, dexModifier)
  const shield = bestShield(equipped)
  const parts: ArmorClassPart[] = []

  if (armor !== null) {
    parts.push({ label: itemLabel(armor.item), value: String(armor.baseAc) })
    const dexBonus = bodyArmorDexBonus(armor.kind, armor.maxDex, dexModifier)
    if (dexBonus !== 0) {
      parts.push({ label: t('stats.dex'), value: formatSigned(dexBonus) })
    }
  } else {
    const baseBonuses: ArmorClassPart[] = [
      { label: t('stats.dex'), value: formatSigned(dexModifier) }
    ]
    const formulas: ArmorFormula[] = [
      {
        label: t('sheet.acNoArmor'),
        base: 10,
        bonuses: baseBonuses,
        total: 10 + dexModifier
      }
    ]

    if (shield === null) {
      if (hasUnarmoredDefense(sheet, 'barbarian')) {
        const conModifier = abilityModifier(sheet.abilities.con)
        formulas.push({
          label: t('sheet.acUnarmoredBarbarian'),
          base: 10,
          bonuses: [...baseBonuses, { label: t('stats.con'), value: formatSigned(conModifier) }],
          total: 10 + dexModifier + conModifier
        })
      }
      if (hasUnarmoredDefense(sheet, 'monk')) {
        const wisModifier = abilityModifier(sheet.abilities.wis)
        formulas.push({
          label: t('sheet.acUnarmoredMonk'),
          base: 10,
          bonuses: [...baseBonuses, { label: t('stats.wis'), value: formatSigned(wisModifier) }],
          total: 10 + dexModifier + wisModifier
        })
      }
    }

    if (hasFeatureId(sheet, 'draconic-resilience')) {
      formulas.push({
        label: t('sheet.acDraconicResilience'),
        base: 13,
        bonuses: baseBonuses,
        total: 13 + dexModifier
      })
    }

    const best = formulas.reduce((left, right) => (right.total > left.total ? right : left))
    parts.push({ label: best.label, value: String(best.base) })
    parts.push(...best.bonuses)
  }

  if (shield !== null) {
    parts.push({ label: itemLabel(shield.item), value: formatSigned(shield.bonus) })
  }

  const total = computeArmorClass(sheet)
  const partsTotal = parts.reduce((sum, part) => sum + Number(part.value), 0)
  if (partsTotal !== total) {
    // Defensive fallback for content that uses rules outside this recap.
    parts.push({ label: t('sheet.acOther'), value: formatSigned(total - partsTotal) })
  }

  const armorStrength =
    armor === null
      ? null
      : (itemNumber(armor.item, 'strengthRequirement') ?? itemNumber(armor.item, 'strength'))
  const strengthWarning =
    armorStrength !== null && sheet.abilities.str < armorStrength
      ? t('sheet.acStrengthWarning', { str: sheet.abilities.str, required: armorStrength })
      : null

  return {
    total,
    parts,
    armor: armor?.item ?? null,
    hasEquipment: armor !== null || shield !== null,
    strengthWarning
  }
}

function armorClassTitle(
  sheet: CharacterSheetData,
  breakdown: ArmorClassBreakdown,
  t: Translate
): string {
  const formula = breakdown.parts.map((part) => `${part.label} ${part.value}`).join(' + ')
  const suffix =
    breakdown.total === sheet.ac ? '' : t('sheet.acSavedSuffix', { ac: sheet.ac })
  const label = breakdown.hasEquipment
    ? t('sheet.acWithEquipment')
    : t('sheet.acWithoutEquipment')
  return t('sheet.acTooltip', {
    ac: sheet.ac,
    equipment: label,
    formula,
    total: breakdown.total,
    saved: suffix
  })
}

function isSpellPrepared(spell: Spell, prepared: ReadonlySet<string> | null): boolean {
  return prepared === null || prepared.has(spell.id)
}

export default function CharacterSheet({
  sheet,
  combatant
}: CharacterSheetProps): ReactElement {
  const { t } = useI18n()
  const [mode, setMode] = useState<SheetMode>('compact')

  const level = sheet.classes.reduce((sum, entry) => sum + entry.level, 0)
  const classLine = sheet.classes.map(formatClass).join(' / ')
  const speciesKey = SPECIES_LABEL_KEYS[sheet.species]
  const species = speciesKey === undefined ? sheet.species : t(speciesKey)
  const backgroundKey = BACKGROUND_LABEL_KEYS[sheet.background]
  const background = backgroundKey === undefined ? sheet.background : t(backgroundKey)
  const genderText =
    sheet.gender === undefined
      ? t('gender.unspecified')
      : sheet.gender === 'male'
        ? t('gender.male')
        : t('gender.female')

  const liveConditions = combatant != null ? combatant.conditions : sheet.conditions
  const conditionTimers = combatant?.conditionTimers ?? {}
  const conditionSources = combatant?.conditionSources ?? {}
  const rawConcentrationSpellId = combatant?.concentrationSpellId
  const concentrationSpellId =
    rawConcentrationSpellId !== undefined && rawConcentrationSpellId.length > 0
      ? rawConcentrationSpellId
      : null
  const concentrationSpell =
    concentrationSpellId !== null
      ? (sheet.spells.find((spell) => spell.id === concentrationSpellId) ?? null)
      : null
  const concentrationName =
    concentrationSpell !== null
      ? spellName(concentrationSpell)
      : concentrationSpellId !== null
        ? localizedName('spell', concentrationSpellId, titleCaseId(concentrationSpellId))
        : null

  const hpMax = Math.max(1, sheet.hp.max)
  const hpPercent = Math.max(0, Math.min(100, Math.round((sheet.hp.current / hpMax) * 100)))

  const saves = ABILITY_ORDER.map((ability) => {
    const proficient = sheet.savingThrowProficiencies.includes(ability)
    const bonus =
      abilityModifier(sheet.abilities[ability]) + (proficient ? sheet.proficiencyBonus : 0)
    return { ability, proficient, bonus }
  })

  const compactFeatures = sheet.features.slice(0, 4)
  const hiddenFeatureCount = Math.max(0, sheet.features.length - compactFeatures.length)

  const spells = [...sheet.spells].sort((left, right) => {
    if (left.level !== right.level) return left.level - right.level
    return spellName(left).localeCompare(spellName(right), 'ru')
  })
  const preparedSet =
    sheet.preparedSpellIds === undefined ? null : new Set(sheet.preparedSpellIds)
  const cantripCount = spells.filter((spell) => spell.level === 0).length
  const leveledSpellCount = spells.length - cantripCount
  const preparedCantrips = spells.filter(
    (spell) => spell.level === 0 && isSpellPrepared(spell, preparedSet)
  ).length
  const preparedLeveled = spells.filter(
    (spell) => spell.level > 0 && isSpellPrepared(spell, preparedSet)
  ).length
  const unpreparedSpellCount =
    preparedSet === null ? 0 : spells.filter((spell) => !preparedSet.has(spell.id)).length

  const equippedItems = sheet.inventory.filter((item) => item.equipped)
  const armorClass = armorClassBreakdown(sheet, t)
  const armorClassHint = armorClassTitle(sheet, armorClass, t)

  const slotEntries = Object.entries(sheet.spellSlots).sort(
    ([left], [right]) => Number(left) - Number(right)
  )
  const resourceEntries = Object.entries(sheet.resources)

  const trainedSkills = (Object.keys(SKILL_LABEL_KEYS) as Skill[])
    .map((skill) => {
      const proficiency = sheet.skillProficiencies[skill] ?? 'none'
      const bonus =
        abilityModifier(sheet.abilities[SKILL_ABILITY[skill]]) +
        sheet.proficiencyBonus * SKILL_MULTIPLIER[proficiency]
      return { skill, proficiency, bonus }
    })
    .filter((entry) => entry.proficiency !== 'none')
    .sort((left, right) =>
      SKILL_LABEL_KEYS[left.skill].localeCompare(SKILL_LABEL_KEYS[right.skill], 'ru')
    )

  return (
    <section className="panel sheet" id="panel-character" aria-labelledby="sheet-name">
      <header className="sheet__header">
        <div className="sheet__top">
          <div className="sheet__identity">
            <Portrait
              characterId={sheet.id}
              name={sheet.name}
              size={mode === 'full' ? 'lg' : 'md'}
              decorative
            />
            <div className="sheet__identity-text">
              <p className="panel__eyebrow">{t('sheet.title')}</p>
              <h2 className="sheet__name" id="sheet-name">
                {sheet.name}
              </h2>
              <p className="sheet__meta">
                <strong>{species}</strong> · {background}
              </p>
              <p className="sheet__meta">
                {t('gender.label')}: {genderText}
              </p>
              <p className="sheet__meta">
                {classLine || t('sheet.noClass')} · {t('common.proficiency').toLowerCase()}{' '}
                {formatSigned(sheet.proficiencyBonus)}
              </p>
            </div>
          </div>
          <span className="sheet__level" title={t('sheet.totalLevels', { level })}>
            {level > 0 ? level : '—'}
            <small>{t('sheet.levelShort')}</small>
          </span>
        </div>

        <div className="sheet__toolbar">
          <span className="eyebrow">{t('sheet.mode')}</span>
          <div className="segmented" role="group" aria-label={t('sheet.mode')}>
            <button
              type="button"
              className="segmented__btn"
              aria-pressed={mode === 'compact'}
              onClick={() => setMode('compact')}
            >
              {t('sheet.compact')}
            </button>
            <button
              type="button"
              className="segmented__btn"
              aria-pressed={mode === 'full'}
              onClick={() => setMode('full')}
            >
              {t('sheet.full')}
            </button>
          </div>
        </div>
      </header>

      <div className="sheet__body">
        <div className="vitals">
          <div className="vital vital--hp">
            <div className="vital__line">
              <span className="vital__label">{t('sheet.hp')}</span>
              <span className="vital__sub">
                {sheet.hp.current} / {sheet.hp.max}
                {sheet.hp.temp > 0 ? ` (+${sheet.hp.temp} ${t('common.tempHp')})` : ''}
              </span>
            </div>
            <div
              className="meter vital__meter"
              role="progressbar"
              aria-label={t('sheet.hp')}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, sheet.hp.max)}
              aria-valuenow={sheet.hp.current}
            >
              <span className={hpFillClass(hpPercent)} style={{ width: `${hpPercent}%` }} />
            </div>
          </div>

          <div className="vital vital--ac" title={armorClassHint}>
            <span className="vital__label">{t('sheet.ac')}</span>
            <div className="vital__line">
              <span className="vital__value">{sheet.ac}</span>
              <span className="vital__sub">
                {armorClass.hasEquipment
                  ? t('sheet.acWithEquipment')
                  : t('sheet.acWithoutEquipment')}
              </span>
            </div>
          </div>

          <div className="vital">
            <span className="vital__label">{t('sheet.speed')}</span>
            <div className="vital__line">
              <span className="vital__value">{sheet.speed}</span>
              <span className="vital__sub">{t('common.feet')}</span>
            </div>
          </div>

          <div className="vital">
            <span className="vital__label">{t('sheet.initiative')}</span>
            <div className="vital__line">
              <span className="vital__value">{formatSigned(sheet.initiativeBonus)}</span>
            </div>
          </div>
        </div>

        <div className="ability-grid" aria-label={t('stats.abilities')}>
          {ABILITY_ORDER.map((ability) => (
            <div className="ability" key={ability} title={t(ABILITY_NAME_KEYS[ability])}>
              <span className="ability__label">{t(`stats.${ability}`)}</span>
              <span className="ability__score">{sheet.abilities[ability]}</span>
              <span className="ability__mod">
                {formatSigned(abilityModifier(sheet.abilities[ability]))}
              </span>
            </div>
          ))}
        </div>

        {concentrationName !== null ? (
          <div className="sheet__section">
            <h3 className="subheading">{t('sheet.concentration')}</h3>
            <div className="save-row">
              <span
                className="chip chip--warning"
                title={t('sheet.concentrationSpellTitle', { name: concentrationName })}
              >
                <span className="badge badge--warning">{t('sheet.concentration')}</span>
                {concentrationName}
              </span>
            </div>
          </div>
        ) : null}

        {liveConditions.length > 0 ? (
          <div className="sheet__section">
            <h3 className="subheading">{t('sheet.conditions')}</h3>
            <div className="save-row">
              {liveConditions.map((condition) => {
                const rounds = conditionTimers[condition]
                const sourceSpellId = conditionSources[condition]
                const sourceSpell =
                  sourceSpellId !== undefined
                    ? (sheet.spells.find((spell) => spell.id === sourceSpellId) ?? null)
                    : null
                const sourceName =
                  sourceSpell !== null
                    ? spellName(sourceSpell)
                    : sourceSpellId !== undefined
                      ? titleCaseId(sourceSpellId)
                      : null
                const titleParts = [conditionLabel(condition)]
                if (rounds !== undefined) {
                  titleParts.push(t('sheet.conditionRounds', { count: rounds }))
                }
                if (sourceName !== null) {
                  titleParts.push(t('sheet.conditionSource', { name: sourceName }))
                }
                return (
                  <span
                    className="chip chip--warning"
                    key={condition}
                    title={titleParts.join(' · ')}
                  >
                    {conditionLabel(condition)}
                    {rounds !== undefined ? (
                      <span className="badge">{t('sheet.roundsShort', { count: rounds })}</span>
                    ) : null}
                  </span>
                )
              })}
            </div>
          </div>
        ) : null}

        {spells.length > 0 || slotEntries.length > 0 || resourceEntries.length > 0 ? (
          <details
            className="sheet__section sheet__section--collapsible"
            key={`sheet-magic-${mode}`}
            open={mode === 'full'}
          >
            <summary>
              <span className="sheet__section-summary">
                <span className="subheading">
                  {t('sheet.magicAndResources')}
                </span>
                <span className="sheet__section-count">
                  {spells.length > 0 ? (
                    <span className="badge" title={t('sheet.spells')}>
                      {spells.length}
                    </span>
                  ) : null}
                  {slotEntries.length > 0 ? (
                    <span className="badge" title={t('sheet.spellSlots')}>
                      {slotEntries.length}
                    </span>
                  ) : null}
                  {resourceEntries.length > 0 ? (
                    <span className="badge" title={t('sheet.resources')}>
                      {resourceEntries.length}
                    </span>
                  ) : null}
                </span>
              </span>
            </summary>
            <div className="sheet__section-body">
              {spells.length > 0 ? (
                <div className="sheet-magic" aria-label={t('spells.preparation')}>
                  <div className="save-row">
                    {cantripCount > 0 ? (
                      <span className="chip">
                        {t('spells.cantripsPrepared', {
                          prepared: preparedCantrips,
                          total: cantripCount
                        })}
                      </span>
                    ) : null}
                    {leveledSpellCount > 0 ? (
                      <span className="chip">
                        {t('spells.preparedCount', {
                          prepared: preparedLeveled,
                          total: leveledSpellCount
                        })}
                      </span>
                    ) : null}
                    {unpreparedSpellCount > 0 ? (
                      <span className="chip chip--warning">
                        {t('spells.unpreparedCount', { count: unpreparedSpellCount })}
                      </span>
                    ) : null}
                    {preparedSet === null ? (
                      <span className="chip chip--success">{t('sheet.allSpellsAvailable')}</span>
                    ) : null}
                  </div>
                  {preparedSet !== null ? (
                    <p className="field__hint">{t('sheet.prepareHint')}</p>
                  ) : null}
                </div>
              ) : null}

              {slotEntries.length > 0 ? (
                <div className="sheet__subsection">
                  <h4 className="subheading">{t('sheet.spellSlots')}</h4>
                  {slotEntries.map(([slotLevel, resource]) => {
                    const remaining = Math.max(0, resource.max - resource.used)
                    return (
                      <div
                        className="slot-row"
                        key={slotLevel}
                        title={`${t('sheet.recharge')}: ${rechargeLabel(resource.recharge, t)}`}
                      >
                        <div className="slot-row__head">
                          <span className="slot-row__name">
                            {t('common.level')} {slotLevel}
                          </span>
                          <span className="slot-row__value">
                            {remaining}/{resource.max}
                          </span>
                        </div>
                        <div className="slot-pips" aria-hidden="true">
                          {Array.from({ length: resource.max }, (_, index) => (
                            <span
                              key={index}
                              className={`pip${index < resource.used ? ' is-used' : ''}`}
                            />
                          ))}
                        </div>
                        <span className="sr-only">
                          {t('common.available')} {remaining} {t('common.from')} {resource.max};{' '}
                          {t('sheet.recharge')}: {rechargeLabel(resource.recharge, t)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              ) : null}

              {spells.length > 0 ? (
                <div className="sheet__subsection">
                  <h4 className="subheading">{t('sheet.spells')}</h4>
                  <div className="spell-list">
                    {spells.map((spell) => {
                      const automation = spell.effect?.automation ?? spell.automation
                      const prepared = isSpellPrepared(spell, preparedSet)
                      return (
                        <details
                          className={prepared ? 'spell' : 'spell spell--unprepared'}
                          key={spell.id}
                        >
                          <summary
                            title={
                              prepared
                                ? undefined
                                : t('sheet.notPreparedHint')
                            }
                          >
                            <span className="spell__name">{spellName(spell)}</span>
                            <span className="row">
                              {!prepared ? (
                                <span className="badge badge--warning">
                                  {t('spells.notPrepared')}
                                </span>
                              ) : null}
                              {spell.concentration ? (
                                <span
                                  className="badge badge--warning"
                                  title={t('spells.concentrationRequired')}
                                >
                                  {t('spells.concentration')}
                                </span>
                              ) : null}
                              <span
                                className={AUTOMATION_BADGES[automation]}
                                title={t('sheet.automationTitle', {
                                  mode: t(AUTOMATION_LABEL_KEYS[automation])
                                })}
                              >
                                {t(AUTOMATION_LABEL_KEYS[automation])}
                              </span>
                              <span className="spell__level">
                                {spell.level === 0
                                  ? t('spells.cantrip')
                                  : t('spells.level', { level: spell.level })}
                              </span>
                            </span>
                          </summary>
                          <div className="spell__content">
                            <div className="spell__stats">
                              <span className="badge">{localizeSpellSchool(spell.school)}</span>
                              <span className="badge">{localizeCastingTime(spell.castingTime)}</span>
                              <span className="badge">{localizeRange(spell.range)}</span>
                              <span className="badge">{localizeDuration(spell.duration)}</span>
                              {spell.components.length > 0 ? (
                                <span className="badge" title={t('spells.components')}>
                                  {localizeComponents(spell.components)}
                                </span>
                              ) : null}
                            </div>
                            <p>
                              {isEnglishText(spellDescription(spell)) ? (
                                <EnBadge title={t('sheet.enBadgeTitle')} />
                              ) : null}
                              {spellDescription(spell)}
                            </p>
                          </div>
                        </details>
                      )
                    })}
                  </div>
                  <p className="field__hint">
                    {t('sheet.spellCastHint')}
                    <a href="#panel-spells">{t('sheet.spellCastLink')}</a>
                    {t('sheet.spellCastHintTail')}
                  </p>
                </div>
              ) : null}

              {resourceEntries.length > 0 ? (
                <div className="sheet__subsection">
                  <h4 className="subheading">{t('sheet.resources')}</h4>
                  <div className="resource-list">
                    {resourceEntries.map(([resourceId, resource]) => {
                      const remaining = Math.max(0, resource.max - resource.used)
                      const percent =
                        resource.max > 0
                          ? Math.min(100, Math.round((remaining / resource.max) * 100))
                          : 0
                      return (
                        <div
                          className="resource-row"
                          key={resourceId}
                          title={`${t('sheet.recharge')}: ${rechargeLabel(resource.recharge, t)}`}
                        >
                          <div className="resource-row__head">
                            <span className="resource-row__name">
                              {resourceLabel(resourceId, t)}
                            </span>
                            <span className="resource-row__value">
                              {remaining}/{resource.max}
                            </span>
                          </div>
                          <div
                            className="meter meter--sm"
                            role="progressbar"
                            aria-label={resourceLabel(resourceId, t)}
                            aria-valuemin={0}
                            aria-valuemax={Math.max(1, resource.max)}
                            aria-valuenow={remaining}
                          >
                            <span
                              className="meter__fill meter__fill--accent"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <span className="sr-only">
                            {t('sheet.recharge')}: {rechargeLabel(resource.recharge, t)}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </details>
        ) : null}

        <details
          className="sheet__section sheet__section--collapsible"
          key={`sheet-stats-${mode}`}
          open={mode === 'full'}
        >
          <summary>
            <span className="sheet__section-summary">
              <span className="subheading">
                {t('sheet.abilitiesAndSkills')}
              </span>
              <span className="sheet__section-count">
                <span className="badge" title={t('stats.savingThrows')}>
                  {saves.filter((save) => save.proficient).length}
                </span>
                <span className="badge" title={t('stats.skills')}>
                  {trainedSkills.length}
                </span>
              </span>
            </span>
          </summary>
          <div className="sheet__section-body">
            <div className="sheet__subsection">
              <h4 className="subheading">{t('stats.savingThrows')}</h4>
              <div className="save-row">
                {saves
                  .filter((save) => mode === 'full' || save.proficient)
                  .map((save) => (
                    <span
                      key={save.ability}
                      className={`chip${save.proficient ? ' chip--accent' : ''}`}
                      title={
                        save.proficient
                          ? t('sheet.saveTitleProficient', {
                              name: t(ABILITY_NAME_KEYS[save.ability]),
                              bonus: formatSigned(save.bonus)
                            })
                          : t('sheet.saveTitle', {
                              name: t(ABILITY_NAME_KEYS[save.ability]),
                              bonus: formatSigned(save.bonus)
                            })
                      }
                    >
                      {t(`stats.${save.ability}`)} {formatSigned(save.bonus)}
                    </span>
                  ))}
                {mode === 'compact' && !saves.some((save) => save.proficient) ? (
                  <span className="chip">{t('sheet.noProficiencies')}</span>
                ) : null}
              </div>
            </div>

            <div className="sheet__subsection">
              <h4 className="subheading">{t('stats.skills')}</h4>
              {trainedSkills.length > 0 ? (
                <div className="skill-chips">
                  {trainedSkills.map((entry) => (
                    <span
                      className="skill-chip"
                      key={entry.skill}
                      title={
                        entry.proficiency === 'expertise'
                          ? t('sheet.proficiencyExpertise')
                          : t('sheet.proficiencyProficient')
                      }
                    >
                      {t(SKILL_LABEL_KEYS[entry.skill])}
                      <strong>{formatSigned(entry.bonus)}</strong>
                      {entry.proficiency === 'expertise' ? (
                        <span className="badge badge--success">{t('sheet.expertise')}</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="field__hint">{t('common.empty')}</p>
              )}
            </div>
          </div>
        </details>

        {mode === 'full' ? (
          <div className="sheet__section sheet-ac">
            <h3 className="subheading">{t('sheet.acBreakdown')}</h3>
            <div className="sheet-ac__head">
              <span className="sheet-ac__value">{sheet.ac}</span>
              <span className="sheet-ac__label">
                {armorClass.hasEquipment
                  ? t('sheet.acWithEquipment')
                  : t('sheet.acWithoutEquipment')}
              </span>
            </div>
            <dl className="sheet-ac__breakdown">
              {armorClass.parts.map((part, index) => (
                <div className="sheet-ac__part" key={`${part.label}-${index}`}>
                  <dt>{part.label}</dt>
                  <dd>{part.value}</dd>
                </div>
              ))}
              <div className="sheet-ac__part sheet-ac__part--total">
                <dt>{t('sheet.acTotal')}</dt>
                <dd>{armorClass.total}</dd>
              </div>
            </dl>
            {armorClass.total !== sheet.ac ? (
              <p className="sheet-ac__note">
                {t('sheet.acSavedNote', { ac: sheet.ac })}
              </p>
            ) : null}
            {armorClass.strengthWarning !== null ? (
              <p className="sheet-ac__note sheet-ac__note--warning">
                {armorClass.strengthWarning}
              </p>
            ) : null}
          </div>
        ) : null}

        {mode === 'compact' ? (
          <>
            <div className="sheet__section">
              <h3 className="subheading">{t('sheet.features')}</h3>
              {compactFeatures.length > 0 ? (
                <div className="compact-features">
                  {compactFeatures.map((feature) => {
                    const description = featureDescription(feature, sheet)
                    return (
                      <span
                        className="chip chip--accent"
                        key={feature.id}
                        title={
                          isEnglishText(description)
                            ? `EN · ${description}`
                            : description
                        }
                      >
                        {featureName(feature, sheet)}
                      </span>
                    )
                  })}
                  {hiddenFeatureCount > 0 ? (
                    <span className="chip" title={t('sheet.hiddenFeaturesTitle')}>
                      +{hiddenFeatureCount}
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="field__hint">{t('sheet.noFeatures')}</p>
              )}
            </div>

            {equippedItems.length > 0 ? (
              <div className="sheet__section">
                <h3 className="subheading">{t('sheet.equipment')}</h3>
                <div className="save-row sheet-gear">
                  {equippedItems.map((item) => (
                    <span
                      className="chip chip--accent"
                      key={item.id}
                      title={[itemKindLabel(item, t), ...itemDetail(item, t)].join(' · ')}
                    >
                      {itemLabel(item)}
                    </span>
                  ))}
                </div>
                <p className="field__hint">
                  {t('sheet.inventoryHint', { mode: t('sheet.full') })}
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="sheet__section">
              <h3 className="subheading">{t('sheet.featuresFull')}</h3>
              {sheet.features.length > 0 ? (
                <div className="feature-list">
                  {sheet.features.map((feature) => {
                    const description = featureDescription(feature, sheet)
                    return (
                      <article
                        className="feature"
                        key={feature.id}
                        title={`${featureName(feature, sheet)}\n${description}`}
                      >
                        <span className="feature__icon" aria-hidden="true">
                          {ACTION_GLYPHS[feature.action]}
                        </span>
                        <div className="feature__body">
                          <div className="feature__head">
                            <span className="feature__name">{featureName(feature, sheet)}</span>
                          </div>
                          <p className="feature__desc">
                            {isEnglishText(description) ? (
                              <EnBadge title={t('sheet.enBadgeTitle')} />
                            ) : null}
                            {description}
                          </p>
                          <div className="feature__badges">
                            {feature.level !== undefined ? (
                              <span className="badge">
                                {t('common.levelShort')} {feature.level}
                              </span>
                            ) : null}
                            <span className="badge">{t(ACTION_LABEL_KEYS[feature.action])}</span>
                            <span className={AUTOMATION_BADGES[feature.automation]}>
                              {t(AUTOMATION_LABEL_KEYS[feature.automation])}
                            </span>
                            <span className="badge" title={t('sheet.featureSource')}>
                              {feature.source}
                            </span>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <p className="field__hint">{t('sheet.noFeatures')}</p>
              )}
            </div>

            <div className="sheet__section">
              <h3 className="subheading">{t('sheet.inventory')}</h3>
              {sheet.inventory.length > 0 ? (
                <>
                  <p className="field__hint sheet__inventory-summary">
                    {t('sheet.equippedCount', {
                      equipped: equippedItems.length,
                      total: sheet.inventory.length
                    })}
                  </p>
                  <div className="inventory-list">
                    {sheet.inventory.map((item) => {
                      const details = itemDetail(item, t)
                      const description =
                        item.description.length > 0
                          ? localizedDescription('item', item.id, item.description)
                          : ''
                      const rowTitle = [description, ...details]
                        .filter((part) => part.length > 0)
                        .join(' · ')
                      return (
                        <div
                          className={`inventory-item${
                            item.equipped ? ' inventory-item--equipped' : ''
                          }`}
                          key={item.id}
                          title={rowTitle || itemLabel(item)}
                        >
                          <span className="inventory-item__main">
                            <span className="inventory-item__name">{itemLabel(item)}</span>
                            <span className="inventory-item__tags">
                              <span className="badge">{itemKindLabel(item, t)}</span>
                              {isEnglishText(description) ? (
                                <EnBadge title={t('sheet.enBadgeTitle')} />
                              ) : null}
                              {details.slice(0, 3).map((detail, index) => (
                                <span className="badge" key={`${detail}-${index}`}>
                                  {detail}
                                </span>
                              ))}
                            </span>
                          </span>
                          <span className="inventory-item__meta">
                            {item.quantity > 1 ? (
                              <span className="inventory-item__qty">×{item.quantity}</span>
                            ) : null}
                            {item.equipped ? (
                              <span className="badge badge--success">
                                {t('sheet.equipped')}
                              </span>
                            ) : (
                              <span className="badge">{t('sheet.inBag')}</span>
                            )}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </>
              ) : (
                <p className="field__hint">{t('sheet.inventoryEmpty')}</p>
              )}
            </div>

            <div className="sheet__section">
              <h3 className="subheading">{t('sheet.currency')}</h3>
              <div className="currency-grid">
                {(
                  [
                    ['cp', 'sheet.currency.cpShort', 'sheet.currency.cpName'],
                    ['sp', 'sheet.currency.spShort', 'sheet.currency.spName'],
                    ['ep', 'sheet.currency.epShort', 'sheet.currency.epName'],
                    ['gp', 'sheet.currency.gpShort', 'sheet.currency.gpName'],
                    ['pp', 'sheet.currency.ppShort', 'sheet.currency.ppName']
                  ] as const
                ).map(([key, short, title]) => (
                  <span className="currency" key={key} title={t(title)}>
                    <span className="currency__value">{sheet.currency[key]}</span>
                    <span className="currency__label">{t(short)}</span>
                  </span>
                ))}
              </div>
            </div>

            {sheet.notes.length > 0 ? (
              <div className="sheet__section">
                <h3 className="subheading">{t('sheet.notes')}</h3>
                <p className="sheet__notes">{sheet.notes}</p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}
