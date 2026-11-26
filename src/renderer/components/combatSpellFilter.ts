import type { Spell } from '@shared/contracts'

import { castCost } from './spellRules'

/**
 * Combat-only spell filter for the in-combat hotbar.
 *
 * The SRD pack stores utility/ritual/research spells as `reference` entries
 * without a structured effect. The hotbar should not spend a slot on Detect
 * Magic or Identify mid-fight, so this module keeps the bar to spells that can
 * change a fight: damage, attacks, saves, healing, conditions, control, and
 * defensive combat buffs.
 *
 * Decisions are intentionally explicit for the known SRD offenders, then
 * fall back to the spell effect and its own rules text. A spell with a
 * structured effect is always combat-relevant (including `utility` effects
 * such as Shield, which the engine already models). For effect-less spells the
 * description must mention combat rules (damage, attack, save, HP, a
 * condition, AC/resistance) and must not look like a detection/ritual tool.
 */

/** Explicit utility/ritual/research spells that must never reach the bar. */
export const EXCLUDED_SPELL_IDS: ReadonlySet<string> = new Set([
  'alarm',
  'animal-messenger',
  'beast-sense',
  'comprehend-languages',
  'create-or-destroy-water',
  'detect-evil-and-good',
  'detect-magic',
  'detect-poison-and-disease',
  'detect-thoughts',
  'feign-death',
  'find-familiar',
  'find-steed',
  'find-traps',
  'gentle-repose',
  'identify',
  'illusory-script',
  'jump',
  'light',
  'longstrider',
  'mage-hand',
  'magic-mouth',
  'message',
  'minor-illusion',
  'prestidigitation',
  'purify-food-and-drink',
  'silent-image',
  'speak-with-animals',
  'speak-with-plants',
  'thaumaturgy',
  'tiny-hut',
  'druidcraft',
  'unseen-servant'
])

/** Id families that are exploratory/utility by construction. */
export const EXCLUDED_SPELL_PATTERNS: readonly RegExp[] = [
  /^detect-/,
  /^locate-/,
  /^find-/,
  /^commune/,
  /^contact-other-plane$/,
  /^speak-with-/
]

/**
 * Combat buffs/control that may not contain an obvious damage keyword but must
 * stay available. These are also the effects a player expects to use in a
 * fight (Shield, Counterspell, mobility or anti-control).
 */
export const EXPLICIT_COMBAT_SPELL_IDS: ReadonlySet<string> = new Set([
  'absorb-elements',
  'animate-dead',
  'blur',
  'charm-person',
  'counterspell',
  'dominate-beast',
  'dominate-monster',
  'dominate-person',
  'darkness',
  'dimension-door',
  'dispel-magic',
  'expeditious-retreat',
  'feather-fall',
  'fly',
  'fog-cloud',
  'forcecage',
  'freedom-of-movement',
  'greater-invisibility',
  'haste',
  'invisibility',
  'levitate',
  'mage-armor',
  'mirror-image',
  'misty-step',
  'see-invisibility',
  'shield',
  'shield-of-faith',
  'silence',
  'sleet-storm',
  'slow',
  'suggestion',
  'telekinesis',
  'true-seeing',
  'wall-of-force'
])

const COMBAT_TEXT_PATTERNS: readonly RegExp[] = [
  /\bdamage\b/,
  /\battack(?:s| roll| rolls)?\b/,
  /\bsaving throw/,
  /\bhit points?\b/,
  /\bheal(?:s|ed|ing)?\b/,
  /\bregain(?:s|ed)?\b/,
  /\bcharmed\b/,
  /\bfrightened\b/,
  /\bstunned\b/,
  /\bparalyzed\b/,
  /\bpoisoned\b/,
  /\bblinded\b/,
  /\bdeafened\b/,
  /\bprone\b/,
  /\brestrained\b/,
  /\bincapacitated\b/,
  /\bunconscious\b/,
  /\badvantage\b/,
  /\bdisadvantage\b/,
  /\barmor class\b/,
  /\bac\b/,
  /\bresistance\b/,
  /\bimmun(?:e|ity)\b/,
  /\bprotect(?:s|ed|ion)?\b/,
  /\bshield\b/,
  /\bnegate\b/,
  /\binterrupt\b/,
  /\bdispel\b/,
  /\bcounterspell\b/,
  /\bstrike\b/,
  /\bweapon\b/,
  /\bobscured\b/,
  /\bdarkness\b/
]

const UTILITY_TEXT_PATTERNS: readonly RegExp[] = [
  /\bdetect(?:s|ed|ion)?\b/,
  /\blocate\b/,
  /\bidentify\b/,
  /\bcomprehend\b/,
  /\bunderstand\b/,
  /\bcommunicat(?:e|es|ion)\b/,
  /\bmessage\b/,
  /\bwhisper\b/,
  /\bharmless\b/,
  /\bsensory effect\b/,
  /\billusion\b/,
  /\britual\b/,
  /\balarm\b/,
  /\bservant\b/,
  /\btraps?\b/,
  /\bpresence of magic\b/,
  /\bproperties\b/,
  /\byou learn\b/,
  /\byou sense\b/
]

function matchesAny(text: string, patterns: readonly RegExp[]): number {
  let count = 0
  for (const pattern of patterns) {
    if (pattern.test(text)) count += 1
  }
  return count
}

/**
 * True when the spell belongs on the combat hotbar. Pure and id-stable; the
 * full `SpellPanel` intentionally keeps showing every known spell.
 */
export function isCombatSpell(spell: Spell): boolean {
  const id = spell.id.trim().toLowerCase()

  if (EXPLICIT_COMBAT_SPELL_IDS.has(id)) return true
  if (EXCLUDED_SPELL_IDS.has(id)) return false
  if (EXCLUDED_SPELL_PATTERNS.some((pattern) => pattern.test(id))) return false

  // A fully automated attack/save/heal/condition effect is a fight hook by
  // construction. Utility effects still need combat wording unless the engine
  // already resolves them (Shield-style `automation: 'full'`).
  if (spell.effect !== undefined) {
    if (spell.effect.kind !== 'utility' || spell.effect.automation === 'full') {
      return true
    }
  }

  const text = `${spell.name}\n${spell.description}`.toLowerCase()
  const combatMatches = matchesAny(text, COMBAT_TEXT_PATTERNS)
  if (combatMatches === 0) return false

  const utilityMatches = matchesAny(text, UTILITY_TEXT_PATTERNS)
  if (utilityMatches >= combatMatches) return false

  // Long ritual-like casts need strong combat evidence; a single ambiguous
  // keyword is not enough outside the action/reaction economy.
  if (castCost(spell.castingTime) === 'other' && combatMatches < 3) {
    return false
  }

  return true
}

/** Stable-order filter used by the hotbar model. */
export function filterCombatSpells(spells: readonly Spell[]): Spell[] {
  return spells.filter(isCombatSpell)
}
