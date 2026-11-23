#!/usr/bin/env node
/**
 * Normalizes the Open5e SRD 5.1 class dump into the Phase 3 ClassDefinition[].
 *
 * Input:  src/content/srd/classes.raw.json
 * Output: src/content/srd/classes.normalized.json (plain array, no wrapper)
 *
 * The parser is deliberately data-driven: feature table rows give the level and
 * display name, `###` sections in `desc` give the rules text. Placeholder rows
 * such as "Path feature" are skipped because the subclass owns those features.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const RAW_PATH = new URL('../src/content/srd/classes.raw.json', import.meta.url)
const OUT_PATH = new URL('../src/content/srd/classes.normalized.json', import.meta.url)

const RULESET = '5e-2014'
const SOURCE = 'SRD 5.1'
const LICENSE = 'CC-BY-4.0'

const SKILLS = [
  { id: 'acrobatics', name: 'Acrobatics' },
  { id: 'animal-handling', name: 'Animal Handling' },
  { id: 'arcana', name: 'Arcana' },
  { id: 'athletics', name: 'Athletics' },
  { id: 'deception', name: 'Deception' },
  { id: 'history', name: 'History' },
  { id: 'insight', name: 'Insight' },
  { id: 'intimidation', name: 'Intimidation' },
  { id: 'investigation', name: 'Investigation' },
  { id: 'medicine', name: 'Medicine' },
  { id: 'nature', name: 'Nature' },
  { id: 'perception', name: 'Perception' },
  { id: 'performance', name: 'Performance' },
  { id: 'persuasion', name: 'Persuasion' },
  { id: 'religion', name: 'Religion' },
  { id: 'sleight-of-hand', name: 'Sleight of Hand' },
  { id: 'stealth', name: 'Stealth' },
  { id: 'survival', name: 'Survival' }
]
const SKILL_IDS = SKILLS.map((skill) => skill.id)
const SKILL_BY_NAME = new Map(SKILLS.map((skill) => [normalizeName(skill.name), skill.id]))

const ABILITY_BY_NAME = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha'
}

const SPELLCASTING_PROGRESSION = {
  barbarian: 'none',
  bard: 'full',
  cleric: 'full',
  druid: 'full',
  fighter: 'none',
  monk: 'none',
  paladin: 'half',
  ranger: 'half',
  rogue: 'none',
  sorcerer: 'full',
  warlock: 'pact',
  wizard: 'full'
}

/** Last-resort levels when neither the feature text nor its table has a level. */
const SUBCLASS_FALLBACK_LEVELS = {
  barbarian: [3, 6, 10, 14],
  bard: [3, 6, 14],
  cleric: [1, 1, 2, 6, 8, 17],
  druid: [2, 6, 10, 14],
  fighter: [3, 7, 10, 15, 18],
  monk: [3, 6, 11, 17],
  paladin: [3, 7, 15, 20],
  ranger: [3, 7, 11, 15],
  rogue: [3, 9, 13, 17],
  sorcerer: [1, 6, 14, 18],
  warlock: [1, 6, 10, 14],
  wizard: [2, 6, 10, 14]
}

/**
 * Subclass features whose prose contains no level, or whose first ordinal is
 * misleading. Everything else is parsed from "At 3rd level" style phrases.
 */
const SUBCLASS_LEVEL_OVERRIDES = {
  'paladin/oath-of-devotion/tenets-of-devotion': 3,
  'paladin/oath-of-devotion/oath-spells': 3,
  'paladin/oath-of-devotion/channel-divinity': 3,
  'warlock/the-fiend/expanded-spell-list': 1
}

const GUIDED_FEATURES = /\b(?:extra attack|action surge|second wind|fighting style)\b/i
const PLACEHOLDER_FEATURE = /\s(?:feature|features)$/i
const WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }

const warnings = []

function normalizeNewlines(value) {
  return value.replace(/\r\n?/g, '\n')
}

function normalizeName(value) {
  return value
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function stripParenthetical(value) {
  return value.replace(/\s*\([^()]*\)\s*$/, '').trim()
}

function sentenceCase(value) {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1)
}

function cleanBody(lines) {
  const cleaned = []
  for (const line of lines) {
    const trimmed = line.replace(/[ \t]+$/g, '')
    if (trimmed.trim() === '') {
      if (cleaned.length > 0 && cleaned[cleaned.length - 1] !== '') {
        cleaned.push('')
      }
      continue
    }
    cleaned.push(trimmed)
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') {
    cleaned.pop()
  }
  return cleaned.join('\n')
}

/**
 * Returns every heading of the requested depth with its body. Deeper headings
 * stay inside the parent body; blockquote headings (" > ### ...") are treated
 * as an appendix boundary so druid lore does not leak into a feature.
 */
