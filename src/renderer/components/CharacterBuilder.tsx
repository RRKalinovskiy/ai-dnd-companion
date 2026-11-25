import { useEffect, useId, useRef, useState } from 'react'
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactElement
} from 'react'
import type {
  Ability,
  AbilityScores,
  CharacterBuildInput,
  CharacterSheet,
  ClassDefinition,
  ClassFeature,
  Currency,
  Gender,
  Item,
  ProficiencyLevel,
  Skill,
  Spell,
  SpellcastingProgression,
  SubclassDefinition
} from '@shared/contracts'
import type { LoadoutTier } from '@shared/loadouts'
import { srd2014Pack } from '@content/srd'
import {
  defaultEquipmentForClass,
  equipmentCatalog,
  findEquipment
} from '@content/equipment'
import { LOADOUTS, LOADOUT_TIERS, isRecommendedClass } from '@content/loadouts'
import { spellLimitsFor, spellSlotsFor } from '@core/characterProgression'
import { customLoadoutWarnings } from '@core/startingLoadout'
import { useI18n } from '../../i18n'
import type { Locale, TranslationParams } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'
import { localizeSpellSchool } from '../../i18n/spellMetaRu'
import { useGameStore } from '../store/gameStore'
import {
  previewEquipment,
  previewEquipmentWeight,
  previewStartingLoadout,
  type StartingLoadoutPreview
} from './characterBuilderPreview'
import './CharacterBuilder.css'

export interface CharacterBuilderSubmitResult {
  readonly ok: boolean
  /** Optional host message shown in the footer after success/failure. */
  readonly message?: string
}

export interface CharacterBuilderProps {
  /**
   * Closes the builder. When omitted the builder renders inline instead of as
   * a fixed drawer, so the parent decides where it lives.
   */
  onClose?: () => void
  /**
   * Host handoff. When provided, a valid build is handed to the parent instead
   * of `gameStore.createCharacter`, so a world/hero host can create through IPC.
   * The builder keeps every entered value on failure.
   */
  onSubmit?: (
    build: CharacterBuildInput
  ) => Promise<CharacterBuilderSubmitResult> | CharacterBuilderSubmitResult
  /** Overrides the footer submit caption (the parent owns the context). */
  submitLabel?: string
}

type AbilityMode = 'standard-array' | 'point-buy'

type EquipmentMode = 'tier' | 'custom' | 'none'

type SpellLevelFilter = 'all' | number

type BuilderField =
  | 'name'
  | 'species'
  | 'background'
  | 'gender'
  | 'class'
  | 'subclass'
  | 'level'
  | 'abilities'
  | 'skills'
  | 'equipment'
  | 'spells'

type StatusTone = 'info' | 'success' | 'error'

interface BuilderStatus {
  tone: StatusTone
  text: string
}

interface FeatureEntry {
  feature: ClassFeature
  origin: 'class' | 'subclass'
  sourceLabel: string
}

const ABILITY_ORDER: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']

type Translate = (key: string, params?: TranslationParams) => string

const ABILITY_NAME_KEYS: Record<Ability, string> = {
  str: 'stats.strength',
  dex: 'stats.dexterity',
  con: 'stats.constitution',
  int: 'stats.intelligence',
  wis: 'stats.wisdom',
  cha: 'stats.charisma'
}

const ABILITY_LABEL_KEYS: Record<Ability, string> = {
  str: 'stats.str',
  dex: 'stats.dex',
  con: 'stats.con',
  int: 'stats.int',
  wis: 'stats.wis',
  cha: 'stats.cha'
}

const SKILL_KEYS: Record<Skill, string> = {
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

const SPECIES_OPTIONS: ReadonlyArray<{ value: string; labelKey: string }> = [
  { value: 'Human', labelKey: 'builder.species.human' },
  { value: 'Elf', labelKey: 'builder.species.elf' },
  { value: 'Wood Elf', labelKey: 'builder.species.woodElf' },
  { value: 'Dwarf', labelKey: 'builder.species.dwarf' },
  { value: 'Hill Dwarf', labelKey: 'builder.species.hillDwarf' },
  { value: 'Halfling', labelKey: 'builder.species.halfling' },
  { value: 'Half-Elf', labelKey: 'builder.species.halfElf' },
  { value: 'Half-Orc', labelKey: 'builder.species.halfOrc' },
  { value: 'Tiefling', labelKey: 'builder.species.tiefling' },
  { value: 'Dragonborn', labelKey: 'builder.species.dragonborn' },
  { value: 'Gnome', labelKey: 'builder.species.gnome' }
]

const BACKGROUND_OPTIONS: ReadonlyArray<{ value: string; labelKey: string }> = [
  { value: 'Acolyte', labelKey: 'builder.background.acolyte' },
  { value: 'Charlatan', labelKey: 'builder.background.charlatan' },
  { value: 'Entertainer', labelKey: 'builder.background.entertainer' },
  { value: 'Folk Hero', labelKey: 'builder.background.folkHero' },
  { value: 'Noble', labelKey: 'builder.background.noble' },
  { value: 'Outlander', labelKey: 'builder.background.outlander' },
  { value: 'Sage', labelKey: 'builder.background.sage' },
  { value: 'Soldier', labelKey: 'builder.background.soldier' },
  { value: 'Urchin', labelKey: 'builder.background.urchin' },
  { value: 'Wanderer', labelKey: 'builder.background.wanderer' }
]

const ACTION_LABEL_KEYS: Record<ClassFeature['action'], string> = {
  action: 'builder.action.action',
  bonus: 'builder.action.bonus',
  reaction: 'builder.action.reaction',
  passive: 'builder.action.passive',
  free: 'builder.action.free'
}

const AUTOMATION_LABEL_KEYS: Record<ClassFeature['automation'], string> = {
  full: 'builder.automation.full',
  guided: 'builder.automation.guided',
  reference: 'builder.automation.reference'
}

const AUTOMATION_BADGES: Record<ClassFeature['automation'], string> = {
  full: 'badge badge--success',
  guided: 'badge badge--warning',
  reference: 'badge'
}

const PROGRESSION_LABEL_KEYS: Record<SpellcastingProgression, string> = {
  full: 'builder.progression.full',
  half: 'builder.progression.half',
  pact: 'builder.progression.pact',
  none: 'builder.progression.none'
}

/** Matches `CharacterBuildInputSchema` (equipmentIds max 30). */
const MAX_EQUIPMENT_IDS = 30

type ArmorKind = 'light' | 'medium' | 'heavy' | 'shield'

const ARMOR_KIND_KEYS: Record<ArmorKind, string> = {
  light: 'builder.armorKind.light',
  medium: 'builder.armorKind.medium',
  heavy: 'builder.armorKind.heavy',
  shield: 'builder.armorKind.shield'
}

const DAMAGE_TYPE_KEYS: Record<string, string> = {
  slashing: 'builder.damage.slashing',
  piercing: 'builder.damage.piercing',
  bludgeoning: 'builder.damage.bludgeoning'
}

const EMPTY_SKILL_PROFICIENCIES = Object.fromEntries(
  (Object.keys(SKILL_KEYS) as Skill[]).map((skill) => [skill, 'none' as ProficiencyLevel])
) as Record<Skill, ProficiencyLevel>

function numericProperty(item: Item, key: string): number | undefined {
  const value = item.properties[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function booleanProperty(item: Item, key: string): boolean {
  return item.properties[key] === true
}

function isEquippableItem(item: Item): boolean {
  return item.properties.equippable !== false
}

function armorKindOf(item: Item): ArmorKind | undefined {
  const kind = item.properties.armorType
  if (kind === 'light' || kind === 'medium' || kind === 'heavy' || kind === 'shield') {
    return kind
  }
  return item.type === 'shield' ? 'shield' : undefined
}

function isBodyArmorItem(item: Item): boolean {
  const kind = armorKindOf(item)
  return (
    item.type === 'armor' &&
    kind !== undefined &&
    kind !== 'shield' &&
    numericProperty(item, 'baseAc') !== undefined
  )
}

function isShieldItem(item: Item): boolean {
  return armorKindOf(item) === 'shield'
}

function isWeaponItem(item: Item): boolean {
  return item.type === 'weapon'
}

function armorOptionMeta(item: Item, t: Translate): string {
  const kind = armorKindOf(item)
  if (kind === undefined) {
    return item.type
  }
  if (kind === 'shield') {
    const bonus = numericProperty(item, 'acBonus') ?? numericProperty(item, 'baseAc') ?? 2
    return t('builder.armorMeta.shield', { bonus })
  }

  const parts = [
    t('builder.armorMeta.body', {
      kind: t(ARMOR_KIND_KEYS[kind]),
      ac: numericProperty(item, 'baseAc') ?? '—'
    })
  ]
  const maxDex = numericProperty(item, 'maxDex')
  if (kind === 'medium') {
    parts.push(t('builder.armorMeta.dexCap', { max: maxDex ?? 2 }))
  } else if (kind === 'light' && maxDex !== undefined) {
    parts.push(t('builder.armorMeta.dexCap', { max: maxDex }))
  }
  const strength = numericProperty(item, 'strength')
  if (strength !== undefined) {
    parts.push(t('builder.armorMeta.strength', { strength }))
  }
  if (booleanProperty(item, 'stealthDisadvantage')) {
    parts.push(t('builder.armorMeta.stealthDisadvantage'))
  }
  return parts.join(' · ')
}

function weaponOptionMeta(item: Item, t: Translate): string {
  const parts: string[] = []
  const damage = typeof item.properties.damage === 'string' ? item.properties.damage : undefined
  const damageType =
    typeof item.properties.damageType === 'string' ? item.properties.damageType : undefined
  if (damage !== undefined) {
    if (damageType === 'none' || damage === '0') {
      parts.push(t('builder.weaponMeta.noDamage'))
    } else {
      const typeKey = damageType === undefined ? undefined : DAMAGE_TYPE_KEYS[damageType]
      parts.push(
        typeKey === undefined
          ? damage
          : t('builder.weaponMeta.damage', { damage, type: t(typeKey) })
      )
    }
  }

  const attackAbility = item.properties.attackAbility
  if (attackAbility === 'str') {
    parts.push(t('stats.str'))
  } else if (attackAbility === 'dex') {
    parts.push(t('stats.dex'))
  } else if (attackAbility === 'finesse') {
    parts.push(t('builder.weaponMeta.finesse'))
  }

  if (booleanProperty(item, 'ranged')) {
    parts.push(t('builder.weaponMeta.ranged'))
    const range = typeof item.properties.range === 'string' ? item.properties.range : undefined
    if (range !== undefined) {
      parts.push(t('builder.weaponMeta.range', { range }))
    }
  }
  if (booleanProperty(item, 'twoHanded')) {
    parts.push(t('builder.weaponMeta.twoHanded'))
  }
  return parts.join(' · ')
}

/** Russian plural category; English callers pick singular/plural explicitly. */
function pluralSuffix(count: number): 'one' | 'few' | 'many' {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return 'one'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few'
  return 'many'
}

function countedKey(base: string, count: number, locale: Locale): string {
  if (locale === 'en') {
    return `${base}.${count === 1 ? 'one' : 'many'}`
  }
  return `${base}.${pluralSuffix(count)}`
}

function spellLevelLabel(level: number, t: Translate): string {
  if (level === 0) {
    return t('spells.cantrip')
  }
  return t(`builder.spellLevel.${pluralSuffix(level)}`, { level })
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length && left.every((value, index) => value === right[index])
  )
}

function highestSlotLevel(slots: Record<string, unknown>): number {
  let highest = 0
  for (const key of Object.keys(slots)) {
    const level = Number(key)
    if (Number.isInteger(level) && level > highest) {
      highest = level
    }
  }
  return highest
}

/**
 * A valid, castable starting selection for a caster: the first cantrips and
 * leveled spells that fit the class limits and current spell slots. The player
 * can freely change it in the spell section.
 */
function defaultPreparedSpellIds(
  classDef: ClassDefinition,
  level: number,
  abilities: AbilityScores
): string[] {
  const spellcasting = classDef.spellcasting
  if (spellcasting === undefined || spellcasting.progression === 'none') {
    return []
  }

  const limits = spellLimitsFor(
    classDef.id,
    level,
    abilityModifier(abilities[spellcasting.ability])
  )
  const maxSpellLevel = highestSlotLevel(spellSlotsFor(spellcasting.progression, level))
  const classSpells = srd2014Pack.spells.filter((spell) =>
    spell.classes.includes(classDef.id)
  )
  const byName = (left: Spell, right: Spell): number =>
    spellName(left).localeCompare(spellName(right), 'ru')

  const cantrips = classSpells
    .filter((spell) => spell.level === 0)
    .sort(byName)
    .slice(0, limits.cantrips)
  const leveled = classSpells
    .filter((spell) => spell.level > 0 && spell.level <= maxSpellLevel)
    .sort((left, right) => left.level - right.level || byName(left, right))
    .slice(0, limits.prepared)

  return [...cantrips, ...leveled].map((spell) => spell.id)
}

const EQUIPPABLE_EQUIPMENT = equipmentCatalog.filter(isEquippableItem)
const BODY_ARMOR_OPTIONS: readonly Item[] = EQUIPPABLE_EQUIPMENT.filter(
  isBodyArmorItem
).sort(
  (left, right) =>
    (numericProperty(left, 'baseAc') ?? 0) - (numericProperty(right, 'baseAc') ?? 0) ||
    left.name.localeCompare(right.name, 'en')
)
const SHIELD_OPTIONS: readonly Item[] = EQUIPPABLE_EQUIPMENT.filter(isShieldItem).sort(
  (left, right) => left.name.localeCompare(right.name, 'en')
)
const WEAPON_OPTIONS: readonly Item[] = EQUIPPABLE_EQUIPMENT.filter(isWeaponItem).sort(
  (left, right) => left.name.localeCompare(right.name, 'en')
)

const STANDARD_ARRAY: readonly number[] = [15, 14, 13, 12, 10, 8]

const POINT_BUY_BUDGET = 27

const DEFAULT_ABILITIES: AbilityScores = {
  str: 15,
  dex: 14,
  con: 13,
  int: 12,
  wis: 10,
  cha: 8
}

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

function formatCurrency(currency: Currency, t: Translate): string {
  const parts: string[] = []
  if (currency.gp > 0) parts.push(t('builder.currency.gp', { amount: currency.gp }))
  if (currency.sp > 0) parts.push(t('builder.currency.sp', { amount: currency.sp }))
  if (currency.cp > 0) parts.push(t('builder.currency.cp', { amount: currency.cp }))
  return parts.length > 0 ? parts.join(' ') : t('builder.currency.zero')
}

function formatCurrencyCp(totalCp: number, t: Translate): string {
  return formatCurrency(
    {
      cp: totalCp % 10,
      sp: Math.floor((totalCp % 100) / 10),
      ep: 0,
      gp: Math.floor(totalCp / 100),
      pp: 0
    },
    t
  )
}

function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

const LOADOUT_DIFFICULTY_KEYS: Record<'hard' | 'normal' | 'easy', string> = {
  hard: 'builder.difficulty.hard',
  normal: 'builder.difficulty.normal',
  easy: 'builder.difficulty.easy'
}

function classLabel(classDef: ClassDefinition): string {
  return localizedName('class', classDef.id, classDef.name)
}

function subclassLabel(subclass: SubclassDefinition): string {
  return localizedName('subclass', subclass.id, subclass.name)
}

function featureLabel(feature: ClassFeature): string {
  return localizedName('feature', feature.id, feature.name)
}

function spellName(spell: Spell): string {
  return localizedName('spell', spell.id, spell.name)
}

function itemLabel(item: Item): string {
  return localizedName('item', item.id, item.name)
}

/** Latin-only SRD text is untranslated; show the original with an EN marker. */
function isEnglishText(text: string): boolean {
  return /[A-Za-z]/.test(text) && !/[\u0400-\u04FF]/.test(text)
}

function EnBadge(): ReactElement {
  const { t } = useI18n()
  return (
    <span
      className="badge badge--info builder-en-badge"
      lang="en"
      title={t('builder.enBadgeTitle')}
    >
      EN
    </span>
  )
}

function classHintFor(classDef: ClassDefinition, t: Translate): string {
  const saves = classDef.savingThrows
    .map((ability) => t(ABILITY_LABEL_KEYS[ability]))
    .join(', ')
  const spellcasting =
    classDef.spellcasting === undefined || classDef.spellcasting.progression === 'none'
      ? t('builder.classHint.noSpellcasting')
      : t('builder.classHint.spellcasting', {
          ability: t(ABILITY_LABEL_KEYS[classDef.spellcasting.ability]),
          progression: t(PROGRESSION_LABEL_KEYS[classDef.spellcasting.progression])
        })
  return t('builder.classHint.base', {
    hitDie: classDef.hitDie,
    saves,
    spellcasting
  })
}

function speciesLabel(value: string, t: Translate): string {
  const option = SPECIES_OPTIONS.find((candidate) => candidate.value === value)
  return option === undefined ? value : t(option.labelKey)
}

function backgroundLabel(value: string, t: Translate): string {
  const option = BACKGROUND_OPTIONS.find((candidate) => candidate.value === value)
  return option === undefined ? value : t(option.labelKey)
}

function pointBuyCost(score: number): number {
  if (score <= 8) return 0
  if (score === 9) return 1
  if (score === 10) return 2
  if (score === 11) return 3
  if (score === 12) return 4
  if (score === 13) return 5
  if (score === 14) return 7
  return 9
}

function pointBuySpent(scores: AbilityScores): number {
  return ABILITY_ORDER.reduce((sum, ability) => sum + pointBuyCost(scores[ability]), 0)
}

/** Preserve the relative order of point-buy scores as a valid standard array. */
function rankToStandardArray(scores: AbilityScores): AbilityScores {
  const ranked = [...ABILITY_ORDER].sort((left, right) => scores[right] - scores[left])
  const result: AbilityScores = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }
  ranked.forEach((ability, index) => {
    result[ability] = STANDARD_ARRAY[index] ?? 8
  })
  return result
}

const SORTED_CLASSES: readonly ClassDefinition[] = [...srd2014Pack.classes].sort((left, right) =>
  classLabel(left).localeCompare(classLabel(right), 'ru')
)

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim()
  }
  return fallback
}

