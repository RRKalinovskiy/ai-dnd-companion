#!/usr/bin/env node
/**
 * Assembles src/content/srd/pack-2014.json.
 *
 * Primary sources (produced by the normalization scripts):
 *   - src/content/srd/classes.normalized.json
 *   - src/content/srd/spells.normalized.json
 *
 * If a normalized file has not been generated yet, the script falls back to the
 * raw Open5e exports in the same directory. The fallback only reshapes data
 * that already exists in the repository; it never invents classes, features,
 * subclasses, or spells.
 *
 * Usage: node scripts/build-srd-pack.mjs
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const SRD_DIR = join(SCRIPT_DIR, '..', 'src', 'content', 'srd')
const CLASSES_RAW_PATH = join(SRD_DIR, 'classes.raw.json')
const SPELLS_RAW_PATH = join(SRD_DIR, 'spells.raw.json')
const CLASSES_NORMALIZED_PATH = join(SRD_DIR, 'classes.normalized.json')
const SPELLS_NORMALIZED_PATH = join(SRD_DIR, 'spells.normalized.json')
const PACK_PATH = join(SRD_DIR, 'pack-2014.json')

const EXPECTED_CLASS_COUNT = 12
const EXPECTED_SPELL_COUNT = 319

const PACK_META = {
  id: 'srd-2014',
  name: 'SRD 5.1 (2014)',
  ruleset: '5e-2014',
  source: 'SRD 5.1 / Open5e',
  license: 'CC-BY-4.0',
  attribution: 'SRD 5.1 by Wizards of the Coast, CC-BY-4.0; data via Open5e.'
}

const SOURCE = 'SRD 5.1'
const LICENSE = 'CC-BY-4.0'

const ABILITY_BY_NAME = new Map([
  ['str', 'str'],
  ['strength', 'str'],
  ['dex', 'dex'],
  ['dexterity', 'dex'],
  ['con', 'con'],
  ['constitution', 'con'],
  ['int', 'int'],
  ['intelligence', 'int'],
  ['wis', 'wis'],
  ['wisdom', 'wis'],
  ['cha', 'cha'],
  ['charisma', 'cha']
])

const CLASS_NAME_TO_ID = new Map([
  ['barbarian', 'barbarian'],
  ['bard', 'bard'],
  ['cleric', 'cleric'],
  ['druid', 'druid'],
  ['fighter', 'fighter'],
  ['monk', 'monk'],
  ['paladin', 'paladin'],
  ['ranger', 'ranger'],
  ['rogue', 'rogue'],
  ['sorcerer', 'sorcerer'],
  ['warlock', 'warlock'],
  ['wizard', 'wizard']
])

const ALL_SKILLS = [
  'acrobatics',
  'animal-handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight-of-hand',
  'stealth',
  'survival'
]

const SKILL_BY_NAME = new Map(
  ALL_SKILLS.map((skill) => [skill.replace(/-/g, ' '), skill]).concat(
    ALL_SKILLS.map((skill) => [skill, skill])
  )
)

const SKILL_COUNT_WORDS = new Map([
  ['one', 1],
  ['two', 2],
  ['three', 3],
  ['four', 4],
  ['five', 5],
  ['six', 6]
])

const SRD_SUBCLASS_BY_CLASS = new Map([
  ['barbarian', 'path-of-the-berserker'],
  ['bard', 'college-of-lore'],
  ['cleric', 'life-domain'],
  ['druid', 'circle-of-the-land'],
  ['fighter', 'champion'],
  ['monk', 'way-of-the-open-hand'],
  ['paladin', 'oath-of-devotion'],
  ['ranger', 'hunter'],
  ['rogue', 'thief'],
  ['sorcerer', 'draconic-bloodline'],
  ['warlock', 'the-fiend'],
  ['wizard', 'school-of-evocation']
])

const SUBCLASS_BASE_LEVEL = new Map([
  ['cleric', 1],
  ['sorcerer', 1],
  ['warlock', 1],
  ['druid', 2],
  ['wizard', 2]
])

const CLASS_ORDER = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard'
]

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function stripBom(value) {
  return value.charCodeAt(0) === 0xfeff ? value.slice(1) : value
}

async function readJson(path) {
  const text = stripBom(await readFile(path, 'utf8'))
  return JSON.parse(text)
}

async function readJsonIfPresent(path) {
  try {
    return await readJson(path)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

function asRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function pick(record, ...keys) {
  for (const key of keys) {
    const value = record[key]
    if (value !== undefined && value !== null) {
      return value
    }
  }
  return undefined
}

function asText(value, fallback = '') {
  if (typeof value === 'string') {
    return value.trim()
  }
  if (value === undefined || value === null) {
    return fallback
  }
  return String(value).trim()
}

function asStringList(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => asText(entry)).filter((entry) => entry.length > 0)
  }
  if (typeof value !== 'string') {
    return []
  }
  const trimmed = value.trim()
  if (trimmed.length === 0 || /^none$/i.test(trimmed) || trimmed === '-') {
    return []
  }
  return trimmed
    .split(/\s*,\s*|\s+and\s+/i)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !/^none$/i.test(entry))
}

function slugify(value) {
  return asText(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function normalizeName(value) {
  return asText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function extractCollection(value, key) {
  if (Array.isArray(value)) {
    return value
  }
  const record = asRecord(value)
  for (const candidate of [key, 'results', 'items', 'data']) {
    if (Array.isArray(record[candidate])) {
      return record[candidate]
    }
  }
  throw new Error(`Expected an array or an object with a "${key}" array.`)
}

function flattenFeatureArray(value) {
  if (!Array.isArray(value)) {
    return []
  }
  const flattened = []
  for (const entry of value) {
    const record = asRecord(entry)
    if (record.name === undefined && Array.isArray(record.features)) {
      for (const feature of record.features) {
        flattened.push({ ...asRecord(feature), level: pick(record, 'level') })
      }
    } else {
      flattened.push(record)
    }
  }
  return flattened
}

function featureArray(value) {
  if (Array.isArray(value)) {
    return flattenFeatureArray(value)
  }
  const record = asRecord(value)
  const flattened = []
  for (const [key, entry] of Object.entries(record)) {
    if (!Array.isArray(entry)) {
      continue
    }
    const level = Number.parseInt(key, 10)
    for (const feature of flattenFeatureArray(entry)) {
      flattened.push(Number.isFinite(level) ? { ...feature, level } : feature)
    }
  }
  return flattened
}

// ---------------------------------------------------------------------------
// Markdown parsing for the raw fallback
// ---------------------------------------------------------------------------

function parseHeadingSections(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/)
  const sections = []
  let current = null

  for (const line of lines) {
    const heading = line.match(/^(#{2,5})\s+(.+?)\s*$/)
    if (heading) {
      if (current !== null) {
        sections.push(current)
      }
      current = { name: heading[2].trim(), body: '' }
      continue
    }
    if (current !== null) {
      current.body += `${line}\n`
    }
  }
  if (current !== null) {
    sections.push(current)
  }

  return sections.map((section) => ({
    name: section.name,
    body: section.body.trim()
  }))
}

function tableCells(line) {
  const cells = line.split('|').map((cell) => cell.trim())
  if (cells[0] === '') {
    cells.shift()
  }
  if (cells.length > 0 && cells[cells.length - 1] === '') {
    cells.pop()
  }
  return cells
}

function parseTableFeatureLevels(table) {
  const rows = String(table ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'))
    .map(tableCells)

  if (rows.length < 2) {
    return new Map()
  }

  const header = rows[0]
  const featureIndex = header.findIndex((cell) => /features?/i.test(cell))
  if (featureIndex < 0) {
    return new Map()
  }

  const levelsByName = new Map()
  for (const row of rows.slice(1)) {
    if (row.every((cell) => /^:?-{3,}:?$/.test(cell))) {
      continue
    }
    const level = Number.parseInt(row[0] ?? '', 10)
    const featureCell = row[featureIndex]
    if (!Number.isFinite(level) || level < 1 || level > 20 || !featureCell) {
      continue
    }
    for (const rawName of featureCell.split(',')) {
      const name = rawName.trim()
      if (name.length === 0 || name === '-') {
        continue
      }
      if (/\bfeatures?$/i.test(name)) {
        continue
      }
      if (/\bimprovements?$/i.test(name) && !/^ability score improvement$/i.test(name)) {
        continue
      }
      const levels = levelsByName.get(name) ?? []
      if (!levels.includes(level)) {
        levels.push(level)
      }
      levelsByName.set(name, levels)
    }
  }

  return levelsByName
}

function findSection(sections, name) {
  const key = normalizeName(name)
  const direct = sections.find((section) => normalizeName(section.name) === key)
  if (direct !== undefined) {
    return direct
  }
  const plural = sections.find((section) => normalizeName(section.name) === `${key}s`)
  if (plural !== undefined) {
    return plural
  }
  const singular = key.endsWith('s') ? key.slice(0, -1) : key
  return sections.find((section) => normalizeName(section.name) === singular)
}

function extractLevelFromDescription(description, fallback) {
  const pattern =
    /\b(?:starting\s+at|beginning\s+at|at|by|when\s+you\s+(?:choose|reach|join|take|select)(?:[^.]*?\bat)?)\s+(\d{1,2})(?:st|nd|rd|th)\s+level/i
  const match = pattern.exec(String(description ?? ''))
  if (match !== null) {
    const level = Number.parseInt(match[1], 10)
    if (level >= 1 && level <= 20) {
      return level
    }
  }
  return fallback
}

function inferAction(description) {
  const text = String(description ?? '')
  if (/\bas\s+a\s+bonus\s+action\b|\buse\s+your\s+bonus\s+action\b/i.test(text)) {
    return 'bonus'
  }
  if (/\bas\s+a\s+reaction\b|\buse\s+your\s+reaction\b/i.test(text)) {
    return 'reaction'
  }
  if (/\bas\s+an\s+action\b|\buse\s+your\s+action\b/i.test(text)) {
    return 'action'
  }
  return 'passive'
}

// ---------------------------------------------------------------------------
// Class normalization
// ---------------------------------------------------------------------------

function normalizeHitDie(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value
  }
  const match = String(value ?? '').match(/d(\d+)/i) ?? String(value ?? '').match(/^(\d+)$/)
  if (match === null) {
    return undefined
  }
  const die = Number.parseInt(match[1], 10)
  return die >= 4 && die <= 12 ? die : undefined
}

function normalizeAbilities(value) {
  const abilities = []
  for (const entry of asStringList(value)) {
    const ability = ABILITY_BY_NAME.get(entry.toLowerCase().replace(/\.$/, ''))
    if (ability !== undefined && !abilities.includes(ability)) {
      abilities.push(ability)
    }
  }
  return abilities
}

function normalizeSkillChoices(value, rawClass) {
  const record = asRecord(value)
  const existingCount = Number.parseInt(String(pick(record, 'count') ?? ''), 10)
  const existingOptions = Array.isArray(record.options) ? record.options : undefined

  if (Number.isFinite(existingCount) || existingOptions !== undefined) {
    const options = (existingOptions ?? [])
      .map((entry) => asText(entry))
      .filter((entry) => SKILL_BY_NAME.has(entry))
      .map((entry) => SKILL_BY_NAME.get(entry))
    return {
      count: Number.isFinite(existingCount) ? Math.max(0, Math.min(8, existingCount)) : 0,
      options
    }
  }

  const text = asText(pick(rawClass, 'prof_skills', 'profSkills'))
  if (text.length === 0) {
    return { count: 0, options: [] }
  }

  const countMatch = text.match(/choose\s+(?:any\s+)?([a-z]+|\d+)/i)
  let count = 0
  if (countMatch !== null) {
    const token = countMatch[1].toLowerCase()
    count = SKILL_COUNT_WORDS.get(token) ?? Number.parseInt(token, 10)
    if (!Number.isFinite(count)) {
      count = 0
    }
  }

  const fromMatch = text.match(/\bfrom\b([\s\S]*)$/i)
  if (fromMatch === null) {
    return { count, options: count > 0 ? [...ALL_SKILLS] : [] }
  }

  const list = fromMatch[1]
    .replace(/\bAnimal,\s*Handling\b/gi, 'Animal Handling')
    .replace(/\.\s*$/, '')

  const options = []
  for (const rawEntry of list.split(/\s*,\s*|\s+and\s+/i)) {
    const entry = normalizeName(rawEntry)
    if (entry.length === 0) {
      continue
    }
    const skill = SKILL_BY_NAME.get(entry)
    if (skill !== undefined && !options.includes(skill)) {
      options.push(skill)
    }
  }

  return { count, options }
}

function normalizeSpellcasting(value, rawClass, classId) {
  const record = asRecord(value)
  const existingAbility = pick(record, 'ability', 'spellcastingAbility', 'spellcasting_ability')
  const rawAbility = pick(rawClass, 'spellcasting_ability', 'spellcastingAbility')
  const abilityText = asText(existingAbility ?? rawAbility)

  if (abilityText.length === 0) {
    return undefined
  }

  const ability = ABILITY_BY_NAME.get(abilityText.toLowerCase().replace(/\.$/, ''))
  if (ability === undefined) {
    return undefined
  }

  const existingProgression = asText(pick(record, 'progression', 'type'))
  const derivedProgression =
    classId === 'warlock'
      ? 'pact'
      : classId === 'paladin' || classId === 'ranger'
        ? 'half'
        : 'full'

  const progression = ['full', 'half', 'pact', 'none'].includes(existingProgression)
    ? existingProgression
    : derivedProgression

  return { ability, progression }
}

function normalizeFeature(value, context) {
  const record = asRecord(value)
  const name = asText(pick(record, 'name', 'title'))
  if (name.length === 0) {
    return null
  }

  const levelValue = Number.parseInt(
    String(pick(record, 'level', 'levelInt', 'featureLevel', 'classLevel') ?? ''),
    10
  )
  const level =
    Number.isFinite(levelValue) && levelValue >= 1 && levelValue <= 20
      ? levelValue
      : context.level

  const description = asText(pick(record, 'description', 'desc', 'text'))
  const idValue = asText(pick(record, 'id'))
  const id = idValue.length > 0 ? idValue : `${context.prefix}-${slugify(name)}-lvl-${level}`

  const action = asText(pick(record, 'action'))
  const automation = asText(pick(record, 'automation'))

  const feature = {
    id: id.slice(0, 100),
    name,
    description,
    source: asText(pick(record, 'source'), context.source),
    level,
    classId: context.classId,
    action: ['action', 'bonus', 'reaction', 'passive', 'free'].includes(action)
      ? action
      : 'passive',
    automation: ['full', 'guided', 'reference'].includes(automation) ? automation : 'reference'
  }

  if (context.subclassId !== undefined) {
    feature.subclassId = context.subclassId
  }

  const resourceId = asText(pick(record, 'resourceId'))
  if (resourceId.length > 0) {
    feature.resourceId = resourceId
  }

  const icon = asText(pick(record, 'icon'))
  if (icon.length > 0) {
    feature.icon = icon
  }

  return feature
}

function scopeFeatureId(value, classId, subclassId) {
  const id = asText(value)
  const classPrefix = `${classId}-`
  const prefix = subclassId === undefined ? classPrefix : `${classId}-${subclassId}-`

  if (id.startsWith(prefix)) {
    return id
  }
  if (id.startsWith(classPrefix)) {
    return subclassId === undefined
      ? id
      : `${classId}-${subclassId}-${id.slice(classPrefix.length)}`
  }
  return `${prefix}${id}`
}

function uniqueFeatureId(baseId, usedIds, level) {
  if (!usedIds.has(baseId)) {
    return baseId
  }
  const withLevel = `${baseId}-lvl-${level}`
  if (!usedIds.has(withLevel)) {
    return withLevel
  }
  let suffix = 2
  while (usedIds.has(`${withLevel}-${suffix}`)) {
    suffix += 1
  }
  return `${withLevel}-${suffix}`
}

function extractClassFeatures(rawClass, classId) {
  const levelsByName = parseTableFeatureLevels(rawClass.table)
  const sections = parseHeadingSections(rawClass.desc)
  const usedIds = new Set()
  const features = []

  for (const [tableName, levels] of levelsByName.entries()) {
    const section = findSection(sections, tableName)
    if (section === undefined) {
      continue
    }
    const sortedLevels = [...levels].sort((a, b) => a - b)
    for (const level of sortedLevels) {
      const baseId = `${classId}-${slugify(section.name)}`
      const id = uniqueFeatureId(baseId, usedIds, level)
      usedIds.add(id)
      features.push({
        id: id.slice(0, 100),
        name: section.name,
        description: section.body,
        source: SOURCE,
        level,
        classId,
        action: inferAction(section.body),
        automation: 'reference'
      })
    }
  }

  return features.sort((a, b) => a.level - b.level)
}

function extractSubclassFeatures(rawSubclass, classId, subclassId, subclassName) {
  const sections = parseHeadingSections(rawSubclass.desc)
  const fallbackLevel = SUBCLASS_BASE_LEVEL.get(classId) ?? 3
  const usedIds = new Set()
  const features = []

  for (const section of sections) {
    if (normalizeName(section.name) === normalizeName(subclassName)) {
      continue
    }
    const level = extractLevelFromDescription(section.body, fallbackLevel)
    const baseId = `${classId}-${subclassId}-${slugify(section.name)}`
    const id = uniqueFeatureId(baseId, usedIds, level)
    usedIds.add(id)
    features.push({
      id: id.slice(0, 100),
      name: section.name,
      description: section.body,
      source: SOURCE,
      level,
      classId,
      subclassId,
      action: inferAction(section.body),
      automation: 'reference'
    })
  }

  return features.sort((a, b) => a.level - b.level)
}

function subclassIdentity(classId, value) {
  const record = asRecord(value)
  const id = asText(pick(record, 'id', 'slug', 'key'))
  const name = asText(pick(record, 'name', 'title'))
  const expected = SRD_SUBCLASS_BY_CLASS.get(classId)

  if (expected !== undefined) {
    if (id === expected || id.endsWith(`-${expected}`)) {
      return { id, name, isSrd: true }
    }
    if (slugify(name) === expected) {
      return { id, name, isSrd: true }
    }
  }

  const documentSlug = asText(
    pick(record, 'documentSlug', 'document__slug', 'document_slug', 'document')
  )
  if (documentSlug.length > 0) {
    return { id, name, isSrd: documentSlug === 'wotc-srd' }
  }

  return { id, name, isSrd: false }
}

function normalizeSubclass(value, classId, rawClass, useRaw) {
  const record = useRaw ? {} : asRecord(value)
  const normalizedId = asText(pick(record, 'id', 'slug', 'key'))
  const normalizedName = asText(pick(record, 'name', 'title'))
  const rawArchetypes = Array.isArray(rawClass.archetypes) ? rawClass.archetypes : []
  const rawSubclass = useRaw
    ? asRecord(value)
    : rawArchetypes.find(
        (candidate) =>
          asText(candidate.slug) === normalizedId ||
          normalizeName(candidate.name) === normalizeName(normalizedName)
      )
  const name = asText(pick(record, 'name', 'title') ?? rawSubclass?.name)
  const id = asText(pick(record, 'id', 'slug', 'key') ?? rawSubclass?.slug) ||
    `${classId}-${slugify(name)}`

  const sourceRecord = { ...asRecord(rawSubclass), ...record }
  const source = asText(pick(sourceRecord, 'source'), SOURCE)
  const license = asText(pick(sourceRecord, 'license'), LICENSE)

  const featureValues = featureArray(pick(record, 'features', 'featureList'))
  let features = []
  if (featureValues.length > 0) {
    const usedIds = new Set()
    for (const feature of featureValues) {
      const normalized = normalizeFeature(feature, {
        classId,
        subclassId: id,
        source,
        prefix: `${classId}-${id}`,
        level: SUBCLASS_BASE_LEVEL.get(classId) ?? 3
      })
      if (normalized !== null) {
        const scoped = scopeFeatureId(normalized.id, classId, id)
        const unique = uniqueFeatureId(scoped, usedIds, normalized.level)
        usedIds.add(unique)
        features.push({ ...normalized, id: unique.slice(0, 100) })
      }
    }
  } else if (rawSubclass !== undefined) {
    features = extractSubclassFeatures(rawSubclass, classId, id, name)
  }

  return {
    id,
    name,
    classId,
    source,
    license,
    features: features.sort((a, b) => a.level - b.level)
  }
}

function normalizeClass(value, rawClasses) {
  const record = asRecord(value)
  const name = asText(pick(record, 'name', 'title'))
  const id =
    asText(pick(record, 'id', 'slug', 'classId', 'key')) ||
    CLASS_NAME_TO_ID.get(normalizeName(name)) ||
    slugify(name)

  const rawClass =
    rawClasses.find(
      (candidate) =>
        asText(candidate.slug) === id ||
        normalizeName(candidate.name) === normalizeName(name) ||
        asText(candidate.slug) === slugify(name)
    ) ?? {}

  const merged = { ...asRecord(rawClass), ...record }
  const hitDie = normalizeHitDie(pick(record, 'hitDie', 'hit_die', 'hitDice', 'hit_dice'))
  if (hitDie === undefined) {
    throw new Error(`Class "${id}" has no valid hit die.`)
  }

  const savingThrows = normalizeAbilities(
    pick(record, 'savingThrows', 'saving_throws', 'prof_saving_throws') ??
      pick(rawClass, 'prof_saving_throws')
  )

  const armorProficiencies = asStringList(
    pick(record, 'armorProficiencies', 'armor_proficiencies', 'prof_armor') ??
      pick(rawClass, 'prof_armor')
  )
  const weaponProficiencies = asStringList(
    pick(record, 'weaponProficiencies', 'weapon_proficiencies', 'prof_weapons') ??
      pick(rawClass, 'prof_weapons')
  )
  const toolProficiencies = asStringList(
    pick(record, 'toolProficiencies', 'tool_proficiencies', 'prof_tools') ??
      pick(rawClass, 'prof_tools')
  )

  const skillChoices = normalizeSkillChoices(
    pick(record, 'skillChoices', 'skill_choices', 'skills'),
    rawClass
  )

  const spellcasting = normalizeSpellcasting(
    pick(record, 'spellcasting', 'spellcastingProgression'),
    rawClass,
    id
  )

  const featureValues = featureArray(pick(record, 'features', 'featureList'))
  let features = []
  if (featureValues.length > 0) {
    const usedIds = new Set()
    for (const feature of featureValues) {
      const normalized = normalizeFeature(feature, {
        classId: id,
        source: asText(pick(record, 'source'), SOURCE),
        prefix: id,
        level: 1
      })
      if (normalized !== null) {
        const scoped = scopeFeatureId(normalized.id, id)
        const unique = uniqueFeatureId(scoped, usedIds, normalized.level)
        usedIds.add(unique)
        features.push({ ...normalized, id: unique.slice(0, 100) })
      }
    }
  } else {
    features = extractClassFeatures(rawClass, id)
  }

  const subclassValues = featureCollection(pick(record, 'subclasses', 'archetypes'))
  const rawArchetypes = Array.isArray(rawClass.archetypes) ? rawClass.archetypes : []
  const rawSrd = rawArchetypes.find(
    (candidate) => asText(candidate.document__slug) === 'wotc-srd'
  )

  let subclasses = []
  if (subclassValues.length > 0) {
    const srdSubclasses = subclassValues.filter(
      (subclass) => subclassIdentity(id, subclass).isSrd
    )
    if (srdSubclasses.length > 0) {
      subclasses = srdSubclasses
        .slice(0, 1)
        .map((subclass) => normalizeSubclass(subclass, id, rawClass, false))
    } else if (subclassValues.length === 1) {
      subclasses = [normalizeSubclass(subclassValues[0], id, rawClass, false)]
    }
  }

  if (subclasses.length === 0 && rawSrd !== undefined) {
    subclasses = [normalizeSubclass(rawSrd, id, rawClass, true)]
  }

  if (subclasses.length === 0) {
    throw new Error(`Class "${id}" has no SRD subclass.`)
  }

  const classDefinition = {
    id,
    name,
    ruleset: '5e-2014',
    source: asText(pick(record, 'source'), SOURCE),
    license: asText(pick(record, 'license'), LICENSE),
    hitDie,
    savingThrows,
    armorProficiencies,
    weaponProficiencies,
    toolProficiencies,
    skillChoices,
    features: features.sort((a, b) => a.level - b.level),
    subclasses
  }

  if (spellcasting !== undefined) {
    classDefinition.spellcasting = spellcasting
  }

  return classDefinition
}

function featureCollection(value) {
  if (Array.isArray(value)) {
    return value
  }
  const record = asRecord(value)
  for (const candidate of ['subclasses', 'archetypes', 'results', 'items']) {
    if (Array.isArray(record[candidate])) {
      return record[candidate]
    }
  }
  return []
}

// ---------------------------------------------------------------------------
// Spell normalization
// ---------------------------------------------------------------------------

function normalizeCastingTime(value) {
  const text = asText(value)
  const concise = text.match(/^\d+\s+(?:action|bonus action|reaction|minute|hour|round)s?\b/i)
  if (concise !== null) {
    return concise[0]
  }
  return text.slice(0, 60)
}

function normalizeComponents(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => asText(entry)).filter((entry) => entry.length > 0).slice(0, 6)
  }
  return asText(value)
    .split(/\s*,\s*/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .slice(0, 6)
}

