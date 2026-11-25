import type {
  AbilityScores,
  CharacterBuildInput,
  CharacterSheet,
  ClassDefinition,
  ClassFeature,
  ContentPack,
  Item,
  ProficiencyLevel,
  Resource,
  Skill,
  Spell,
  SpellcastingProgression
} from '../shared/contracts'
import {
  CharacterBuildInputSchema,
  CharacterSheetSchema,
  SkillSchema
} from '../shared/contracts'
import {
  createInventory,
  defaultEquipmentForClass,
  findEquipment
} from '../content/equipment'
import { srd2014Pack } from '../content/srd'
import { abilityModifier } from './abilities'
import { computeArmorClass } from './equipment'
import { xpThresholdForLevel } from './experience'
import { resolveStartingLoadout } from './startingLoadout'
import {
  featuresForLevel,
  hitPointsForLevel,
  proficiencyBonusForLevel,
  spellLimitsFor,
  spellSlotsFor
} from './characterProgression'

/**
 * Single-class character builder for the 5e 2014 SRD content pack.
 *
 * The builder is pure: it reads the build input and the content pack and
 * returns a validated sheet. It applies the class default (or explicitly
 * selected) equipment kit, derives AC from equipped items and fills the
 * initial prepared/known spell list within the class limits. Species and
 * background bonuses remain UI/content concerns.
 */

const ALL_SKILLS = SkillSchema.options as readonly Skill[]

/** Class features and subclass features available at `level`. */
export function classFeatureList(
  classDef: ClassDefinition,
  level: number,
  subclassId?: string
): ClassFeature[] {
  const subclass =
    subclassId === undefined
      ? undefined
      : classDef.subclasses.find((candidate) => candidate.id === subclassId)

  // `featuresForLevel` already filters by level and de-duplicates features that
  // appear both on the class and on the subclass. Re-tag the result so every
  // feature carries the class id (and the subclass id, when it came from the
  // selected subclass but the pack omitted it).
  const subclassFeatureIds = new Set(subclass?.features.map((feature) => feature.id) ?? [])

  return featuresForLevel(classDef, level, subclassId).map((feature) => {
    const normalized: ClassFeature = { ...feature, classId: classDef.id }
    if (
      normalized.subclassId === undefined &&
      subclassId !== undefined &&
      subclassFeatureIds.has(feature.id)
    ) {
      normalized.subclassId = subclassId
    }
    return normalized
  })
}

