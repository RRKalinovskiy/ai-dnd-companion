import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Normalizes the Open5e SRD 5.1 spell dump into the shared `Spell` contract.
 *
 * The raw file is kept untouched. This script is deterministic: running it
 * twice produces byte-identical output.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const RAW_PATH = join(ROOT, 'src', 'content', 'srd', 'spells.raw.json')
const OUT_PATH = join(ROOT, 'src', 'content', 'srd', 'spells.normalized.json')

const MAX_DESCRIPTION = 10_000
const MAX_COMPONENTS = 6
const MAX_COMPONENT_LENGTH = 20
const MAX_CASTING_TIME = 60

/** SRD class names as they appear in Open5e's `dnd_class` field. */
const CLASS_SLUGS = new Map([
  ['Barbarian', 'barbarian'],
  ['Bard', 'bard'],
  ['Cleric', 'cleric'],
  ['Druid', 'druid'],
  ['Fighter', 'fighter'],
  ['Monk', 'monk'],
  ['Paladin', 'paladin'],
  ['Ranger', 'ranger'],
  ['Rogue', 'rogue'],
  ['Sorcerer', 'sorcerer'],
  ['Warlock', 'warlock'],
  ['Wizard', 'wizard']
])

/**
 * The Phase 0/1 pack already resolves these seven spells. Their effects are
 * copied verbatim so the SRD pack keeps the same engine behavior.
 */
const EFFECT_OVERRIDES = new Map([
  [
    'vicious-mockery',
    {
      automation: 'guided',
      effect: {
        kind: 'save',
        target: 'one',
        saveAbility: 'wis',
        damage: '2d4',
        damageType: 'psychic',
        halfOnSave: false,
        automation: 'full'
      }
    }
  ],
  [
    'healing-word',
    {
      automation: 'guided',
      effect: {
        kind: 'heal',
        target: 'one',
        heal: '1d4+3',
        upcastDice: '1d4',
        halfOnSave: false,
        automation: 'full'
      }
    }
  ],
  [
    'cure-wounds',
    {
      automation: 'guided',
      effect: {
        kind: 'heal',
        target: 'one',
        heal: '1d8+3',
        upcastDice: '1d8',
        halfOnSave: false,
        automation: 'full'
      }
    }
  ],
  [
    'guiding-bolt',
    {
      automation: 'guided',
      effect: {
        kind: 'attack',
        target: 'one',
        damage: '4d6',
        damageType: 'radiant',
        upcastDice: '1d6',
        halfOnSave: false,
        automation: 'full'
      }
    }
  ],
  [
    'shatter',
    {
      automation: 'guided',
      effect: {
        kind: 'save',
        target: 'all-enemies',
        saveAbility: 'con',
        damage: '3d8',
        damageType: 'thunder',
        upcastDice: '1d8',
        halfOnSave: true,
        automation: 'full'
      }
    }
  ],
  [
    'faerie-fire',
    {
      automation: 'guided',
      effect: {
        kind: 'save',
        target: 'all-enemies',
        saveAbility: 'dex',
        condition: 'faerie-fired',
        conditionDuration: 'minute',
        halfOnSave: false,
        automation: 'full'
      }
    }
  ],
  [
    'hypnotic-pattern',
    {
      automation: 'guided',
      effect: {
        kind: 'save',
        target: 'all-enemies',
        saveAbility: 'wis',
        condition: 'incapacitated',
        conditionDuration: 'minute',
        halfOnSave: false,
        automation: 'full'
      }
    }
  ]
])

function trimText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** Cuts at a word boundary so the result still ends in readable prose. */
function truncate(text, maxLength) {
  if (text.length <= maxLength) {
    return text
  }

  const cut = text.slice(0, maxLength - 1)
  const boundary = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'))
  const head = boundary > maxLength / 2 ? cut.slice(0, boundary) : cut
  return `${head.trimEnd()}…`
}

function normalizeComponents(value) {
  return trimText(value)
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .slice(0, MAX_COMPONENTS)
    .map((part) => part.slice(0, MAX_COMPONENT_LENGTH))
}

function normalizeClasses(value) {
  const ids = []
  for (const name of trimText(value).split(',')) {
    const slug = CLASS_SLUGS.get(name.trim())
    if (slug !== undefined && !ids.includes(slug)) {
      ids.push(slug)
    }
  }
  return ids
}

/**
 * Two SRD reactions carry their trigger inside `casting_time`, which exceeds
 * the 60-character contract limit. Keep the short form in `castingTime` and
 * move the full trigger into the description so no rules text is lost.
 */
function normalizeCastingTime(value) {
  const text = trimText(value) || '1 action'
  if (/^1 reaction\b/i.test(text)) {
    return { castingTime: '1 reaction', trigger: text }
  }
  return {
    castingTime:
      text.length <= MAX_CASTING_TIME ? text : truncate(text, MAX_CASTING_TIME),
    trigger: ''
  }
}

function normalizeSpell(raw) {
  const { castingTime, trigger } = normalizeCastingTime(raw.casting_time)
  const material = trimText(raw.material)
  const higherLevel = trimText(raw.higher_level)

  const descriptionParts = [trimText(raw.desc)]
  if (higherLevel.length > 0) {
    descriptionParts.push(`На больших уровнях: ${higherLevel}`)
  }
  if (material.length > 0) {
    descriptionParts.push(`Материальный компонент: ${material}`)
  }
  if (trigger.length > 0) {
    descriptionParts.push(`Триггер: ${trigger}`)
  }

  const override = EFFECT_OVERRIDES.get(raw.slug)

  const spell = {
    id: raw.slug,
    name: raw.name,
    level: raw.level_int,
    school: raw.school,
    castingTime,
    range: raw.range,
    components: normalizeComponents(raw.components),
    duration: raw.duration,
    concentration:
      raw.concentration === 'yes' || raw.requires_concentration === true,
    description: truncate(descriptionParts.filter(Boolean).join('\n\n'), MAX_DESCRIPTION),
    automation: override?.automation ?? 'reference',
    ...(override !== undefined ? { effect: override.effect } : {}),
    classes: normalizeClasses(raw.dnd_class)
  }

  return spell
}

function main() {
  const rawText = readFileSync(RAW_PATH, 'utf8').replace(/^\uFEFF/, '')
  const raw = JSON.parse(rawText)
  if (!Array.isArray(raw.results)) {
    throw new Error(`Unexpected raw spell file shape: ${RAW_PATH}`)
  }

  const spells = raw.results.map(normalizeSpell)
  writeFileSync(OUT_PATH, `${JSON.stringify(spells, null, 2)}\n`, 'utf8')

  const withEffects = spells.filter((spell) => spell.effect !== undefined).length
  const withClasses = spells.filter((spell) => spell.classes.length > 0).length
  console.log(
    `Normalized ${spells.length} spells (${withEffects} effects, ${withClasses} with classes) -> ${OUT_PATH}`
  )
}

main()