function normalizeConcentration(value, fallback) {
  if (typeof value === 'boolean') {
    return value
  }
  const text = asText(value).toLowerCase()
  if (text === 'yes' || text === 'true') {
    return true
  }
  if (text === 'no' || text === 'false') {
    return false
  }
  return fallback
}

function deriveSpellClasses(rawSpell) {
  const classes = new Set()

  for (const list of Array.isArray(rawSpell.spell_lists) ? rawSpell.spell_lists : []) {
    const id = CLASS_NAME_TO_ID.get(normalizeName(list))
    if (id !== undefined) {
      classes.add(id)
    }
  }

  for (const name of asText(rawSpell.dnd_class).split(',')) {
    const id = CLASS_NAME_TO_ID.get(normalizeName(name))
    if (id !== undefined) {
      classes.add(id)
    }
  }

  return CLASS_ORDER.filter((id) => classes.has(id))
}

function toSpellLevel(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9) {
      return value
    }
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
      const level = Number.parseInt(value, 10)
      if (level >= 0 && level <= 9) {
        return level
      }
    }
  }
  return undefined
}

function normalizeSpell(value, rawSpellsById) {
  const record = asRecord(value)
  const rawSpell =
    rawSpellsById.get(asText(pick(record, 'id', 'slug', 'key'))) ?? {}

  const id = asText(pick(record, 'id', 'slug', 'key') ?? rawSpell.slug)
  if (id.length === 0) {
    throw new Error('Spell without an id.')
  }

  const name = asText(pick(record, 'name', 'title') ?? rawSpell.name)
  const levelValue = toSpellLevel(
    record.level,
    record.level_int,
    record.spell_level,
    record.spellLevel,
    rawSpell.level_int,
    rawSpell.spell_level
  )
  if (levelValue === undefined) {
    throw new Error(`Spell "${id}" has an invalid level.`)
  }

  const existingDescription = asText(pick(record, 'description', 'desc') ?? rawSpell.desc)
  const higherLevel = asText(
    pick(record, 'higherLevel', 'higher_level', 'atHigherLevels') ?? rawSpell.higher_level
  )
  const description =
    higherLevel.length > 0 && !existingDescription.includes(higherLevel)
      ? `${existingDescription}\n\nAt Higher Levels. ${higherLevel}`.trim()
      : existingDescription

  const moduleClasses = pick(record, 'classes')
  const classes =
    Array.isArray(moduleClasses) && moduleClasses.length > 0
      ? moduleClasses
          .map((entry) => asText(entry))
          .filter((entry) => CLASS_NAME_TO_ID.has(normalizeName(entry)))
      : deriveSpellClasses(rawSpell)

  const normalized = {
    id,
    name,
    level: levelValue,
    school: asText(pick(record, 'school') ?? rawSpell.school),
    castingTime: normalizeCastingTime(
      pick(record, 'castingTime', 'casting_time') ?? rawSpell.casting_time
    ),
    range: asText(pick(record, 'range') ?? rawSpell.range).slice(0, 60),
    components: normalizeComponents(
      pick(record, 'components', 'component') ?? rawSpell.components
    ),
    duration: asText(pick(record, 'duration') ?? rawSpell.duration).slice(0, 100),
    concentration: normalizeConcentration(
      pick(record, 'concentration'),
      Boolean(rawSpell.requires_concentration)
    ),
    description,
    automation: ['full', 'guided', 'reference'].includes(asText(pick(record, 'automation')))
      ? asText(pick(record, 'automation'))
      : 'reference',
    classes
  }

  const effect = pick(record, 'effect')
  if (effect !== undefined && effect !== null && typeof effect === 'object') {
    normalized.effect = effect
  }

  return normalized
}