/** Builds a validated single-class 5e 2014 character sheet. */
export function buildCharacter(input: CharacterBuildInput, pack?: ContentPack): CharacterSheet {
  if (Array.isArray(input.classes) && input.classes.length !== 1) {
    throw new Error('Мультикласс пока не поддерживается: выберите один класс.')
  }

  const parsed = CharacterBuildInputSchema.parse(input)
  if (parsed.classes.length !== 1) {
    throw new Error('Мультикласс пока не поддерживается: выберите один класс.')
  }

  if (parsed.loadoutTier !== undefined && parsed.equipmentIds !== undefined) {
    throw new Error(
      'Нельзя одновременно выбрать стартовый достаток и ручной набор снаряжения.'
    )
  }

  const [classBuild] = parsed.classes
  if (classBuild === undefined) {
    throw new Error('Не выбран класс персонажа.')
  }

  const content = pack ?? srd2014Pack
  const classDef = content.classes.find((candidate) => candidate.id === classBuild.classId)
  if (classDef === undefined) {
    throw new Error(`Класс "${classBuild.classId}" не найден в контенте "${content.id}".`)
  }

  const chosenSkills = parsed.skillChoices
  if (chosenSkills.length !== classDef.skillChoices.count) {
    throw new Error(
      `Класс ${classDef.name} требует выбрать ${classDef.skillChoices.count} навыков.`
    )
  }
  if (new Set(chosenSkills).size !== chosenSkills.length) {
    throw new Error('Навыки не должны повторяться.')
  }
  for (const skill of chosenSkills) {
    if (!classDef.skillChoices.options.includes(skill)) {
      throw new Error(`Навык "${skill}" недоступен классу ${classDef.name}.`)
    }
  }

  const level = classBuild.level
  const subclassId = classBuild.subclassId
  const subclass =
    subclassId === undefined
      ? undefined
      : classDef.subclasses.find((candidate) => candidate.id === subclassId)
  if (subclassId !== undefined && subclass === undefined) {
    throw new Error(`Подкласс "${subclassId}" не найден у класса "${classDef.name}".`)
  }
  const firstSubclassLevel =
    classDef.subclasses.length === 0
      ? null
      : Math.min(
          ...classDef.subclasses.map((candidate) =>
            Math.min(...candidate.features.map((feature) => feature.level))
          )
        )
  if (subclass === undefined && firstSubclassLevel !== null && level >= firstSubclassLevel) {
    throw new Error(
      `Выберите подкласс: на ${level} уровне класса ${classDef.name} он уже доступен.`
    )
  }
  if (subclass !== undefined) {
    const minLevel = Math.min(...subclass.features.map((feature) => feature.level))
    if (Number.isFinite(minLevel) && level < minLevel) {
      throw new Error(
        `Подкласс «${subclass.name}» доступен с ${minLevel} уровня класса ${classDef.name}.`
      )
    }
  }
  const features = classFeatureList(classDef, level, subclassId)

  const conModifier = abilityModifier(parsed.abilities.con)
  const dexModifier = abilityModifier(parsed.abilities.dex)
  const maxHp = hitPointsForLevel(classDef.hitDie, conModifier, level)

  const progression: SpellcastingProgression = classDef.spellcasting?.progression ?? 'none'
  const spells = buildSpellList(content, classDef)
  const preparedSpellIds = buildPreparedSpells(classDef, level, parsed, spells)
  const startingLoadout =
    parsed.loadoutTier === undefined
      ? null
      : resolveStartingLoadout({
          classId: classBuild.classId,
          tier: parsed.loadoutTier,
          background: parsed.background,
          abilities: parsed.abilities
        })
  const inventory = startingLoadout?.items ?? buildInventory(parsed, classDef)

  const sheet: CharacterSheet = {
    id: `pc-${randomUuid()}`,
    name: parsed.name,
    ruleset: '5e-2014',
    species: parsed.species,
    background: parsed.background,
    gender: parsed.gender,
    classes: [
      {
        classId: classDef.id,
        ...(subclassId !== undefined ? { subclassId } : {}),
        level
      }
    ],
    // A character built directly at level N starts at that level's floor.
    experience: xpThresholdForLevel(level),
    abilities: { ...parsed.abilities },
    proficiencyBonus: proficiencyBonusForLevel(level),
    hp: { current: maxHp, max: maxHp, temp: 0 },
    ac: 10 + dexModifier,
    speed: 30,
    initiativeBonus: dexModifier,
    savingThrowProficiencies: [...classDef.savingThrows],
    skillProficiencies: buildSkillProficiencies(parsed.skillChoices),
    features,
    spells,
    preparedSpellIds,
    spellSlots: spellSlotsFor(progression, level),
    resources: buildClassResources(classDef, level, subclassId, parsed.abilities),
    inventory,
    currency:
      startingLoadout?.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    conditions: [],
    notes: ''
  }

  sheet.ac = computeArmorClass(sheet, inventory)

  return CharacterSheetSchema.parse(sheet)
}

function buildSkillProficiencies(choices: readonly Skill[]): Record<Skill, ProficiencyLevel> {
  const selected = new Set(choices)
  const proficiencies = {} as Record<Skill, ProficiencyLevel>

  for (const skill of ALL_SKILLS) {
    proficiencies[skill] = selected.has(skill) ? 'proficient' : 'none'
  }

  return proficiencies
}

/**
 * Class default kit or an explicit selection.
 *
 * Only an omitted `equipmentIds` falls back to the class kit: an explicit
 * empty array means "no equipment". Duplicate ids are collapsed because a
 * sheet holds one inventory entry per item id (stack size is `quantity`).
 * `createInventory` silently skips unknown ids, so validate them here first.
 */
function buildInventory(input: CharacterBuildInput, classDef: ClassDefinition): Item[] {
  const requested = input.equipmentIds ?? defaultEquipmentForClass(classDef.id)
  const ids = [...new Set(requested)]

  for (const id of ids) {
    if (findEquipment(id) === undefined) {
      throw new Error(`Снаряжение "${id}" не найдено в каталоге.`)
    }
  }

  return createInventory(ids)
}

/**
 * Prepared/known spell ids for a new sheet.
 *
 * An explicit list is validated against the class spell list and the combined
 * cantrip + prepared limit. Otherwise the first cantrips and the first leveled
 * spells (sorted by level, then name) fill the class limits. The full class
 * spell list stays on `sheet.spells` as a reference.
 */
function buildPreparedSpells(
  classDef: ClassDefinition,
  level: number,
  input: CharacterBuildInput,
  spells: readonly Spell[]
): string[] {
  const ability = classDef.spellcasting?.ability
  const modifier = ability === undefined ? 0 : abilityModifier(input.abilities[ability])
  const limits = spellLimitsFor(classDef.id, level, modifier)

  if (input.preparedSpellIds !== undefined) {
    return validatePreparedSpellIds(input.preparedSpellIds, spells, limits, classDef)
  }

  const cantrips = spells
    .filter((spell) => spell.level === 0)
    .sort(compareSpells)
    .slice(0, limits.cantrips)
  const leveled = spells
    .filter((spell) => spell.level > 0)
    .sort(compareSpells)
    .slice(0, limits.prepared)

  return [...cantrips, ...leveled].map((spell) => spell.id)
}