export function CharacterBuilder({
  onClose,
  onSubmit,
  submitLabel
}: CharacterBuilderProps): ReactElement {
  const { t, locale } = useI18n()
  const isModal = onClose !== undefined
  const idBase = useId()
  const titleId = `${idBase}-title`
  const descriptionId = `${idBase}-description`
  const summaryId = `${idBase}-summary`
  const nameId = `${idBase}-name`
  const nameHintId = `${idBase}-name-hint`
  const nameErrorId = `${idBase}-name-error`
  const speciesId = `${idBase}-species`
  const backgroundId = `${idBase}-background`
  const genderGroupId = `${idBase}-gender-group`
  const genderLabelId = `${idBase}-gender-label`
  const genderHintId = `${idBase}-gender-hint`
  const genderErrorId = `${idBase}-gender-error`
  const classId = `${idBase}-class`
  const classHintId = `${idBase}-class-hint`
  const classErrorId = `${idBase}-class-error`
  const subclassId = `${idBase}-subclass`
  const subclassHintId = `${idBase}-subclass-hint`
  const subclassErrorId = `${idBase}-subclass-error`
  const levelId = `${idBase}-level`
  const levelHintId = `${idBase}-level-hint`
  const levelErrorId = `${idBase}-level-error`
  const abilitiesErrorId = `${idBase}-abilities-error`
  const skillsHintId = `${idBase}-skills-hint`
  const skillsErrorId = `${idBase}-skills-error`
  const equipmentHintId = `${idBase}-equipment-hint`
  const equipmentModeHintId = `${idBase}-equipment-mode-hint`
  const equipmentErrorId = `${idBase}-equipment-error`
  const bodyArmorGroupId = `${idBase}-body-armor-group`
  const shieldGroupId = `${idBase}-shield-group`
  const weaponGroupId = `${idBase}-weapon-group`
  const spellsHintId = `${idBase}-spells-hint`
  const spellsErrorId = `${idBase}-spells-error`
  const spellsFilterId = `${idBase}-spells-filter`
  const previewTitleId = `${idBase}-preview-title`

  const createCharacter = useGameStore((state) => state.createCharacter)

  const [name, setName] = useState('')
  const [species, setSpecies] = useState('Human')
  const [background, setBackground] = useState('Acolyte')
  const [gender, setGender] = useState<Gender | ''>('')
  const [selectedClassId, setSelectedClassId] = useState('')
  const [selectedSubclassId, setSelectedSubclassId] = useState('')
  const [level, setLevel] = useState(1)
  const [abilityMode, setAbilityMode] = useState<AbilityMode>('standard-array')
  const [standardScores, setStandardScores] = useState<AbilityScores>({ ...DEFAULT_ABILITIES })
  const [pointBuyScores, setPointBuyScores] = useState<AbilityScores>({ ...DEFAULT_ABILITIES })
  const [skillChoices, setSkillChoices] = useState<Skill[]>([])
  const [equipmentIds, setEquipmentIds] = useState<string[]>([])
  const [equipmentMode, setEquipmentMode] = useState<EquipmentMode>('tier')
  const [loadoutTier, setLoadoutTier] = useState<LoadoutTier>('adventurer')
  const [preparedSpellIds, setPreparedSpellIds] = useState<string[]>([])
  const [spellLevelFilter, setSpellLevelFilter] = useState<SpellLevelFilter>('all')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<BuilderStatus | null>(null)

  const panelRef = useRef<HTMLElement | null>(null)
  const nameRef = useRef<HTMLInputElement | null>(null)
  const mountedRef = useRef(true)
  const submittingRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (isModal) {
      nameRef.current?.focus()
    }
    return () => {
      previouslyFocused?.focus()
    }
  }, [isModal])

  useEffect(() => {
    if (!isModal) return undefined

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onClose?.()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isModal, onClose])

  const selectedClass =
    srd2014Pack.classes.find((classDef) => classDef.id === selectedClassId) ?? null
  const selectedSubclass =
    selectedClass?.subclasses.find((subclass) => subclass.id === selectedSubclassId) ?? null

  const abilities = abilityMode === 'standard-array' ? standardScores : pointBuyScores
  const pointBuyRemaining = Math.max(0, POINT_BUY_BUDGET - pointBuySpent(pointBuyScores))
  const availableSkills = selectedClass?.skillChoices.options ?? []
  const requiredSkillCount = selectedClass?.skillChoices.count ?? 0
  const orderedSkillChoices = selectedClass
    ? availableSkills.filter((skill) => skillChoices.includes(skill))
    : skillChoices

  const fieldErrors: Partial<Record<BuilderField, string>> = {}
  const issues: string[] = []

  function addIssue(field: BuilderField, message: string): void {
    if (fieldErrors[field] !== undefined) return
    fieldErrors[field] = message
    issues.push(message)
  }

  const trimmedName = name.trim()
  if (trimmedName.length === 0) {
    addIssue('name', t('builder.nameRequired'))
  } else if (trimmedName.length > 200) {
    addIssue('name', t('builder.nameTooLong'))
  }

  const trimmedSpecies = species.trim()
  if (trimmedSpecies.length === 0) {
    addIssue('species', t('builder.speciesRequired'))
  } else if (trimmedSpecies.length > 100) {
    addIssue('species', t('builder.speciesTooLong'))
  }

  const trimmedBackground = background.trim()
  if (trimmedBackground.length === 0) {
    addIssue('background', t('builder.backgroundRequired'))
  } else if (trimmedBackground.length > 100) {
    addIssue('background', t('builder.backgroundTooLong'))
  }

  if (gender === '') {
    addIssue('gender', t('builder.genderRequired'))
  }

  if (selectedClass === null) {
    addIssue('class', t('builder.classRequired'))
  }

  if (!Number.isInteger(level) || level < 1 || level > 20) {
    addIssue('level', t('builder.levelRange'))
  }

  if (
    selectedClass !== null &&
    selectedSubclassId.length > 0 &&
    selectedSubclass === null
  ) {
    addIssue('subclass', t('builder.subclassNotOwned'))
  }
  if (selectedClass !== null && selectedClass.subclasses.length > 0) {
    const firstLevel = selectedClass.subclasses.reduce((minimum, subclass) => {
      if (subclass.features.length === 0) return minimum
      return Math.min(
        minimum,
        ...subclass.features.map((feature) => feature.level)
      )
    }, 20)
    if (selectedSubclass === null && level >= firstLevel) {
      addIssue('subclass', t('builder.subclassChooseFromLevel', { level: firstLevel }))
    }
  }
  if (selectedSubclass !== null && selectedSubclass.features.length > 0) {
    const firstLevel = selectedSubclass.features.reduce(
      (minimum, feature) => Math.min(minimum, feature.level),
      20
    )
    if (level < firstLevel) {
      addIssue('subclass', t('builder.subclassStartsAtLevel', { level: firstLevel }))
    }
  }

  if (abilityMode === 'standard-array') {
    const values = ABILITY_ORDER.map((ability) => standardScores[ability]).sort(
      (left, right) => left - right
    )
    const expected = [...STANDARD_ARRAY].sort((left, right) => left - right)
    if (values.join(',') !== expected.join(',')) {
      addIssue('abilities', t('builder.abilitiesInvalid'))
    }
  } else {
    const invalidScore = ABILITY_ORDER.some((ability) => {
      const score = pointBuyScores[ability]
      return !Number.isInteger(score) || score < 8 || score > 15
    })
    if (invalidScore) {
      addIssue('abilities', t('builder.pointBuyRange'))
    } else if (pointBuySpent(pointBuyScores) > POINT_BUY_BUDGET) {
      addIssue(
        'abilities',
        t('builder.pointBuyBudget', { budget: POINT_BUY_BUDGET })
      )
    }
  }

  if (selectedClass !== null) {
    const uniqueSkills = new Set(skillChoices)
    if (uniqueSkills.size !== skillChoices.length) {
      addIssue('skills', t('builder.skillsDuplicate'))
    } else if (skillChoices.some((skill) => !availableSkills.includes(skill))) {
      addIssue('skills', t('builder.skillNotInClass'))
    } else if (skillChoices.length !== requiredSkillCount) {
      addIssue(
        'skills',
        t('builder.skillsCount', {
          count: requiredSkillCount,
          selected: skillChoices.length
        })
      )
    }
  }

  const safeLevel = Math.min(20, Math.max(1, level))
  const proficiencyBonus = 2 + Math.floor((safeLevel - 1) / 4)
  const conModifier = abilityModifier(abilities.con)
  const dexModifier = abilityModifier(abilities.dex)

  const hpEstimate =
    selectedClass === null
      ? null
      : Math.max(1, selectedClass.hitDie + conModifier) +
        Math.max(1, Math.floor(selectedClass.hitDie / 2) + 1 + conModifier) * (safeLevel - 1)

  const classSaves =
    selectedClass === null
      ? []
      : selectedClass.savingThrows.map((ability) => ({
          ability,
          bonus: abilityModifier(abilities[ability]) + proficiencyBonus
        }))

  const trainedSkills = orderedSkillChoices.map((skill) => ({
    skill,
    bonus: abilityModifier(abilities[SKILL_ABILITY[skill]]) + proficiencyBonus
  }))

  const classSpells =
    selectedClass === null ||
    selectedClass.spellcasting === undefined ||
    selectedClass.spellcasting.progression === 'none'
      ? []
      : srd2014Pack.spells.filter((spell) => spell.classes.includes(selectedClass.id))

  const featureEntries: FeatureEntry[] = []
  const seenFeatureIds = new Set<string>()

  function addFeature(
    feature: ClassFeature,
    origin: 'class' | 'subclass',
    sourceLabel: string
  ): void {
    if (feature.level > safeLevel) return
    if (feature.subclassId !== undefined && feature.subclassId !== selectedSubclassId) {
      return
    }
    if (seenFeatureIds.has(feature.id)) return
    seenFeatureIds.add(feature.id)
    featureEntries.push({ feature, origin, sourceLabel })
  }

  if (selectedClass !== null) {
    for (const feature of selectedClass.features) {
      const fromSubclass = feature.subclassId !== undefined
      addFeature(
        feature,
        fromSubclass ? 'subclass' : 'class',
        fromSubclass
          ? selectedSubclass === null
            ? t('builder.subclass')
            : subclassLabel(selectedSubclass)
          : classLabel(selectedClass)
      )
    }
  }
  if (selectedSubclass !== null) {
    for (const feature of selectedSubclass.features) {
      addFeature(feature, 'subclass', subclassLabel(selectedSubclass))
    }
  }
  featureEntries.sort((left, right) => left.feature.level - right.feature.level)

  const subclassFirstLevel =
    selectedSubclass !== null && selectedSubclass.features.length > 0
      ? selectedSubclass.features.reduce(
          (minimum, feature) => Math.min(minimum, feature.level),
          20
        )
      : null

  const subclassFirstLevelForClass =
    selectedClass !== null && selectedClass.subclasses.length > 0
      ? selectedClass.subclasses.reduce((minimum, subclass) => {
          const firstLevel = subclass.features.reduce(
            (innerMinimum, feature) => Math.min(innerMinimum, feature.level),
            20
          )
          return Math.min(minimum, firstLevel)
        }, 20)
      : null

  const subclassMatters =
    subclassFirstLevelForClass !== null && safeLevel >= subclassFirstLevelForClass

  const classHint =
    selectedClass === null ? null : classHintFor(selectedClass, t)

  // Equipment --------------------------------------------------------------

  const selectedEquipmentItems: Item[] = []
  const seenEquipmentIds = new Set<string>()
  for (const id of equipmentIds) {
    if (seenEquipmentIds.has(id)) continue
    const item = findEquipment(id)
    if (item === undefined || !isEquippableItem(item)) continue
    seenEquipmentIds.add(id)
    selectedEquipmentItems.push(item)
  }

  const selectedBodyArmor = selectedEquipmentItems.find(isBodyArmorItem)
  const selectedShield = selectedEquipmentItems.find(isShieldItem)
  const selectedWeaponItems = selectedEquipmentItems.filter(isWeaponItem)
  const equipmentLimitReached = selectedEquipmentItems.length >= MAX_EQUIPMENT_IDS
  const equipmentIdsForBuild = selectedEquipmentItems.map((item) => item.id)

  // Prepared spells --------------------------------------------------------

  const spellcasting = selectedClass?.spellcasting
  const hasSpellcasting =
    spellcasting !== undefined && spellcasting.progression !== 'none'
  const castingAbilityModifier =
    spellcasting === undefined ? 0 : abilityModifier(abilities[spellcasting.ability])
  const spellLimits =
    hasSpellcasting && selectedClass !== null
      ? spellLimitsFor(selectedClass.id, safeLevel, castingAbilityModifier)
      : { cantrips: 0, prepared: 0 }
  const maxSpellLevel =
    spellcasting === undefined
      ? 0
      : highestSlotLevel(spellSlotsFor(spellcasting.progression, safeLevel))
  const selectableSpells = classSpells
    .filter((spell) => spell.level === 0 || spell.level <= maxSpellLevel)
    .sort(
      (left, right) =>
        left.level - right.level || spellName(left).localeCompare(spellName(right), 'ru')
    )
  const selectableSpellById = new Map<string, Spell>(
    selectableSpells.map((spell) => [spell.id, spell] as const)
  )
  const selectableSpellsKey = selectableSpells.map((spell) => spell.id).join('|')
  const preparedSpellSet = new Set(preparedSpellIds)
  const selectedPreparedSpells = selectableSpells.filter((spell) =>
    preparedSpellSet.has(spell.id)
  )
  const selectedCantripCount = selectedPreparedSpells.filter(
    (spell) => spell.level === 0
  ).length
  const selectedLeveledCount = selectedPreparedSpells.length - selectedCantripCount
  const preparedSpellIdsForBuild = selectedPreparedSpells.map((spell) => spell.id)
  const availableSpellLevels = [...new Set(selectableSpells.map((spell) => spell.level))].sort(
    (left, right) => left - right
  )
  const availableSpellLevelsKey = availableSpellLevels.join(',')
  const filteredSpells =
    spellLevelFilter === 'all'
      ? selectableSpells
      : selectableSpells.filter((spell) => spell.level === spellLevelFilter)
  const visibleCantripSpells = filteredSpells.filter((spell) => spell.level === 0)
  const visibleLeveledSpells = filteredSpells.filter((spell) => spell.level > 0)

  const spellCountByLevel = new Map<number, number>()
  for (const spell of selectableSpells) {
    spellCountByLevel.set(spell.level, (spellCountByLevel.get(spell.level) ?? 0) + 1)
  }

  useEffect(() => {
    setPreparedSpellIds((previous) => {
      if (!hasSpellcasting) {
        return previous.length === 0 ? previous : []
      }
      if (previous.length === 0) {
        return previous
      }

      const seen = new Set<string>()
      let cantrips = 0
      let leveled = 0
      const next: string[] = []

      for (const id of previous) {
        if (seen.has(id)) continue
        const spell = selectableSpellById.get(id)
        if (spell === undefined) continue
        if (spell.level === 0) {
          if (cantrips >= spellLimits.cantrips) continue
          cantrips += 1
        } else {
          if (leveled >= spellLimits.prepared) continue
          leveled += 1
        }
        seen.add(id)
        next.push(id)
      }

      return sameStringArray(previous, next) ? previous : next
    })
  }, [
    hasSpellcasting,
    safeLevel,
    selectedClassId,
    spellLimits.cantrips,
    spellLimits.prepared,
    selectableSpellsKey
  ])

  useEffect(() => {
    if (spellLevelFilter === 'all') return
    if (!availableSpellLevels.includes(spellLevelFilter)) {
      setSpellLevelFilter('all')
    }
  }, [availableSpellLevelsKey, spellLevelFilter])

  if (selectedEquipmentItems.length > MAX_EQUIPMENT_IDS) {
    addIssue('equipment', t('builder.equipmentLimit', { max: MAX_EQUIPMENT_IDS }))
  }
  if (
    selectedCantripCount > spellLimits.cantrips ||
    selectedLeveledCount > spellLimits.prepared
  ) {
    addIssue('spells', t('builder.spellsOverLimit'))
  }

  // Armor Class preview uses the same legal starting kit as character
  // creation, so the preview never counts a shield or second weapon that
  // equipStartingKit left in the backpack.
  const acPreviewSheet: Omit<CharacterSheet, 'ac' | 'inventory'> = {
    id: 'builder-preview',
    name: trimmedName.length > 0 ? trimmedName : t('builder.newHero'),
    ruleset: '5e-2014',
    species: trimmedSpecies,
    background: trimmedBackground,
    classes:
      selectedClass === null
        ? []
        : [
            {
              classId: selectedClass.id,
              level: safeLevel,
              ...(selectedSubclass === null
                ? {}
                : { subclassId: selectedSubclass.id })
            }
          ],
    experience: 0,
    abilities,
    proficiencyBonus,
    hp: { current: 1, max: 1, temp: 0 },
    speed: 30,
    initiativeBonus: dexModifier,
    savingThrowProficiencies:
      selectedClass === null ? [] : [...selectedClass.savingThrows],
    skillProficiencies: EMPTY_SKILL_PROFICIENCIES,
    features: featureEntries.map((entry) => entry.feature),
    spells: [],
    spellSlots: {},
    resources: {},
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    conditions: [],
    notes: ''
  }
  const manualEquipmentPreview = previewEquipment(
    acPreviewSheet,
    equipmentMode === 'custom' ? equipmentIdsForBuild : []
  )

  let tierPreview: StartingLoadoutPreview | null = null
  let tierPreviewError: string | null = null

  if (selectedClass !== null && equipmentMode === 'tier') {
    try {
      tierPreview = previewStartingLoadout(acPreviewSheet, {
        classId: selectedClass.id,
        tier: loadoutTier,
        background: trimmedBackground
      })
    } catch (error) {
      tierPreviewError = describeError(error, t('builder.loadoutCalcFailed'))
    }
  }

  if (tierPreviewError !== null) {
    addIssue('equipment', tierPreviewError)
  }

  const previewInventory = tierPreview?.items ?? manualEquipmentPreview.inventory
  const acWithEquipment = tierPreview?.ac ?? manualEquipmentPreview.ac
  const previewBodyArmor = previewInventory.find(
    (item) => item.equipped && isBodyArmorItem(item)
  )
  const previewShield = previewInventory.find(
    (item) => item.equipped && isShieldItem(item)
  )
  const acEquipmentHint =
    previewBodyArmor === undefined && previewShield === undefined
      ? t('builder.noArmorOrShield')
      : [
          previewBodyArmor === undefined
            ? null
            : localizedName('item', previewBodyArmor.id, previewBodyArmor.name),
          previewShield === undefined
            ? null
            : localizedName('item', previewShield.id, previewShield.name)
        ]
          .filter((name): name is string => name !== null)
          .join(' + ')

  const previewGoldCp = tierPreview?.currencyCp ?? 0
  const previewWeightLb =
    tierPreview?.audit.weightLb ??
    previewEquipmentWeight(
      equipmentMode === 'custom' ? equipmentIdsForBuild : []
    )
  const weightCapacityLb = abilities.str * 15
  const tierDefinition = LOADOUTS[loadoutTier]
  const tierRecommended =
    selectedClass !== null &&
    (isRecommendedClass(loadoutTier, selectedClass.id) ||
      (trimmedBackground.length > 0 &&
        tierDefinition.recommendedBackgrounds.includes(trimmedBackground)))

  const previewWarnings: string[] = []
  if (tierPreview !== null) {
    previewWarnings.push(...tierPreview.warnings)
  }
  if (equipmentMode === 'custom') {
    previewWarnings.push(t('builder.customNoGoldWarning'))
    if (selectedClass !== null) {
      previewWarnings.push(
        ...customLoadoutWarnings(selectedClass.id, previewInventory)
      )
    }
  }

  const tierRows = tierPreview?.rows ?? []
  const equippedRows = tierRows.filter((row) => row.equipped)
  const essentialRows = tierRows.filter((row) => row.essential)
  const backpackRows = tierRows.filter((row) => !row.equipped && !row.essential)

  const build: Omit<CharacterBuildInput, 'gender'> & { gender: Gender | '' } = {
    name: trimmedName,
    species: trimmedSpecies,
    background: trimmedBackground,
    gender,
    classes: [
      {
        classId: selectedClass?.id ?? '',
        level,
        ...(selectedSubclass === null ? {} : { subclassId: selectedSubclass.id })
      }
    ],
    abilities,
    skillChoices: orderedSkillChoices,
    ...(equipmentMode === 'tier'
      ? { loadoutTier }
      : { equipmentIds: equipmentMode === 'custom' ? equipmentIdsForBuild : [] }),
    preparedSpellIds: preparedSpellIdsForBuild
  }

  function handleClassChange(nextClassId: string): void {
    const nextClass =
      srd2014Pack.classes.find((classDef) => classDef.id === nextClassId) ?? null
    setSelectedClassId(nextClassId)
    setSelectedSubclassId('')
    setSkillChoices([])
    setPreparedSpellIds(
      nextClass === null ? [] : defaultPreparedSpellIds(nextClass, level, abilities)
    )
    setSpellLevelFilter('all')
    setStatus(null)
  }

  function handleAbilityModeChange(nextMode: AbilityMode): void {
    if (nextMode === abilityMode) return
    if (nextMode === 'point-buy') {
      setPointBuyScores({ ...standardScores })
    } else {
      setStandardScores(rankToStandardArray(pointBuyScores))
    }
    setAbilityMode(nextMode)
    setStatus(null)
  }

  function assignStandardScore(ability: Ability, score: number): void {
    setStandardScores((previous) => {
      const next = { ...previous }
      const displaced = ABILITY_ORDER.find(
        (other) => other !== ability && next[other] === score
      )
      const previousScore = next[ability]
      next[ability] = score
      if (displaced !== undefined) {
        next[displaced] = previousScore
      }
      return next
    })
    setStatus(null)
  }

  function adjustPointBuy(ability: Ability, delta: 1 | -1): void {
    setPointBuyScores((previous) => {
      const current = previous[ability]
      const target = current + delta
      if (target < 8 || target > 15) return previous
      const nextSpent =
        pointBuySpent(previous) - pointBuyCost(current) + pointBuyCost(target)
      if (nextSpent > POINT_BUY_BUDGET) return previous
      return { ...previous, [ability]: target }
    })
    setStatus(null)
  }

  function toggleSkill(skill: Skill): void {
    setSkillChoices((previous) => {
      if (previous.includes(skill)) {
        return previous.filter((entry) => entry !== skill)
      }
      if (previous.length >= requiredSkillCount) {
        return previous
      }
      return [...previous, skill]
    })
    setStatus(null)
  }

  function handleEquipmentModeChange(nextMode: EquipmentMode): void {
    setEquipmentMode(nextMode)
    if (nextMode === 'custom') {
      if (equipmentIds.length === 0 && selectedClass !== null) {
        setEquipmentIds(defaultEquipmentForClass(selectedClass.id))
      }
    } else if (nextMode === 'none') {
      setEquipmentIds([])
    }
    setStatus(null)
  }

  function chooseBodyArmor(itemId: string | null): void {
    setEquipmentIds((previous) => {
      const withoutBodyArmor = previous.filter((id) => {
        const item = findEquipment(id)
        return item === undefined || !isBodyArmorItem(item)
      })
      if (itemId === null || previous.includes(itemId)) {
        return withoutBodyArmor
      }
      return [...withoutBodyArmor, itemId]
    })
    setEquipmentMode('custom')
    setStatus(null)
  }

  function chooseShield(itemId: string | null): void {
    setEquipmentIds((previous) => {
      const withoutShield = previous.filter((id) => {
        const item = findEquipment(id)
        return item === undefined || !isShieldItem(item)
      })
      if (itemId === null || previous.includes(itemId)) {
        return withoutShield
      }
      return [...withoutShield, itemId]
    })
    setEquipmentMode('custom')
    setStatus(null)
  }

  function toggleWeapon(itemId: string): void {
    setEquipmentIds((previous) => {
      if (previous.includes(itemId)) {
        return previous.filter((id) => id !== itemId)
      }
      if (previous.length >= MAX_EQUIPMENT_IDS || equipmentLimitReached) {
        return previous
      }
      return [...previous, itemId]
    })
    setEquipmentMode('custom')
    setStatus(null)
  }

  function removeEquipmentItem(itemId: string): void {
    setEquipmentIds((previous) => previous.filter((id) => id !== itemId))
    setEquipmentMode('custom')
    setStatus(null)
  }

  function togglePreparedSpell(spellId: string): void {
    const spell = selectableSpellById.get(spellId)
    if (spell === undefined) return

    setPreparedSpellIds((previous) => {
      if (previous.includes(spellId)) {
        return previous.filter((id) => id !== spellId)
      }

      const selectedCantrips = previous.filter(
        (id) => selectableSpellById.get(id)?.level === 0
      ).length
      const selectedLeveled = previous.filter((id) => {
        const candidate = selectableSpellById.get(id)
        return candidate !== undefined && candidate.level > 0
      }).length
      const limit = spell.level === 0 ? spellLimits.cantrips : spellLimits.prepared
      const selected = spell.level === 0 ? selectedCantrips : selectedLeveled
      if (selected >= limit) {
        return previous
      }
      return [...previous, spellId]
    })
    setStatus(null)
  }

  function resetPreparedSpellsToDefault(): void {
    if (selectedClass === null) return
    setPreparedSpellIds(defaultPreparedSpellIds(selectedClass, safeLevel, abilities))
    setStatus(null)
  }

  function clearPreparedSpells(): void {
    setPreparedSpellIds([])
    setStatus(null)
  }

  function renderSpellOption(spell: Spell, atLimit: boolean): ReactElement {
    const checked = preparedSpellSet.has(spell.id)
    const disabled = busy || (!checked && atLimit)
    const meta = [
      spellLevelLabel(spell.level, t),
      spell.school.trim().length > 0 ? localizeSpellSchool(spell.school) : null,
      spell.concentration ? t('spells.concentration').toLowerCase() : null
    ]
      .filter((part): part is string => part !== null && part.length > 0)
      .join(' · ')

    return (
      <label
        key={spell.id}
        className={`builder-spell${checked ? ' is-selected' : ''}${
          disabled && !checked ? ' is-disabled' : ''
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={() => togglePreparedSpell(spell.id)}
        />
        <span className="builder-spell__text">
          <span className="builder-spell__name">{spellName(spell)}</span>
          <span className="builder-spell__meta">{meta}</span>
        </span>
      </label>
    )
  }

  function handleBackdropMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) {
      onClose?.()
    }
  }

  function handlePanelKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    // Keep global shortcuts (Ctrl+J, etc.) inside the modal's focus scope.
    event.stopPropagation()

    if (event.key === 'Escape') {
      onClose?.()
      return
    }
    if (event.key !== 'Tab') return

    const panel = panelRef.current
    if (panel === null) return

    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [href], [tabindex]:not([tabindex="-1"])'
      )
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (first === undefined || last === undefined) return

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (busy || submittingRef.current) return
    if (issues.length > 0) {
      setStatus({
        tone: 'error',
        text: t('builder.fixErrors')
      })
      return
    }
    if (onSubmit === undefined && typeof createCharacter !== 'function') {
      setStatus({
        tone: 'error',
        text: t('builder.hostMissing')
      })
      return
    }
    if (gender === '') {
      setStatus({
        tone: 'error',
        text: t('builder.genderRequired')
      })
      return
    }

    const submittedBuild: CharacterBuildInput = { ...build, gender }
    const errorBefore = useGameStore.getState().error
    submittingRef.current = true
    setBusy(true)
    setStatus({ tone: 'info', text: t('builder.creating') })

    try {
      if (onSubmit !== undefined) {
        const result = await onSubmit(submittedBuild)
        if (!mountedRef.current) return

        if (!result.ok) {
          setStatus({
            tone: 'error',
            text:
              result.message !== undefined && result.message.trim().length > 0
                ? result.message.trim()
                : t('builder.hostRejected')
          })
          return
        }

        if (onClose !== undefined) {
          onClose()
          return
        }
        setStatus({
          tone: 'success',
          text:
            result.message !== undefined && result.message.trim().length > 0
              ? result.message.trim()
              : t('builder.created', { name: submittedBuild.name })
        })
        return
      }

      if (typeof createCharacter !== 'function') {
        setStatus({
          tone: 'error',
          text: t('builder.hostMissing')
        })
        return
      }

      const created = await createCharacter(submittedBuild)
      if (!mountedRef.current) return

      if (!created) {
        const errorAfter = useGameStore.getState().error
        setStatus({
          tone: 'error',
          text:
            errorAfter !== null && errorAfter !== errorBefore
              ? errorAfter
              : t('builder.hostRejected')
        })
        return
      }

      if (onClose !== undefined) {
        onClose()
        return
      }
      setStatus({
        tone: 'success',
        text: t('builder.created', { name: submittedBuild.name })
      })
    } catch (error) {
      if (!mountedRef.current) return
      setStatus({
        tone: 'error',
        text: describeError(error, t('builder.createFailed'))
      })
    } finally {
      submittingRef.current = false
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  const subclassFeatureCount =
    selectedSubclass === null
      ? 0
      : selectedSubclass.features.filter((feature) => feature.level <= safeLevel).length

  const subclassHint =
    selectedClass === null
      ? t('builder.pickClassFirst')
      : selectedClass.subclasses.length === 0
        ? t('builder.subclassHint.noneInPack')
        : selectedSubclass === null
          ? subclassMatters
            ? t('builder.subclassHint.notSelected')
            : t('builder.subclassHint.optionalEarly')
          : subclassFirstLevel !== null && safeLevel < subclassFirstLevel
            ? t('builder.subclassHint.featuresFromLevel', { level: subclassFirstLevel })
            : t(
                countedKey(
                  'builder.subclassHint.featureCount',
                  subclassFeatureCount,
                  locale
                ),
                { count: subclassFeatureCount }
              )

  const content = (
    <section
      className={`character-builder${isModal ? '' : ' character-builder--inline'}`}
      role={isModal ? 'dialog' : 'region'}
      aria-modal={isModal ? true : undefined}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      ref={panelRef}
      onKeyDown={isModal ? handlePanelKeyDown : undefined}
    >
      <header className="character-builder__header">
        <div className="character-builder__heading">
          <p className="eyebrow">{t('builder.eyebrow')}</p>
          <h2 className="character-builder__title" id={titleId}>
            {t('builder.title')}
          </h2>
          <p className="character-builder__subtitle" id={descriptionId}>
            {t('builder.subtitle')}
          </p>
        </div>
        {onClose !== undefined ? (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('action.closeBuilder')}
            title={`${t('action.close')} (Esc)`}
            onClick={onClose}
          >
            ×
          </button>
        ) : null}
      </header>

      <form
        className="character-builder__form"
        onSubmit={(event) => {
          void handleSubmit(event)
        }}
        aria-busy={busy}
      >
        <div className="character-builder__body">
          <div className="character-builder__form-stack">
            {issues.length > 0 ? (
              <div className="builder-errors" id={summaryId} role="alert" aria-live="polite">
                <p className="builder-errors__title">{t('builder.formErrors')}</p>
                <ul className="builder-errors__list">
                  {issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <fieldset className="builder-group" disabled={busy}>
              <legend className="builder-group__legend">{t('builder.sectionMain')}</legend>
              <div className="builder-grid">
                <div className="field field--full">
                  <label className="field__label" htmlFor={nameId}>
                    {t('builder.name')}
                  </label>
                  <input
                    ref={nameRef}
                    id={nameId}
                    className="input"
                    type="text"
                    value={name}
                    maxLength={200}
                    autoComplete="off"
                    placeholder={t('builder.namePlaceholder')}
                    aria-invalid={fieldErrors.name !== undefined ? true : undefined}
                    aria-describedby={fieldErrors.name !== undefined ? nameErrorId : nameHintId}
                    onChange={(event) => {
                      setName(event.target.value)
                      setStatus(null)
                    }}
                  />
                  {fieldErrors.name !== undefined ? (
                    <p className="field__error" id={nameErrorId}>
                      {fieldErrors.name}
                    </p>
                  ) : (
                    <p className="field__hint" id={nameHintId}>
                      {t('builder.nameHint')}
                    </p>
                  )}
                </div>

                <div className="field">
                  <label className="field__label" htmlFor={speciesId}>
                    {t('builder.species')}
                  </label>
                  <select
                    id={speciesId}
                    className="select"
                    value={species}
                    aria-invalid={fieldErrors.species !== undefined ? true : undefined}
                    onChange={(event) => {
                      setSpecies(event.target.value)
                      setStatus(null)
                    }}
                  >
                    {SPECIES_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {t(option.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor={backgroundId}>
                    {t('builder.background')}
                  </label>
                  <select
                    id={backgroundId}
                    className="select"
                    value={background}
                    aria-invalid={fieldErrors.background !== undefined ? true : undefined}
                    onChange={(event) => {
                      setBackground(event.target.value)
                      setStatus(null)
                    }}
                  >
                    {BACKGROUND_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {t(option.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field field--full">
                  <span className="field__label" id={genderLabelId}>
                    {t('gender.label')}
                  </span>
                  <div
                    id={genderGroupId}
                    className="builder-gender"
                    role="radiogroup"
                    aria-labelledby={genderLabelId}
                    aria-required="true"
                    aria-invalid={fieldErrors.gender !== undefined ? true : undefined}
                    aria-describedby={
                      fieldErrors.gender !== undefined ? genderErrorId : genderHintId
                    }
                  >
                    {(['male', 'female'] as const).map((value) => (
                      <label
                        key={value}
                        className={`builder-gender-option${
                          gender === value ? ' is-selected' : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${idBase}-gender`}
                          value={value}
                          checked={gender === value}
                          required
                          onChange={() => {
                            setGender(value)
                            setStatus(null)
                          }}
                        />
                        <span className="builder-gender-option__label">
                          {t(value === 'male' ? 'gender.male' : 'gender.female')}
                        </span>
                      </label>
                    ))}
                  </div>
                  {fieldErrors.gender !== undefined ? (
                    <p className="field__error" id={genderErrorId}>
                      {fieldErrors.gender}
                    </p>
                  ) : (
                    <p className="field__hint" id={genderHintId}>
                      {t('builder.genderHint')}
                    </p>
                  )}
                </div>

                <div className="builder-grid builder-grid--class field--full">
                  <div className="field">
                    <label className="field__label" htmlFor={classId}>
                      {t('builder.class')}
                    </label>
                    <select
                      id={classId}
                      className="select"
                      value={selectedClassId}
                      aria-invalid={fieldErrors.class !== undefined ? true : undefined}
                      aria-describedby={
                        fieldErrors.class !== undefined ? classErrorId : classHintId
                      }
                      onChange={(event) => handleClassChange(event.target.value)}
                    >
                      <option value="">{t('builder.classPlaceholder')}</option>
                      {SORTED_CLASSES.map((classDef) => (
                        <option key={classDef.id} value={classDef.id}>
                          {classLabel(classDef)}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.class !== undefined ? (
                      <p className="field__error" id={classErrorId}>
                        {fieldErrors.class}
                      </p>
                    ) : (
                      <p className="field__hint" id={classHintId}>
                        {classHint ?? t('builder.classHint.default')}
                      </p>
                    )}
                  </div>

                  <div className="field">
                    <label className="field__label" htmlFor={levelId}>
                      {t('builder.level')}
                    </label>
                    <select
                      id={levelId}
                      className="select"
                      value={level}
                      aria-invalid={fieldErrors.level !== undefined ? true : undefined}
                      aria-describedby={
                        fieldErrors.level !== undefined ? levelErrorId : levelHintId
                      }
                      onChange={(event) => {
                        setLevel(Number(event.target.value))
                        setStatus(null)
                      }}
                    >
                      {Array.from({ length: 20 }, (_, index) => index + 1).map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.level !== undefined ? (
                      <p className="field__error" id={levelErrorId}>
                        {fieldErrors.level}
                      </p>
                    ) : (
                      <p className="field__hint" id={levelHintId}>
                        {t('builder.proficiencyHint', {
                          bonus: formatSigned(proficiencyBonus)
                        })}
                      </p>
                    )}
                  </div>
                </div>

                <div className="field field--full">
                  <label className="field__label" htmlFor={subclassId}>
                    {t('builder.subclass')}
                  </label>
                  <select
                    id={subclassId}
                    className="select"
                    value={selectedSubclassId}
                    disabled={
                      selectedClass === null || selectedClass.subclasses.length === 0
                    }
                    aria-invalid={fieldErrors.subclass !== undefined ? true : undefined}
                    aria-describedby={
                      fieldErrors.subclass !== undefined ? subclassErrorId : subclassHintId
                    }
                    onChange={(event) => {
                      setSelectedSubclassId(event.target.value)
                      setStatus(null)
                    }}
                  >
                    <option value="">
                      {selectedClass === null
                        ? t('builder.subclassPlaceholder.pickClass')
                        : selectedClass.subclasses.length === 0
                          ? t('builder.subclassPlaceholder.noneAvailable')
                          : t('classes.noSubclass')}
                    </option>
                    {selectedClass?.subclasses.map((subclass) => (
                      <option key={subclass.id} value={subclass.id}>
                        {subclassLabel(subclass)}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.subclass !== undefined ? (
                    <p className="field__error" id={subclassErrorId}>
                      {fieldErrors.subclass}
                    </p>
                  ) : (
                    <p
                      className={`field__hint${
                        selectedSubclass === null &&
                        selectedClass !== null &&
                        selectedClass.subclasses.length > 0 &&
                        subclassMatters
                          ? ' builder-hint--warning'
                          : ''
                      }`}
                      id={subclassHintId}
                    >
                      {subclassHint}
                    </p>
                  )}
                </div>
              </div>
            </fieldset>

            <fieldset
              className="builder-group"
              disabled={busy}
              aria-describedby={fieldErrors.abilities !== undefined ? abilitiesErrorId : undefined}
            >
              <legend className="builder-group__legend">{t('builder.abilities')}</legend>
              <div className="builder-mode-row">
                <div
                  className="segmented"
                  role="group"
                  aria-label={t('builder.abilityMode')}
                >
                  <button
                    type="button"
                    className="segmented__btn"
                    aria-pressed={abilityMode === 'standard-array'}
                    onClick={() => handleAbilityModeChange('standard-array')}
                  >
                    {t('builder.standardArray')}
                  </button>
                  <button
                    type="button"
                    className="segmented__btn"
                    aria-pressed={abilityMode === 'point-buy'}
                    onClick={() => handleAbilityModeChange('point-buy')}
                  >
                    {t('builder.pointBuy')}
                  </button>
                </div>
                <span className="builder-mode-row__note">
                  {abilityMode === 'standard-array'
                    ? '15, 14, 13, 12, 10, 8'
                    : t('builder.pointBuyNote', { budget: POINT_BUY_BUDGET })}
                </span>
              </div>
              <p className="field__hint builder-hint-block">
                {t('builder.abilitiesFinalHint')}
              </p>

              {abilityMode === 'standard-array' ? (
                <>
                  <p className="field__hint builder-hint-block">
                    {t('builder.standardArraySwapHint')}
                  </p>
                  <div className="builder-abilities">
                    {ABILITY_ORDER.map((ability) => {
                      const controlId = `${idBase}-standard-${ability}`
                      return (
                        <div className="builder-ability" key={ability}>
                          <label className="builder-ability__label" htmlFor={controlId}>
                            <span>{t(ABILITY_NAME_KEYS[ability])}</span>
                            <span className="builder-ability__mod">
                              {formatSigned(abilityModifier(standardScores[ability]))}
                            </span>
                          </label>
                          <select
                            id={controlId}
                            className="select builder-ability__select"
                            value={standardScores[ability]}
                            onChange={(event) =>
                              assignStandardScore(ability, Number(event.target.value))
                            }
                          >
                            {STANDARD_ARRAY.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </div>
                      )
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="builder-points" aria-live="polite">
                    <span>
                      {t('builder.pointsLeft')} <strong>{pointBuyRemaining}</strong>{' '}
                      {t('builder.pointsLeftOf')} {POINT_BUY_BUDGET}
                    </span>
                    <span className="badge">
                      {t('builder.pointsSpent', { spent: pointBuySpent(pointBuyScores) })}
                    </span>
                  </div>
                  <div className="builder-abilities">
                    {ABILITY_ORDER.map((ability) => {
                      const score = pointBuyScores[ability]
                      const increaseCost =
                        score < 15 ? pointBuyCost(score + 1) - pointBuyCost(score) : 0
                      const canDecrease = score > 8
                      const canIncrease =
                        score < 15 && increaseCost <= pointBuyRemaining
                      return (
                        <div className="builder-ability" key={ability}>
                          <div className="builder-ability__head">
                            <span className="builder-ability__label">
                              {t(ABILITY_NAME_KEYS[ability])}
                            </span>
                            <span className="builder-ability__score">{score}</span>
                            <span className="builder-ability__mod">
                              {formatSigned(abilityModifier(score))}
                            </span>
                          </div>
                          <div
                            className="builder-stepper"
                            role="group"
                            aria-label={t('builder.abilityStepper', {
                              ability: t(ABILITY_NAME_KEYS[ability]),
                              score
                            })}
                          >
                            <button
                              type="button"
                              className="builder-stepper__btn"
                              aria-label={t('builder.decreaseAbility', {
                                ability: t(ABILITY_NAME_KEYS[ability])
                              })}
                              disabled={!canDecrease || busy}
                              onClick={() => adjustPointBuy(ability, -1)}
                            >
                              −
                            </button>
                            <span className="builder-stepper__cost">
                              {t('builder.pointCost', { cost: pointBuyCost(score) })}
                            </span>
                            <button
                              type="button"
                              className="builder-stepper__btn"
                              aria-label={t('builder.increaseAbility', {
                                ability: t(ABILITY_NAME_KEYS[ability])
                              })}
                              disabled={!canIncrease || busy}
                              onClick={() => adjustPointBuy(ability, 1)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}

              {fieldErrors.abilities !== undefined ? (
                <p className="field__error" id={abilitiesErrorId}>
                  {fieldErrors.abilities}
                </p>
              ) : null}
            </fieldset>

            <fieldset
              className="builder-group"
              disabled={busy || selectedClass === null}
              aria-describedby={
                fieldErrors.skills !== undefined ? skillsErrorId : skillsHintId
              }
            >
              <legend className="builder-group__legend">{t('builder.skills')}</legend>
              {selectedClass === null ? (
                <p className="field__hint" id={skillsHintId}>
                  {t('builder.pickClassFirst')}
                </p>
              ) : requiredSkillCount === 0 ? (
                <p className="field__hint" id={skillsHintId}>
                  {t('builder.skillsNoneOffered')}
                </p>
              ) : availableSkills.length === 0 ? (
                <p className="field__hint field__hint--bad" id={skillsHintId}>
                  {t('builder.skillsNoList')}
                </p>
              ) : (
                <>
                  <div className="builder-skills-head">
                    <p className="field__hint" id={skillsHintId}>
                      {t(
                        countedKey('builder.skillsHint', requiredSkillCount, locale),
                        { count: requiredSkillCount }
                      )}
                    </p>
                    <span
                      className={
                        skillChoices.length === requiredSkillCount
                          ? 'badge badge--success'
                          : 'badge'
                      }
                    >
                      {skillChoices.length}/{requiredSkillCount}
                    </span>
                  </div>
                  <div
                    className="builder-skills"
                    role="group"
                    aria-label={t('builder.classSkills')}
                  >
                    {availableSkills.map((skill) => {
                      const checked = skillChoices.includes(skill)
                      const atLimit = skillChoices.length >= requiredSkillCount
                      const disabled = busy || (!checked && atLimit)
                      return (
                        <label
                          key={skill}
                          className={`builder-skill${checked ? ' is-selected' : ''}${
                            disabled && !checked ? ' is-disabled' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleSkill(skill)}
                          />
                          <span className="builder-skill__text">
                            <span className="builder-skill__name">
                              {t(SKILL_KEYS[skill])}
                            </span>
                            <span className="builder-skill__meta">
                              {t(ABILITY_LABEL_KEYS[SKILL_ABILITY[skill]])}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </>
              )}
              {fieldErrors.skills !== undefined ? (
                <p className="field__error" id={skillsErrorId}>
                  {fieldErrors.skills}
                </p>
              ) : null}
            </fieldset>

            <fieldset
              className="builder-group"
              disabled={busy || selectedClass === null}
              aria-describedby={
                fieldErrors.equipment !== undefined
                  ? equipmentErrorId
                  : selectedClass === null
                    ? undefined
                    : equipmentModeHintId
              }
            >
              <legend className="builder-group__legend">{t('builder.equipment')}</legend>
              {selectedClass === null ? (
                <p className="field__hint" id={equipmentHintId}>
                  {t('builder.equipmentPickClass')}
                </p>
              ) : (
                <>
                  <div className="builder-mode-row">
                    <div
                      className="segmented"
                      role="group"
                      aria-label={t('builder.equipmentModeLabel')}
                    >
                      <button
                        type="button"
                        className="segmented__btn"
                        aria-pressed={equipmentMode === 'tier'}
                        onClick={() => handleEquipmentModeChange('tier')}
                      >
                        {t('builder.equipmentMode.tier')}
                      </button>
                      <button
                        type="button"
                        className="segmented__btn"
                        aria-pressed={equipmentMode === 'custom'}
                        onClick={() => handleEquipmentModeChange('custom')}
                      >
                        {t('builder.equipmentMode.custom')}
                      </button>
                      <button
                        type="button"
                        className="segmented__btn"
                        aria-pressed={equipmentMode === 'none'}
                        onClick={() => handleEquipmentModeChange('none')}
                      >
                        {t('builder.equipmentMode.none')}
                      </button>
                    </div>
                    <span className="builder-mode-row__note" id={equipmentModeHintId}>
                      {equipmentMode === 'tier'
                        ? t('builder.equipmentMode.tierNote')
                        : equipmentMode === 'custom'
                          ? t('builder.equipmentMode.customNote')
                          : t('builder.equipmentMode.noneNote')}
                    </span>
                  </div>

                  {equipmentMode === 'tier' ? (
                    <>
                      <fieldset className="builder-loadout" disabled={busy}>
                        <legend className="builder-loadout__legend">
                          {t('builder.loadoutWealth')}
                        </legend>
                        <div
                          className="builder-loadout-cards"
                          role="radiogroup"
                          aria-label={t('builder.loadoutWealth')}
                        >
                          {LOADOUT_TIERS.map((tierId) => {
                            const definition = LOADOUTS[tierId]
                            const checked = loadoutTier === tierId
                            const recommended =
                              isRecommendedClass(tierId, selectedClass.id) ||
                              (trimmedBackground.length > 0 &&
                                definition.recommendedBackgrounds.includes(
                                  trimmedBackground
                                ))
                            const descriptionId = `${idBase}-loadout-${tierId}-description`
                            const goldId = `${idBase}-loadout-${tierId}-gold`
                            return (
                              <label
                                key={tierId}
                                className={`builder-loadout-card${
                                  checked ? ' is-selected' : ''
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`${idBase}-loadout-tier`}
                                  value={tierId}
                                  checked={checked}
                                  disabled={busy}
                                  aria-describedby={`${descriptionId} ${goldId}`}
                                  onChange={() => {
                                    setLoadoutTier(tierId)
                                    setStatus(null)
                                  }}
                                />
                                <span className="builder-loadout-card__body">
                                  <span className="builder-loadout-card__head">
                                    <span className="builder-loadout-card__name">
                                      {definition.label}
                                    </span>
                                    <span
                                      className="builder-loadout-card__gold"
                                      id={goldId}
                                      aria-label={t(
                                        countedKey(
                                          'builder.goldCoins',
                                          definition.currencyCp / 100,
                                          locale
                                        ),
                                        { count: definition.currencyCp / 100 }
                                      )}
                                    >
                                      {formatCurrencyCp(definition.currencyCp, t)}
                                    </span>
                                  </span>
                                  <span
                                    className="builder-loadout-card__summary"
                                    id={descriptionId}
                                  >
                                    {definition.summary}
                                  </span>
                                  <span className="builder-loadout-card__badges">
                                    <span
                                      className={
                                        tierId === 'pauper'
                                          ? 'badge badge--warning'
                                          : tierId === 'lord'
                                            ? 'badge badge--success'
                                            : 'badge'
                                      }
                                    >
                                      {t(LOADOUT_DIFFICULTY_KEYS[definition.difficulty])}
                                    </span>
                                    {tierId === 'adventurer' ? (
                                      <span className="badge">
                                        {t('builder.defaultTier')}
                                      </span>
                                    ) : null}
                                    {recommended ? (
                                      <span className="badge badge--success">
                                        {t('builder.recommended')}
                                      </span>
                                    ) : null}
                                    {checked ? (
                                      <span className="builder-loadout-card__selected">
                                        {t('common.selected')}
                                      </span>
                                    ) : null}
                                  </span>
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      </fieldset>

                      {tierPreview !== null ? (
                        <>
                          <div className="builder-loadout-summary" aria-live="polite">
                            <strong>{tierDefinition.label}</strong>
                            <span>
                              {t(
                                countedKey(
                                  'builder.positionCount',
                                  tierPreview.rows.length,
                                  locale
                                ),
                                { count: tierPreview.rows.length }
                              )}
                            </span>
                            <span
                              aria-label={t(
                                countedKey(
                                  'builder.goldCoins',
                                  tierPreview.currency.gp,
                                  locale
                                ),
                                { count: tierPreview.currency.gp }
                              )}
                            >
                              {formatCurrency(tierPreview.currency, t)}
                            </span>
                            <span>{t('builder.acValue', { ac: tierPreview.ac })}</span>
                            <span>
                              {formatWeight(tierPreview.audit.weightLb)} /{' '}
                              {weightCapacityLb} lb
                            </span>
                          </div>
                          <p className="field__hint" id={equipmentHintId}>
                            {t('builder.acEquipmentHint', {
                              equipment: acEquipmentHint,
                              strength: abilities.str
                            })}
                          </p>
                          {previewWarnings.length > 0 ? (
                            <ul
                              className="builder-warnings"
                              role="status"
                              aria-live="polite"
                            >
                              {previewWarnings.map((warning) => (
                                <li key={warning}>{warning}</li>
                              ))}
                            </ul>
                          ) : null}
                          <div className="builder-loadout-groups">
                            {equippedRows.length > 0 ? (
                              <div className="builder-equipment-group">
                                <p className="builder-equipment-group__title">
                                  <span>{t('builder.worn')}</span>
                                  <span className="builder-equipment-group__count">
                                    {equippedRows.length}
                                  </span>
                                </p>
                                <ul className="builder-loadout-list">
                                  {equippedRows.map((row) => {
                                    const item = tierPreview?.items.find(
                                      (candidate) => candidate.id === row.itemId
                                    )
                                    const meta =
                                      item !== undefined && isShieldItem(item)
                                        ? t('builder.armorKind.shield')
                                        : item !== undefined &&
                                            isWeaponItem(item) &&
                                            booleanProperty(item, 'twoHanded')
                                          ? t('builder.weaponMeta.twoHanded')
                                          : ''
                                    return (
                                      <li key={row.itemId} data-meta={meta || undefined}>
                                        {localizedName('item', row.itemId, row.name)}
                                        {row.quantity > 1 ? ` ×${row.quantity}` : ''}
                                      </li>
                                    )
                                  })}
                                </ul>
                              </div>
                            ) : null}
                            {backpackRows.length > 0 ? (
                              <div className="builder-equipment-group">
                                <p className="builder-equipment-group__title">
                                  <span>{t('builder.inBackpack')}</span>
                                  <span className="builder-equipment-group__count">
                                    {backpackRows.length}
                                  </span>
                                </p>
                                <ul className="builder-loadout-list">
                                  {backpackRows.map((row) => (
                                    <li key={row.itemId}>
                                      {localizedName('item', row.itemId, row.name)}
                                      {row.quantity > 1 ? ` ×${row.quantity}` : ''}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            {essentialRows.length > 0 ? (
                              <div className="builder-equipment-group">
                                <p className="builder-equipment-group__title">
                                  <span>{t('builder.classEssentials')}</span>
                                  <span className="builder-equipment-group__count">
                                    {t('builder.notForSale')}
                                  </span>
                                </p>
                                <ul className="builder-loadout-list builder-loadout-list--essential">
                                  {essentialRows.map((row) => (
                                    <li key={row.itemId}>{localizedName('item', row.itemId, row.name)}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                          </div>
                        </>
                      ) : null}
                    </>
                  ) : equipmentMode === 'custom' ? (
                    <>
                      <div className="builder-equipment-head">
                        <p className="field__hint" id={equipmentHintId}>
                          {t('builder.customAcHint')}
                        </p>
                        <span
                          className="builder-equipment-ac"
                          title={t('builder.acEquipmentTitle')}
                          aria-live="polite"
                        >
                          {t('builder.acWithEquipment')}{' '}
                          <strong>{acWithEquipment}</strong>
                        </span>
                      </div>

                      <div className="builder-equipment-groups">
                    <div className="builder-equipment-group">
                      <p className="builder-equipment-group__title" id={bodyArmorGroupId}>
                        <span>{t('builder.armorGroup')}</span>
                        <span className="builder-equipment-group__count">
                          {selectedBodyArmor === undefined
                            ? t('builder.noArmorCount')
                            : localizedName(
                                'item',
                                selectedBodyArmor.id,
                                selectedBodyArmor.name
                              )}
                        </span>
                      </p>
                      <div
                        className="builder-equipment-grid"
                        role="radiogroup"
                        aria-labelledby={bodyArmorGroupId}
                      >
                        <label
                          className={`builder-equipment-option${
                            selectedBodyArmor === undefined ? ' is-selected' : ''
                          }`}
                        >
                          <input
                            type="radio"
                            name={`${idBase}-body-armor`}
                            checked={selectedBodyArmor === undefined}
                            onChange={() => chooseBodyArmor(null)}
                          />
                          <span className="builder-equipment-option__text">
                            <span className="builder-equipment-option__name">
                              {t('builder.noArmorLabel')}
                            </span>
                            <span className="builder-equipment-option__meta">
                              {t('builder.noArmorMeta')}
                            </span>
                          </span>
                        </label>
                        {BODY_ARMOR_OPTIONS.map((item) => {
                          const checked = selectedBodyArmor?.id === item.id
                          return (
                            <label
                              key={item.id}
                              className={`builder-equipment-option${
                                checked ? ' is-selected' : ''
                              }`}
                            >
                              <input
                                type="radio"
                                name={`${idBase}-body-armor`}
                                checked={checked}
                                onChange={() => chooseBodyArmor(item.id)}
                              />
                              <span className="builder-equipment-option__text">
                                <span className="builder-equipment-option__name">
                                  {itemLabel(item)}
                                </span>
                                <span className="builder-equipment-option__meta">
                                  {armorOptionMeta(item, t)}
                                </span>
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </div>

                    {SHIELD_OPTIONS.length > 0 ? (
                      <div className="builder-equipment-group">
                        <p className="builder-equipment-group__title" id={shieldGroupId}>
                          <span>{t('builder.shieldGroup')}</span>
                          <span className="builder-equipment-group__count">
                            {selectedShield === undefined
                              ? t('builder.noShieldCount')
                              : localizedName(
                                  'item',
                                  selectedShield.id,
                                  selectedShield.name
                                )}
                          </span>
                        </p>
                        <div
                          className="builder-equipment-grid"
                          role="radiogroup"
                          aria-labelledby={shieldGroupId}
                        >
                          <label
                            className={`builder-equipment-option${
                              selectedShield === undefined ? ' is-selected' : ''
                            }`}
                          >
                            <input
                              type="radio"
                              name={`${idBase}-shield`}
                              checked={selectedShield === undefined}
                              onChange={() => chooseShield(null)}
                            />
                            <span className="builder-equipment-option__text">
                              <span className="builder-equipment-option__name">
                                {t('builder.noShieldLabel')}
                              </span>
                            </span>
                          </label>
                          {SHIELD_OPTIONS.map((item) => {
                            const checked = selectedShield?.id === item.id
                            return (
                              <label
                                key={item.id}
                                className={`builder-equipment-option${
                                  checked ? ' is-selected' : ''
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`${idBase}-shield`}
                                  checked={checked}
                                  onChange={() => chooseShield(item.id)}
                                />
                                <span className="builder-equipment-option__text">
                                  <span className="builder-equipment-option__name">
                                    {itemLabel(item)}
                                  </span>
                                  <span className="builder-equipment-option__meta">
                                    {armorOptionMeta(item, t)}
                                  </span>
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    ) : null}

                    <div className="builder-equipment-group">
                      <p className="builder-equipment-group__title" id={weaponGroupId}>
                        <span>{t('builder.weaponGroup')}</span>
                        <span className="builder-equipment-group__count">
                          {t('builder.weaponsSelected', {
                            count: selectedWeaponItems.length
                          })}
                        </span>
                      </p>
                      <div
                        className="builder-equipment-grid builder-equipment-grid--scroll"
                        role="group"
                        aria-labelledby={weaponGroupId}
                      >
                        {WEAPON_OPTIONS.map((item) => {
                          const checked = selectedWeaponItems.some(
                            (weapon) => weapon.id === item.id
                          )
                          const disabled =
                            busy || (!checked && equipmentLimitReached)
                          return (
                            <label
                              key={item.id}
                              className={`builder-equipment-option${
                                checked ? ' is-selected' : ''
                              }${disabled && !checked ? ' is-disabled' : ''}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() => toggleWeapon(item.id)}
                              />
                              <span className="builder-equipment-option__text">
                                <span className="builder-equipment-option__name">
                                  {itemLabel(item)}
                                </span>
                                <span className="builder-equipment-option__meta">
                                  {weaponOptionMeta(item, t)}
                                </span>
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="builder-selected" aria-live="polite">
                    <div className="builder-selected__head">
                      <p className="builder-selected__title">
                        {t('builder.selectedCount', {
                          selected: selectedEquipmentItems.length,
                          max: MAX_EQUIPMENT_IDS
                        })}
                      </p>
                      {selectedEquipmentItems.length > 0 ? (
                        <button
                          type="button"
                          className="builder-text-btn"
                          onClick={() => handleEquipmentModeChange('none')}
                        >
                          {t('builder.clearAll')}
                        </button>
                      ) : null}
                    </div>
                    {selectedEquipmentItems.length === 0 ? (
                      <p className="field__hint">{t('builder.nothingSelected')}</p>
                    ) : (
                      <ul className="builder-selected-list">
                        {selectedEquipmentItems.map((item) => (
                          <li className="builder-selected-chip" key={item.id}>
                            <span>{itemLabel(item)}</span>
                            <button
                              type="button"
                              className="builder-selected-chip__remove"
                              aria-label={t('builder.removeItem', { name: itemLabel(item) })}
                              title={t('builder.removeItem', { name: itemLabel(item) })}
                              onClick={() => removeEquipmentItem(item.id)}
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                      {previewWarnings.length > 0 ? (
                        <ul
                          className="builder-warnings"
                          role="status"
                          aria-live="polite"
                        >
                          {previewWarnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <p className="field__hint" id={equipmentHintId}>
                        {t('builder.noEquipmentHint')}
                      </p>
                      <span
                        className="builder-equipment-ac"
                        title={t('builder.acNoEquipmentTitle')}
                        aria-live="polite"
                      >
                        {t('builder.acWithEquipment')}{' '}
                        <strong>{acWithEquipment}</strong>
                      </span>
                    </>
                  )}

                  {fieldErrors.equipment !== undefined ? (
                    <p className="field__error" id={equipmentErrorId}>
                      {fieldErrors.equipment}
                    </p>
                  ) : null}
                </>
              )}
            </fieldset>

            {hasSpellcasting && selectedClass !== null ? (
              <fieldset
                className="builder-group"
                disabled={busy}
                aria-describedby={
                  fieldErrors.spells !== undefined ? spellsErrorId : spellsHintId
                }
              >
                <legend className="builder-group__legend">{t('builder.spells')}</legend>
                <div className="builder-spells-head">
                  <p className="field__hint" id={spellsHintId}>
                    {t(
                      maxSpellLevel > 0
                        ? 'builder.spellcastingHint.max'
                        : 'builder.spellcastingHint.base',
                      {
                        ability: t(ABILITY_LABEL_KEYS[spellcasting.ability]),
                        modifier: formatSigned(castingAbilityModifier),
                        cantrips: spellLimits.cantrips,
                        prepared: spellLimits.prepared,
                        level: maxSpellLevel
                      }
                    )}
                  </p>
                  <div className="builder-spell-actions">
                    <button
                      type="button"
                      className="builder-text-btn"
                      onClick={resetPreparedSpellsToDefault}
                      disabled={
                        busy || spellLimits.cantrips + spellLimits.prepared === 0
                      }
                    >
                      {t('builder.selectWithinLimit')}
                    </button>
                    <button
                      type="button"
                      className="builder-text-btn"
                      onClick={clearPreparedSpells}
                      disabled={busy || preparedSpellIds.length === 0}
                    >
                      {t('builder.clearAllSpells')}
                    </button>
                  </div>
                </div>

                <div className="builder-spell-limits">
                  <span
                    className={
                      spellLimits.cantrips > 0 &&
                      selectedCantripCount === spellLimits.cantrips
                        ? 'badge badge--success'
                        : 'badge'
                    }
                  >
                    {t('builder.cantripLimit', {
                      selected: selectedCantripCount,
                      limit: spellLimits.cantrips
                    })}
                  </span>
                  <span
                    className={
                      spellLimits.prepared > 0 &&
                      selectedLeveledCount === spellLimits.prepared
                        ? 'badge badge--success'
                        : 'badge'
                    }
                  >
                    {t('builder.leveledLimit', {
                      selected: selectedLeveledCount,
                      limit: spellLimits.prepared
                    })}
                  </span>
                </div>

                <div className="builder-spell-filter">
                  <label className="field__label" htmlFor={spellsFilterId}>
                    {t('builder.levelFilter')}
                  </label>
                  <select
                    id={spellsFilterId}
                    className="select"
                    value={String(spellLevelFilter)}
                    disabled={selectableSpells.length === 0}
                    onChange={(event) => {
                      const value = event.target.value
                      setSpellLevelFilter(value === 'all' ? 'all' : Number(value))
                    }}
                  >
                    <option value="all">
                      {t('spells.allLevels', { count: selectableSpells.length })}
                    </option>
                    {availableSpellLevels.map((availableLevel) => (
                      <option key={availableLevel} value={availableLevel}>
                        {t('builder.levelOption', {
                          level:
                            availableLevel === 0
                              ? t('sheet.cantrips')
                              : spellLevelLabel(availableLevel, t),
                          count: spellCountByLevel.get(availableLevel) ?? 0
                        })}
                      </option>
                    ))}
                  </select>
                </div>

                {selectableSpells.length === 0 ? (
                  <p className="field__hint">
                    {classSpells.length === 0
                      ? t('builder.noClassSpells')
                      : t('builder.spellsUnavailableAtLevel', { level: safeLevel })}
                  </p>
                ) : spellLimits.cantrips + spellLimits.prepared === 0 ? (
                  <p className="field__hint">
                    {t('builder.noSpellsAtLevel', { level: safeLevel })}
                  </p>
                ) : (
                  <>
                    {visibleCantripSpells.length > 0 ? (
                      <div className="builder-spell-group">
                        <div className="builder-spell-group__head">
                          <p className="builder-spell-group__title">{t('sheet.cantrips')}</p>
                          <span
                            className={
                              spellLimits.cantrips > 0 &&
                              selectedCantripCount === spellLimits.cantrips
                                ? 'badge badge--success'
                                : 'badge'
                            }
                          >
                            {selectedCantripCount}/{spellLimits.cantrips}
                          </span>
                        </div>
                        <div className="builder-spells" role="group" aria-label={t('sheet.cantrips')}>
                          {visibleCantripSpells.map((spell) =>
                            renderSpellOption(
                              spell,
                              selectedCantripCount >= spellLimits.cantrips
                            )
                          )}
                        </div>
                      </div>
                    ) : null}

                    {visibleLeveledSpells.length > 0 ? (
                      <div className="builder-spell-group">
                        <div className="builder-spell-group__head">
                          <p className="builder-spell-group__title">
                            {t('builder.leveledSpells')}
                          </p>
                          <span
                            className={
                              spellLimits.prepared > 0 &&
                              selectedLeveledCount === spellLimits.prepared
                                ? 'badge badge--success'
                                : 'badge'
                            }
                          >
                            {selectedLeveledCount}/{spellLimits.prepared}
                          </span>
                        </div>
                        <div
                          className="builder-spells builder-spells--scroll"
                          role="group"
                          aria-label={t('builder.leveledSpells')}
                        >
                          {visibleLeveledSpells.map((spell) =>
                            renderSpellOption(
                              spell,
                              selectedLeveledCount >= spellLimits.prepared
                            )
                          )}
                        </div>
                      </div>
                    ) : null}

                    {filteredSpells.length === 0 ? (
                      <p className="field__hint">
                        {t('builder.noSpellsForFilter')}
                      </p>
                    ) : null}
                  </>
                )}

                {fieldErrors.spells !== undefined ? (
                  <p className="field__error" id={spellsErrorId}>
                    {fieldErrors.spells}
                  </p>
                ) : null}
              </fieldset>
            ) : null}
          </div>

          <aside className="builder-preview" aria-labelledby={previewTitleId}>
            <div className="builder-preview__head">
              <p className="eyebrow">{t('builder.preview')}</p>
              <h3 className="builder-preview__title" id={previewTitleId}>
                {trimmedName.length > 0 ? trimmedName : t('builder.newHero')}
              </h3>
              <p className="builder-preview__identity">
                {selectedClass === null
                  ? t('builder.noClassSelected')
                  : `${classLabel(selectedClass)} ${safeLevel}${
                      selectedSubclass === null ? '' : ` · ${subclassLabel(selectedSubclass)}`
                    }`}
                {' · '}
                {speciesLabel(species, t)}
                {' · '}
                {backgroundLabel(background, t)}
              </p>
            </div>

            {selectedClass === null ? (
              <p className="builder-preview__empty">
                {t('builder.previewEmpty')}
              </p>
            ) : (
              <>
                <div className="builder-stats">
                  <div className="builder-stat">
                    <span className="builder-stat__label">{t('common.hp')}</span>
                    <strong>{hpEstimate ?? '—'}</strong>
                    <span className="builder-stat__hint">{t('builder.hpHint')}</span>
                  </div>
                  <div className="builder-stat">
                    <span className="builder-stat__label">
                      {t('sheet.ac')} {t('sheet.acWithEquipment')}
                    </span>
                    <strong>{acWithEquipment}</strong>
                    <span className="builder-stat__hint">{acEquipmentHint}</span>
                  </div>
                  <div className="builder-stat">
                    <span className="builder-stat__label">{t('stats.proficiency')}</span>
                    <strong>{formatSigned(proficiencyBonus)}</strong>
                    <span className="builder-stat__hint">
                      {t('common.level')} {safeLevel}
                    </span>
                  </div>
                  <div className="builder-stat">
                    <span className="builder-stat__label">{t('common.spells')}</span>
                    <strong>{selectedPreparedSpells.length}</strong>
                    <span className="builder-stat__hint">
                      {!hasSpellcasting
                        ? t('builder.spellsNone')
                        : selectableSpells.length === 0
                          ? t('builder.spellsNotYet')
                          : t('builder.spellsBreakdown', {
                              cantrips: selectedCantripCount,
                              cantripLimit: spellLimits.cantrips,
                              spells: selectedLeveledCount,
                              spellLimit: spellLimits.prepared
                            })}
                    </span>
                  </div>
                  <div className="builder-stat">
                    <span className="builder-stat__label">{t('builder.gold')}</span>
                    <strong>{formatCurrencyCp(previewGoldCp, t)}</strong>
                    <span className="builder-stat__hint">
                      {equipmentMode === 'tier'
                        ? tierDefinition.label
                        : t('builder.noTierGold')}
                    </span>
                  </div>
                  <div className="builder-stat">
                    <span className="builder-stat__label">{t('builder.weight')}</span>
                    <strong>{formatWeight(previewWeightLb)}</strong>
                    <span className="builder-stat__hint">
                      {t('builder.weightCapacity', { capacity: weightCapacityLb })}
                    </span>
                  </div>
                </div>

                <div className="builder-preview__section">
                  <h4 className="builder-preview__subheading">{t('stats.savingThrows')}</h4>
                  {classSaves.length > 0 ? (
                    <div className="builder-chip-row">
                      {classSaves.map((save) => (
                        <span className="chip chip--accent" key={save.ability}>
                          {t(ABILITY_LABEL_KEYS[save.ability])} {formatSigned(save.bonus)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="field__hint">{t('builder.noSavingThrows')}</p>
                  )}
                </div>

                <div className="builder-preview__section">
                  <h4 className="builder-preview__subheading">{t('stats.skills')}</h4>
                  {trainedSkills.length > 0 ? (
                    <div className="builder-chip-row">
                      {trainedSkills.map((entry) => (
                        <span className="chip" key={entry.skill}>
                          {t(SKILL_KEYS[entry.skill])} {formatSigned(entry.bonus)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="field__hint">{t('builder.skillsNotChosen')}</p>
                  )}
                </div>

                <div className="builder-preview__section">
                  <div className="builder-preview__section-head">
                    <h4 className="builder-preview__subheading">{t('sheet.equipment')}</h4>
                    <span className="badge">
                      {tierPreview?.rows.length ?? previewInventory.length}
                    </span>
                  </div>
                  {previewInventory.length > 0 ? (
                    <div className="builder-chip-row">
                      {previewInventory.map((item) => (
                        <span className="chip" key={item.id}>
                          {itemLabel(item)}
                          {item.quantity > 1 ? ` ×${item.quantity}` : ''}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="field__hint">{t('builder.nothingChosen')}</p>
                  )}
                  <p className="field__hint">
                    {t('builder.goldWeight', {
                      gold: formatCurrencyCp(previewGoldCp, t),
                      weight: formatWeight(previewWeightLb),
                      capacity: weightCapacityLb
                    })}
                  </p>
                </div>

                <div className="builder-preview__section">
                  <div className="builder-preview__section-head">
                    <h4 className="builder-preview__subheading">{t('sheet.featuresFull')}</h4>
                    <span className="badge">{featureEntries.length}</span>
                  </div>
                  {selectedSubclass === null &&
                  selectedClass.subclasses.length > 0 &&
                  subclassMatters ? (
                    <p className="field__hint builder-hint--warning">
                      {t('builder.subclassMissingWarning')}
                    </p>
                  ) : null}
                  {featureEntries.length > 0 ? (
                    <ol className="builder-features">
                      {featureEntries.map((entry) => {
                        const description =
                          entry.feature.description.length > 0
                            ? localizedDescription(
                                'feature',
                                entry.feature.id,
                                entry.feature.description,
                                locale
                              )
                            : ''
                        return (
                          <li
                            className="builder-feature"
                            key={`${entry.origin}-${entry.feature.id}`}
                          >
                            <details>
                              <summary className="builder-feature__summary">
                                <span className="builder-feature__level">
                                  {t('common.levelShort')} {entry.feature.level}
                                </span>
                                <span className="builder-feature__name">
                                  {featureLabel(entry.feature)}
                                </span>
                                <span className={AUTOMATION_BADGES[entry.feature.automation]}>
                                  {t(AUTOMATION_LABEL_KEYS[entry.feature.automation])}
                                </span>
                              </summary>
                              <div className="builder-feature__body">
                                <div className="builder-chip-row">
                                  <span className="badge">{entry.sourceLabel}</span>
                                  <span className="badge">
                                    {t(ACTION_LABEL_KEYS[entry.feature.action])}
                                  </span>
                                </div>
                                {description.trim().length > 0 ? (
                                  <p>
                                    {isEnglishText(description) ? <EnBadge /> : null}
                                    {description}
                                  </p>
                                ) : null}
                              </div>
                            </details>
                          </li>
                        )
                      })}
                    </ol>
                  ) : (
                    <p className="field__hint">{t('builder.noFeaturesAtLevel')}</p>
                  )}
                </div>

                <p className="builder-preview__note">
                  {t('builder.previewNote')}
                </p>
              </>
            )}
          </aside>
        </div>

        <footer className="character-builder__footer">
          <div className="character-builder__status" role="status" aria-live="polite">
            {status !== null ? (
              <span className={`builder-status builder-status--${status.tone}`}>
                {status.text}
              </span>
            ) : issues.length > 0 ? (
              <span className="builder-status builder-status--muted">
                {t('builder.statusIssues', { count: issues.length })}
              </span>
            ) : (
              <span className="builder-status builder-status--muted">
                {t('builder.statusReady')}
              </span>
            )}
          </div>
          <div className="character-builder__actions">
            {onClose !== undefined ? (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={onClose}
              >
                {t('action.cancel')}
              </button>
            ) : null}
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy || issues.length > 0}
              aria-describedby={issues.length > 0 ? summaryId : undefined}
            >
              {busy
                ? t('builder.creating')
                : submitLabel !== undefined
                  ? submitLabel
                  : t('builder.create')}
            </button>
          </div>
        </footer>
      </form>
    </section>
  )

  if (!isModal) {
    return content
  }

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropMouseDown}>
      {content}
    </div>
  )
}

export default CharacterBuilder