// ---------------------------------------------------------------------------
// Pack validation (structural; the Zod check lives in the test suite)
// ---------------------------------------------------------------------------

function validatePack(pack) {
  const issues = []

  if (pack.id.length === 0) {
    issues.push('Pack id is empty.')
  }
  if (pack.license.length === 0) {
    issues.push('Pack license is empty.')
  }
  if (pack.attribution.length === 0) {
    issues.push('Pack attribution is empty.')
  }
  if (pack.classes.length !== EXPECTED_CLASS_COUNT) {
    issues.push(`Expected ${EXPECTED_CLASS_COUNT} classes, got ${pack.classes.length}.`)
  }
  if (pack.spells.length !== EXPECTED_SPELL_COUNT) {
    issues.push(`Expected ${EXPECTED_SPELL_COUNT} spells, got ${pack.spells.length}.`)
  }

  const classIds = new Set()
  const subclassIds = new Set()
  const featureIds = new Set()

  for (const classDef of pack.classes) {
    if (classIds.has(classDef.id)) {
      issues.push(`Duplicate class id "${classDef.id}".`)
    }
    classIds.add(classDef.id)

    if (classDef.features.length === 0) {
      issues.push(`Class "${classDef.id}" has no features.`)
    }
    if (classDef.subclasses.length !== 1) {
      issues.push(`Class "${classDef.id}" must have exactly one SRD subclass.`)
    }

    for (const feature of classDef.features) {
      if (feature.classId !== classDef.id) {
        issues.push(
          `Feature "${feature.id}" points at class "${feature.classId}" instead of "${classDef.id}".`
        )
      }
      if (feature.subclassId !== undefined) {
        issues.push(`Class feature "${feature.id}" must not have a subclassId.`)
      }
      if (featureIds.has(feature.id)) {
        issues.push(`Duplicate feature id "${feature.id}".`)
      }
      featureIds.add(feature.id)
    }

    for (const subclass of classDef.subclasses) {
      if (subclassIds.has(subclass.id)) {
        issues.push(`Duplicate subclass id "${subclass.id}".`)
      }
      subclassIds.add(subclass.id)

      if (subclass.classId !== classDef.id) {
        issues.push(
          `Subclass "${subclass.id}" points at class "${subclass.classId}" instead of "${classDef.id}".`
        )
      }
      if (subclass.features.length === 0) {
        issues.push(`Subclass "${subclass.id}" has no features.`)
      }
      for (const feature of subclass.features) {
        if (feature.classId !== classDef.id) {
          issues.push(`Subclass feature "${feature.id}" has the wrong classId.`)
        }
        if (feature.subclassId !== subclass.id) {
          issues.push(`Subclass feature "${feature.id}" has the wrong subclassId.`)
        }
        if (featureIds.has(feature.id)) {
          issues.push(`Duplicate feature id "${feature.id}".`)
        }
        featureIds.add(feature.id)
      }
    }
  }

  const spellIds = new Set()
  for (const spell of pack.spells) {
    if (spellIds.has(spell.id)) {
      issues.push(`Duplicate spell id "${spell.id}".`)
    }
    spellIds.add(spell.id)

    for (const classId of spell.classes) {
      if (!classIds.has(classId)) {
        issues.push(`Spell "${spell.id}" references unknown class "${classId}".`)
      }
    }
  }

  return issues
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const rawClasses = extractCollection(await readJson(CLASSES_RAW_PATH), 'results')
  const rawSpells = extractCollection(await readJson(SPELLS_RAW_PATH), 'results')

  const forceRaw = process.argv.includes('--from-raw')
  const normalizedClassesValue = forceRaw
    ? null
    : await readJsonIfPresent(CLASSES_NORMALIZED_PATH)
  const normalizedSpellsValue = forceRaw
    ? null
    : await readJsonIfPresent(SPELLS_NORMALIZED_PATH)

  const usingNormalizedClasses = normalizedClassesValue !== null
  const usingNormalizedSpells = normalizedSpellsValue !== null

  const classValues =
    normalizedClassesValue !== null
      ? extractCollection(normalizedClassesValue, 'classes')
      : rawClasses

  const spellValues =
    normalizedSpellsValue !== null
      ? extractCollection(normalizedSpellsValue, 'spells')
      : rawSpells

  const rawSpellsById = new Map(rawSpells.map((spell) => [asText(spell.slug), spell]))

  const classes = classValues.map((value) => normalizeClass(value, rawClasses))
  const classIndex = new Map(classes.map((classDef, index) => [classDef.id, index]))
  classes.sort((a, b) => {
    const aIndex = classIndex.get(a.id) ?? CLASS_ORDER.indexOf(a.id)
    const bIndex = classIndex.get(b.id) ?? CLASS_ORDER.indexOf(b.id)
    return aIndex - bIndex
  })

  const spells = spellValues.map((value) => normalizeSpell(value, rawSpellsById))
  spells.sort((a, b) => {
    if (a.level !== b.level) {
      return a.level - b.level
    }
    return a.name.localeCompare(b.name)
  })

  const pack = {
    ...PACK_META,
    classes,
    spells
  }

  const issues = validatePack(pack)
  if (issues.length > 0) {
    process.stderr.write('SRD pack validation failed:\n')
    for (const issue of issues) {
      process.stderr.write(`  - ${issue}\n`)
    }
    process.exitCode = 1
    return
  }

  await writeFile(PACK_PATH, `${JSON.stringify(pack, null, 2)}\n`, 'utf8')

  const featureCount = classes.reduce(
    (total, classDef) =>
      total +
      classDef.features.length +
      classDef.subclasses.reduce((sum, subclass) => sum + subclass.features.length, 0),
    0
  )
  const spellClassCount = new Map()
  for (const spell of spells) {
    for (const classId of spell.classes) {
      spellClassCount.set(classId, (spellClassCount.get(classId) ?? 0) + 1)
    }
  }

  process.stdout.write(
    [
      `Wrote ${PACK_PATH}`,
      `classes: ${classes.length} (${usingNormalizedClasses ? 'normalized' : 'raw fallback'})`,
      `subclasses: ${classes.reduce((total, classDef) => total + classDef.subclasses.length, 0)}`,
      `features: ${featureCount}`,
      `spells: ${spells.length} (${usingNormalizedSpells ? 'normalized' : 'raw fallback'})`,
      `spell classes: ${[...spellClassCount.entries()]
        .map(([classId, count]) => `${classId}=${count}`)
        .join(', ')}`
    ].join('\n') + '\n'
  )
}

main().catch((error) => {
  process.stderr.write(`build-srd-pack failed: ${error instanceof Error ? error.stack : error}\n`)
  process.exitCode = 1
})