function validatePreparedSpellIds(
  requested: readonly string[],
  spells: readonly Spell[],
  limits: { cantrips: number; prepared: number },
  classDef: ClassDefinition
): string[] {
  if (new Set(requested).size !== requested.length) {
    throw new Error('Подготовленные заклинания не должны повторяться.')
  }

  const max = limits.cantrips + limits.prepared
  if (requested.length > max) {
    throw new Error(`Класс ${classDef.name} может подготовить не больше ${max} заклинаний.`)
  }

  const available = new Set(spells.map((spell) => spell.id))
  for (const spellId of requested) {
    if (!available.has(spellId)) {
      throw new Error(`Заклинание "${spellId}" недоступно классу ${classDef.name}.`)
    }
  }

  return [...requested]
}

function compareSpells(left: Spell, right: Spell): number {
  return left.level === right.level
    ? left.name.localeCompare(right.name)
    : left.level - right.level
}

function buildSpellList(content: ContentPack, classDef: ClassDefinition): Spell[] {
  const progression = classDef.spellcasting?.progression ?? 'none'
  if (progression === 'none') {
    return []
  }

  return content.spells
    .filter((spell) => spell.classes.includes(classDef.id))
    .map((spell) => {
      const copy: Spell = {
        ...spell,
        components: [...spell.components],
        classes: [...spell.classes]
      }
      if (spell.effect !== undefined) {
        copy.effect = { ...spell.effect }
      }
      return copy
    })
}

/**
 * Hit Dice plus the simple per-class resource pools that can be derived from
 * class level alone. Complex pools (for example Battle Master manoeuvres) are
 * only added when the selected subclass clearly provides them.
 */
function buildClassResources(
  classDef: ClassDefinition,
  level: number,
  subclassId: string | undefined,
  abilities: AbilityScores
): Record<string, Resource> {
  const resources: Record<string, Resource> = {
    'hit-dice': { max: level, used: 0, recharge: 'long' }
  }

  const add = (id: string, max: number, recharge: 'short' | 'long'): void => {
    if (max > 0) {
      resources[id] = { max, used: 0, recharge }
    }
  }

  switch (classDef.id) {
    case 'barbarian':
      // At 20th level Rage has unlimited uses, which the Resource shape cannot
      // represent. Leave it untracked rather than showing a false finite cap.
      if (level < 20) {
        add('rage', rageUses(level), 'long')
      }
      break
    case 'bard':
      add(
        'bardic-inspiration',
        Math.max(1, abilityModifier(abilities.cha)),
        level >= 5 ? 'short' : 'long'
      )
      break
    case 'cleric':
      if (level >= 2) {
        add('channel-divinity', level >= 18 ? 3 : level >= 6 ? 2 : 1, 'short')
      }
      break
    case 'druid':
      // Archdruid makes Wild Shape unlimited at 20th level.
      if (level >= 2 && level < 20) {
        add('wild-shape', 2, 'short')
      }
      break
    case 'fighter':
      add('second-wind', 1, 'short')
      if (level >= 2) {
        add('action-surge', level >= 17 ? 2 : 1, 'short')
      }
      if (level >= 9) {
        add('indomitable', level >= 17 ? 3 : level >= 13 ? 2 : 1, 'long')
      }
      break
    case 'monk':
      if (level >= 2) {
        add('ki', level, 'short')
      }
      break
    case 'paladin':
      // Channel Divinity is granted by the sacred oath at 3rd level.
      if (level >= 3) {
        add('channel-divinity', 1, 'short')
      }
      break
    case 'sorcerer':
      if (level >= 2) {
        add('sorcery-points', level, 'long')
      }
      break
    default:
      break
  }

  if (
    subclassId !== undefined &&
    (subclassId.includes('battle-master') || subclassId.includes('battlemaster')) &&
    level >= 3
  ) {
    add('superiority-dice', level >= 15 ? 6 : level >= 7 ? 5 : 4, 'short')
  }

  return resources
}

/** Rages per long rest at levels 1-19 (level 20 is unlimited). */
function rageUses(level: number): number {
  if (level >= 17) {
    return 6
  }
  if (level >= 12) {
    return 5
  }
  if (level >= 6) {
    return 4
  }
  if (level >= 3) {
    return 3
  }
  return 2
}

function randomUuid(): string {
  const cryptoApi = globalThis.crypto

  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }

  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    const value = character === 'x' ? random : (random & 0x3) | 0x8
    return value.toString(16)
  })
}