function collectSections(desc, depth) {
  const lines = normalizeNewlines(desc).split('\n')
  const sections = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^\s*>/.test(line)) {
      continue
    }
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (heading === null || heading[1].length !== depth) {
      continue
    }

    let end = lines.length
    for (let next = index + 1; next < lines.length; next += 1) {
      const candidate = lines[next]
      if (/^\s*>\s*#{1,6}\s+/.test(candidate)) {
        end = next
        break
      }
      if (/^\s*>/.test(candidate)) {
        continue
      }
      const nested = /^(#{1,6})\s+/.exec(candidate)
      if (nested !== null && nested[1].length <= depth) {
        end = next
        break
      }
    }

    sections.push({
      name: heading[2].trim(),
      description: cleanBody(lines.slice(index + 1, end))
    })
  }

  return sections
}

function findSection(sections, featureName) {
  const base = normalizeName(stripParenthetical(featureName))
  const exact = sections.find((section) => normalizeName(section.name) === base)
  if (exact !== undefined) {
    return exact
  }

  const includes = sections.find((section) => {
    const heading = normalizeName(section.name)
    return heading.includes(base) || base.includes(heading)
  })
  if (includes !== undefined) {
    return includes
  }

  const baseTokens = base.split(' ').filter((token) => token.length > 2)
  return sections.find((section) => {
    const headingTokens = new Set(normalizeName(section.name).split(' '))
    return baseTokens.length > 0 && baseTokens.every((token) => headingTokens.has(token))
  })
}

function splitTableLine(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function isTableSeparator(line) {
  const cells = splitTableLine(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

/** Split "A, B (x, y), C" without breaking a comma inside parentheses. */
function splitTopLevel(value) {
  const parts = []
  let current = ''
  let depth = 0

  for (const character of value) {
    if (character === '(') {
      depth += 1
    } else if (character === ')') {
      depth = Math.max(0, depth - 1)
    }

    if (character === ',' && depth === 0) {
      if (current.trim() !== '') {
        parts.push(current.trim())
      }
      current = ''
      continue
    }
    current += character
  }

  if (current.trim() !== '') {
    parts.push(current.trim())
  }
  return parts
}

function parseClassTable(table) {
  const lines = normalizeNewlines(table)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'))

  if (lines.length === 0) {
    throw new Error('Class table is empty')
  }

  const header = splitTableLine(lines[0])
  const featureIndex = header.findIndex((cell) => normalizeName(cell) === 'features')
  if (featureIndex === -1) {
    throw new Error(`Class table has no Features column: ${header.join(' | ')}`)
  }

  const rows = []
  for (const line of lines.slice(1)) {
    if (isTableSeparator(line)) {
      continue
    }
    const cells = splitTableLine(line)
    const levelMatch = /(\d{1,2})/.exec(cells[0] ?? '')
    const level = levelMatch === null ? 0 : Number(levelMatch[1])
    const featureCell = cells[featureIndex] ?? ''
    if (level < 1 || level > 20 || featureCell === '' || featureCell === '-') {
      continue
    }

    for (const rawName of splitTopLevel(featureCell)) {
      const name = rawName.trim()
      if (name === '' || name === '-' || PLACEHOLDER_FEATURE.test(name)) {
        continue
      }
      rows.push({ level, name })
    }
  }
  return rows
}

function parseFirstOrdinalLevel(text) {
  for (const match of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi)) {
    const level = Number(match[1])
    if (level >= 1 && level <= 20) {
      return level
    }
  }
  return null
}

function parseProficiencies(text) {
  const cleaned = normalizeNewlines(text)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\.\s*$/, '')
    .trim()
  if (cleaned === '' || /^none$/i.test(cleaned)) {
    return []
  }

  const values = cleaned
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '')
    .map((value) => sentenceCase(value))

  return [...new Set(values)]
}

function parseSavingThrows(text) {
  return normalizeNewlines(text)
    .split(',')
    .map((value) => ABILITY_BY_NAME[normalizeName(value)])
    .filter((value) => value !== undefined)
}

function parseSkillChoices(text) {
  // Open5e has a typo in the Fighter row: "Animal, Handling".
  const source = normalizeNewlines(text).replace(/Animal,\s*Handling/gi, 'Animal Handling')
  const countMatch = /choose\s+(?:any\s+)?(one|two|three|four|five|six)/i.exec(source)
  const count = countMatch === null ? 0 : WORD_NUMBERS[countMatch[1].toLowerCase()]

  if (/choose\s+any\b/i.test(source)) {
    return { count, options: [...SKILL_IDS] }
  }

  const fromMatch = /\bfrom\b/i.exec(source)
  const list = fromMatch === null ? source : source.slice(fromMatch.index + fromMatch[0].length)
  const options = []

  for (const part of list.split(/,|\band\b/i)) {
    const id = SKILL_BY_NAME.get(normalizeName(part))
    if (id !== undefined && !options.includes(id)) {
      options.push(id)
    }
  }

  return {
    count,
    options: options.length > 0 ? options : [...SKILL_IDS]
  }
}

function parseSpellcasting(rawClass) {
  const progression = SPELLCASTING_PROGRESSION[rawClass.slug]
  if (progression === undefined || progression === 'none') {
    return undefined
  }

  const ability = ABILITY_BY_NAME[normalizeName(rawClass.spellcasting_ability ?? '')]
  if (ability === undefined) {
    throw new Error(`Missing spellcasting ability for ${rawClass.slug}`)
  }

  return { ability, progression }
}

function createIdFactory() {
  const used = new Set()
  return (name, level) => {
    const base = slugify(stripParenthetical(name)) || slugify(name)
    let id = base
    if (used.has(id)) {
      id = `${base}-${level}`
    }
    let suffix = 2
    while (used.has(id)) {
      id = `${base}-${level}-${suffix}`
      suffix += 1
    }
    used.add(id)
    return id
  }
}

function buildClassFeatures(rawClass, sections) {
  const idFactory = createIdFactory()
  const tableRows = parseClassTable(rawClass.table)

  return tableRows.map(({ level, name }) => {
    const section = findSection(sections, name)
    let description = section?.description ?? ''
    if (description === '') {
      description = `SRD feature ${name}`
      warnings.push(`${rawClass.slug}: no description for "${name}" (level ${level})`)
    }

    return {
      id: idFactory(name, level),
      name,
      description,
      source: SOURCE,
      level,
      classId: rawClass.slug,
      action: 'passive',
      automation: GUIDED_FEATURES.test(name) ? 'guided' : 'reference'
    }
  })
}

function buildSubclass(rawClass, rawSubclass) {
  const sections = collectSections(rawSubclass.desc, 5)
  if (sections.length === 0) {
    throw new Error(`Subclass ${rawSubclass.slug} has no features`)
  }

  const fallbackLevels = SUBCLASS_FALLBACK_LEVELS[rawClass.slug] ?? []
  const idFactory = createIdFactory()

  const features = sections.map((section, index) => {
    const override =
      SUBCLASS_LEVEL_OVERRIDES[`${rawClass.slug}/${rawSubclass.slug}/${slugify(section.name)}`]
    const parsedLevel = parseFirstOrdinalLevel(section.description)
    const fallbackLevel = fallbackLevels[Math.min(index, fallbackLevels.length - 1)]
    const level = override ?? parsedLevel ?? fallbackLevel ?? 3
    if (override === undefined && parsedLevel === null) {
      warnings.push(
        `${rawClass.slug}/${rawSubclass.slug}: fallback level ${level} for "${section.name}"`
      )
    }

    return {
      id: idFactory(section.name, level),
      name: section.name,
      description: section.description === '' ? `SRD feature ${section.name}` : section.description,
      source: SOURCE,
      level,
      classId: rawClass.slug,
      subclassId: rawSubclass.slug,
      action: 'passive',
      automation: 'reference'
    }
  })

  return {
    id: rawSubclass.slug,
    name: rawSubclass.name,
    classId: rawClass.slug,
    source: SOURCE,
    license: LICENSE,
    features
  }
}

function buildClass(rawClass) {
  const sections = collectSections(rawClass.desc, 3)
  const features = buildClassFeatures(rawClass, sections)

  if (features.length === 0) {
    throw new Error(`Class ${rawClass.slug} has no features`)
  }

  const archetypes = (rawClass.archetypes ?? []).filter(
    (archetype) => archetype.document__slug === 'wotc-srd'
  )
  if (archetypes.length !== 1) {
    throw new Error(
      `Class ${rawClass.slug} should have exactly one wotc-srd subclass, got ${archetypes.length}`
    )
  }

  const definition = {
    id: rawClass.slug,
    name: rawClass.name,
    ruleset: RULESET,
    source: SOURCE,
    license: LICENSE,
    hitDie: Number(/d(\d+)/.exec(rawClass.hit_dice)?.[1] ?? 0),
    savingThrows: parseSavingThrows(rawClass.prof_saving_throws),
    armorProficiencies: parseProficiencies(rawClass.prof_armor),
    weaponProficiencies: parseProficiencies(rawClass.prof_weapons),
    toolProficiencies: parseProficiencies(rawClass.prof_tools),
    skillChoices: parseSkillChoices(rawClass.prof_skills),
    features,
    subclasses: [buildSubclass(rawClass, archetypes[0])]
  }

  const spellcasting = parseSpellcasting(rawClass)
  if (spellcasting !== undefined) {
    definition.spellcasting = spellcasting
  }

  return definition
}

const raw = JSON.parse(readFileSync(RAW_PATH, 'utf8').replace(/^\uFEFF/, ''))
if (!Array.isArray(raw.results) || raw.results.length !== 12) {
  throw new Error(`Expected 12 raw SRD classes, got ${raw.results?.length ?? 'none'}`)
}

const classes = raw.results.map(buildClass)

writeFileSync(OUT_PATH, `${JSON.stringify(classes, null, 2)}\n`, 'utf8')

console.log(`Wrote ${classes.length} classes to ${fileURLToPath(OUT_PATH)}`)
for (const classDef of classes) {
  const subclass = classDef.subclasses[0]
  console.log(
    `  ${classDef.id}: ${classDef.features.length} features, ` +
      `${subclass.id} (${subclass.features.length} subclass features)`
  )
}

if (warnings.length > 0) {
  console.warn(`\n${warnings.length} parser warning(s):`)
  for (const warning of warnings) {
    console.warn(`  - ${warning}`)
  }
}
