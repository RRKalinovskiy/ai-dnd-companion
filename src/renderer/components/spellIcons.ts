/**
 * Spell artwork registry.
 *
 * The 47 PNG files in `assets/spells/` are the only icons used by the 319
 * SRD spells in `pack-2014`. The source names and the per-spell fit come from
 * `assets/incoming/spell-icons/spell-icon-map.json`; the licence is recorded in
 * `assets/spells/README.md` and `docs/asset-sources.md`.
 *
 * Unknown ids (homebrew spells) deliberately return `null`: the combat bar
 * renders a neutral rune fallback instead of borrowing an unrelated icon.
 */

import iconC23_01_fireball from '../assets/spells/C23_01_fireball.png'
import iconC23_02_pillar_of_fire from '../assets/spells/C23_02_pillar_of_fire.png'
import iconC23_03_ice_lance from '../assets/spells/C23_03_ice_lance.png'
import iconC23_04_blizzard from '../assets/spells/C23_04_blizzard.png'
import iconC23_05_lightning_bolt from '../assets/spells/C23_05_lightning_bolt.png'
import iconC23_06_thundercloud from '../assets/spells/C23_06_thundercloud.png'
import iconC23_07_wind_blade from '../assets/spells/C23_07_wind_blade.png'
import iconC23_08_tornado from '../assets/spells/C23_08_tornado.png'
import iconC23_09_stone_spike from '../assets/spells/C23_09_stone_spike.png'
import iconC23_10_earth_crack from '../assets/spells/C23_10_earth_crack.png'
import iconC23_11_water_vortex from '../assets/spells/C23_11_water_vortex.png'
import iconC23_12_arrow_of_light from '../assets/spells/C23_12_arrow_of_light.png'
import iconC23_13_dark_orb from '../assets/spells/C23_13_dark_orb.png'
import iconC23_14_meteor from '../assets/spells/C23_14_meteor.png'
import iconC23_15_prism_beam from '../assets/spells/C23_15_prism_beam.png'
import iconC23_16_ash_mist from '../assets/spells/C23_16_ash_mist.png'
import iconC24_01_heal from '../assets/spells/C24_01_heal.png'
import iconC24_02_group_heal from '../assets/spells/C24_02_group_heal.png'
import iconC24_03_revive from '../assets/spells/C24_03_revive.png'
import iconC24_04_cure_poison from '../assets/spells/C24_04_cure_poison.png'
import iconC24_05_defense_up from '../assets/spells/C24_05_defense_up.png'
import iconC24_06_attack_up from '../assets/spells/C24_06_attack_up.png'
import iconC24_07_haste from '../assets/spells/C24_07_haste.png'
import iconC24_08_magic_up from '../assets/spells/C24_08_magic_up.png'
import iconC24_09_barrier from '../assets/spells/C24_09_barrier.png'
import iconC24_10_reflect from '../assets/spells/C24_10_reflect.png'
import iconC24_11_stealth from '../assets/spells/C24_11_stealth.png'
import iconC24_12_appraise from '../assets/spells/C24_12_appraise.png'
import iconC24_13_teleport from '../assets/spells/C24_13_teleport.png'
import iconC24_14_levitate from '../assets/spells/C24_14_levitate.png'
import iconC24_15_blessing from '../assets/spells/C24_15_blessing.png'
import iconC24_16_prism_blessing from '../assets/spells/C24_16_prism_blessing.png'
import iconC25_01_poison from '../assets/spells/C25_01_poison.png'
import iconC25_02_paralysis from '../assets/spells/C25_02_paralysis.png'
import iconC25_03_sleep from '../assets/spells/C25_03_sleep.png'
import iconC25_04_confusion from '../assets/spells/C25_04_confusion.png'
import iconC25_05_silence from '../assets/spells/C25_05_silence.png'
import iconC25_06_blind from '../assets/spells/C25_06_blind.png'
import iconC25_07_curse from '../assets/spells/C25_07_curse.png'
import iconC25_08_charm from '../assets/spells/C25_08_charm.png'
import iconC25_10_burn from '../assets/spells/C25_10_burn.png'
import iconC25_11_petrify from '../assets/spells/C25_11_petrify.png'
import iconC25_12_weaken from '../assets/spells/C25_12_weaken.png'
import iconC25_13_fear from '../assets/spells/C25_13_fear.png'
import iconC25_14_colorless from '../assets/spells/C25_14_colorless.png'
import iconC25_15_regeneration from '../assets/spells/C25_15_regeneration.png'
import iconC25_16_focus from '../assets/spells/C25_16_focus.png'

export type SpellIconFit = 'exact' | 'strong' | 'weak' | 'gap'

export interface SpellIconAsset {
  /** Bundler URL for the 128?128 transparent PNG. */
  src: string
  /** Colorless Lab source id, kept for provenance and alt text. */
  iconId: string
  /** How closely the source image matches the spell concept. */
  fit: SpellIconFit
}

const iconSources = {
  C23_01_fireball: iconC23_01_fireball,
  C23_02_pillar_of_fire: iconC23_02_pillar_of_fire,
  C23_03_ice_lance: iconC23_03_ice_lance,
  C23_04_blizzard: iconC23_04_blizzard,
  C23_05_lightning_bolt: iconC23_05_lightning_bolt,
  C23_06_thundercloud: iconC23_06_thundercloud,
  C23_07_wind_blade: iconC23_07_wind_blade,
  C23_08_tornado: iconC23_08_tornado,
  C23_09_stone_spike: iconC23_09_stone_spike,
  C23_10_earth_crack: iconC23_10_earth_crack,
  C23_11_water_vortex: iconC23_11_water_vortex,
  C23_12_arrow_of_light: iconC23_12_arrow_of_light,
  C23_13_dark_orb: iconC23_13_dark_orb,
  C23_14_meteor: iconC23_14_meteor,
  C23_15_prism_beam: iconC23_15_prism_beam,
  C23_16_ash_mist: iconC23_16_ash_mist,
  C24_01_heal: iconC24_01_heal,
  C24_02_group_heal: iconC24_02_group_heal,
  C24_03_revive: iconC24_03_revive,
  C24_04_cure_poison: iconC24_04_cure_poison,
  C24_05_defense_up: iconC24_05_defense_up,
  C24_06_attack_up: iconC24_06_attack_up,
  C24_07_haste: iconC24_07_haste,
  C24_08_magic_up: iconC24_08_magic_up,
  C24_09_barrier: iconC24_09_barrier,
  C24_10_reflect: iconC24_10_reflect,
  C24_11_stealth: iconC24_11_stealth,
  C24_12_appraise: iconC24_12_appraise,
  C24_13_teleport: iconC24_13_teleport,
  C24_14_levitate: iconC24_14_levitate,
  C24_15_blessing: iconC24_15_blessing,
  C24_16_prism_blessing: iconC24_16_prism_blessing,
  C25_01_poison: iconC25_01_poison,
  C25_02_paralysis: iconC25_02_paralysis,
  C25_03_sleep: iconC25_03_sleep,
  C25_04_confusion: iconC25_04_confusion,
  C25_05_silence: iconC25_05_silence,
  C25_06_blind: iconC25_06_blind,
  C25_07_curse: iconC25_07_curse,
  C25_08_charm: iconC25_08_charm,
  C25_10_burn: iconC25_10_burn,
  C25_11_petrify: iconC25_11_petrify,
  C25_12_weaken: iconC25_12_weaken,
  C25_13_fear: iconC25_13_fear,
  C25_14_colorless: iconC25_14_colorless,
  C25_15_regeneration: iconC25_15_regeneration,
  C25_16_focus: iconC25_16_focus,
} as const

export type SpellIconId = keyof typeof iconSources

function asset(iconId: SpellIconId, fit: SpellIconFit): SpellIconAsset {
  return { src: iconSources[iconId], iconId, fit }
}

/** Stable spell id ? icon. One source image may serve several spells. */
export const spellIcons: Record<string, SpellIconAsset> = {
  'acid-arrow': asset('C25_01_poison', 'gap'),
  'acid-splash': asset('C25_01_poison', 'gap'),
  'aid': asset('C24_15_blessing', 'strong'),
  'alarm': asset('C24_09_barrier', 'gap'),
  'alter-self': asset('C24_08_magic_up', 'strong'),
  'animal-friendship': asset('C25_08_charm', 'strong'),
  'animal-messenger': asset('C25_08_charm', 'gap'),
  'animal-shapes': asset('C24_08_magic_up', 'strong'),
  'animate-dead': asset('C23_13_dark_orb', 'gap'),
  'animate-objects': asset('C24_08_magic_up', 'gap'),
  'antilife-shell': asset('C24_09_barrier', 'strong'),
  'antimagic-field': asset('C24_09_barrier', 'strong'),
  'antipathysympathy': asset('C25_08_charm', 'strong'),
  'arcane-eye': asset('C24_12_appraise', 'strong'),
  'arcane-hand': asset('C23_15_prism_beam', 'strong'),
  'arcane-lock': asset('C24_09_barrier', 'strong'),
  'arcane-sword': asset('C24_06_attack_up', 'strong'),
  'arcanists-magic-aura': asset('C25_14_colorless', 'gap'),
  'astral-projection': asset('C24_13_teleport', 'strong'),
  'augury': asset('C24_12_appraise', 'strong'),
  'awaken': asset('C24_08_magic_up', 'strong'),
  'bane': asset('C25_12_weaken', 'strong'),
  'banishment': asset('C24_13_teleport', 'strong'),
  'barkskin': asset('C24_05_defense_up', 'strong'),
  'beacon-of-hope': asset('C24_15_blessing', 'exact'),
  'bestow-curse': asset('C25_07_curse', 'exact'),
  'black-tentacles': asset('C25_02_paralysis', 'strong'),
  'blade-barrier': asset('C23_07_wind_blade', 'strong'),
  'bless': asset('C24_15_blessing', 'exact'),
  'blight': asset('C23_13_dark_orb', 'exact'),
  'blindnessdeafness': asset('C25_06_blind', 'exact'),
  'blink': asset('C24_13_teleport', 'strong'),
  'blur': asset('C25_14_colorless', 'strong'),
  'branding-smite': asset('C23_12_arrow_of_light', 'strong'),
  'burning-hands': asset('C23_01_fireball', 'strong'),
  'call-lightning': asset('C23_06_thundercloud', 'strong'),
  'calm-emotions': asset('C25_08_charm', 'strong'),
  'chain-lightning': asset('C23_05_lightning_bolt', 'exact'),
  'charm-person': asset('C25_08_charm', 'exact'),
  'chill-touch': asset('C23_13_dark_orb', 'exact'),
  'circle-of-death': asset('C23_13_dark_orb', 'exact'),
  'clairvoyance': asset('C24_12_appraise', 'strong'),
  'clone': asset('C25_14_colorless', 'strong'),
  'cloudkill': asset('C25_01_poison', 'exact'),
  'color-spray': asset('C24_16_prism_blessing', 'strong'),
  'command': asset('C25_08_charm', 'strong'),
  'commune': asset('C24_12_appraise', 'exact'),
  'commune-with-nature': asset('C24_12_appraise', 'strong'),
  'comprehend-languages': asset('C24_12_appraise', 'strong'),
  'compulsion': asset('C25_08_charm', 'strong'),
  'cone-of-cold': asset('C23_04_blizzard', 'exact'),
  'confusion': asset('C25_04_confusion', 'exact'),
  'conjure-animals': asset('C24_13_teleport', 'gap'),
  'conjure-celestial': asset('C24_16_prism_blessing', 'gap'),
  'conjure-elemental': asset('C24_13_teleport', 'gap'),
  'conjure-fey': asset('C24_13_teleport', 'gap'),
  'conjure-minor-elementals': asset('C24_13_teleport', 'gap'),
  'conjure-woodland-beings': asset('C24_13_teleport', 'gap'),
  'contact-other-plane': asset('C24_12_appraise', 'strong'),
  'contagion': asset('C25_01_poison', 'strong'),
  'contingency': asset('C25_16_focus', 'gap'),
  'continual-flame': asset('C25_10_burn', 'exact'),
  'control-water': asset('C23_11_water_vortex', 'exact'),
  'control-weather': asset('C23_08_tornado', 'strong'),
  'counterspell': asset('C24_10_reflect', 'exact'),
  'create-food-and-water': asset('C24_02_group_heal', 'strong'),
  'create-or-destroy-water': asset('C23_11_water_vortex', 'strong'),
  'create-undead': asset('C23_13_dark_orb', 'gap'),
  'creation': asset('C25_16_focus', 'gap'),
  'cure-wounds': asset('C24_01_heal', 'exact'),
  'dancing-lights': asset('C23_12_arrow_of_light', 'strong'),
  'darkness': asset('C23_16_ash_mist', 'strong'),
  'darkvision': asset('C25_16_focus', 'gap'),
  'daylight': asset('C23_12_arrow_of_light', 'exact'),
  'death-ward': asset('C24_05_defense_up', 'strong'),
  'delayed-blast-fireball': asset('C23_01_fireball', 'exact'),
  'demiplane': asset('C24_13_teleport', 'gap'),
  'detect-evil-and-good': asset('C24_12_appraise', 'strong'),
  'detect-magic': asset('C24_12_appraise', 'exact'),
  'detect-poison-and-disease': asset('C24_12_appraise', 'strong'),
  'detect-thoughts': asset('C24_12_appraise', 'strong'),
  'dimension-door': asset('C24_13_teleport', 'exact'),
  'disguise-self': asset('C25_14_colorless', 'gap'),
  'disintegrate': asset('C23_15_prism_beam', 'strong'),
  'dispel-evil-and-good': asset('C24_10_reflect', 'strong'),
  'dispel-magic': asset('C24_10_reflect', 'exact'),
  'divination': asset('C24_12_appraise', 'exact'),
  'divine-favor': asset('C24_06_attack_up', 'strong'),
  'divine-word': asset('C23_12_arrow_of_light', 'strong'),
  'dominate-beast': asset('C25_08_charm', 'exact'),
  'dominate-monster': asset('C25_08_charm', 'exact'),
  'dominate-person': asset('C25_08_charm', 'exact'),
  'dream': asset('C25_03_sleep', 'strong'),
  'druidcraft': asset('C25_16_focus', 'weak'),
  'earthquake': asset('C23_10_earth_crack', 'exact'),
  'eldritch-blast': asset('C23_15_prism_beam', 'strong'),
  'enhance-ability': asset('C24_08_magic_up', 'strong'),
  'enlargereduce': asset('C24_08_magic_up', 'strong'),
  'entangle': asset('C25_02_paralysis', 'strong'),
  'enthrall': asset('C25_08_charm', 'strong'),
  'etherealness': asset('C24_13_teleport', 'strong'),
  'expeditious-retreat': asset('C24_07_haste', 'strong'),
  'eyebite': asset('C23_13_dark_orb', 'gap'),
  'fabricate': asset('C25_16_focus', 'gap'),
  'faerie-fire': asset('C24_16_prism_blessing', 'strong'),
  'faithful-hound': asset('C24_13_teleport', 'gap'),
  'false-life': asset('C24_01_heal', 'strong'),
  'fear': asset('C25_13_fear', 'exact'),
  'feather-fall': asset('C24_14_levitate', 'strong'),
  'feeblemind': asset('C25_04_confusion', 'strong'),
  'find-familiar': asset('C24_13_teleport', 'gap'),
  'find-steed': asset('C24_13_teleport', 'gap'),
  'find-the-path': asset('C24_12_appraise', 'exact'),
  'find-traps': asset('C24_12_appraise', 'exact'),
  'finger-of-death': asset('C23_13_dark_orb', 'exact'),
  'fire-bolt': asset('C23_01_fireball', 'exact'),
  'fire-shield': asset('C24_05_defense_up', 'strong'),
  'fire-storm': asset('C23_02_pillar_of_fire', 'exact'),
  'fireball': asset('C23_01_fireball', 'exact'),
  'flame-blade': asset('C24_06_attack_up', 'strong'),
  'flame-strike': asset('C23_02_pillar_of_fire', 'exact'),
  'flaming-sphere': asset('C23_01_fireball', 'strong'),
  'flesh-to-stone': asset('C25_11_petrify', 'exact'),
  'floating-disk': asset('C25_16_focus', 'gap'),
  'fly': asset('C24_14_levitate', 'exact'),
  'fog-cloud': asset('C23_16_ash_mist', 'exact'),
  'forbiddance': asset('C24_09_barrier', 'strong'),
  'forcecage': asset('C24_09_barrier', 'exact'),
  'foresight': asset('C24_12_appraise', 'strong'),
  'freedom-of-movement': asset('C24_07_haste', 'strong'),
  'freezing-sphere': asset('C23_04_blizzard', 'strong'),
  'gaseous-form': asset('C25_14_colorless', 'strong'),
  'gate': asset('C24_13_teleport', 'exact'),
  'geas': asset('C25_08_charm', 'strong'),
  'gentle-repose': asset('C24_03_revive', 'strong'),
  'giant-insect': asset('C24_08_magic_up', 'strong'),
  'glibness': asset('C25_08_charm', 'strong'),
  'globe-of-invulnerability': asset('C24_09_barrier', 'exact'),
  'glyph-of-warding': asset('C24_09_barrier', 'strong'),
  'goodberry': asset('C24_01_heal', 'strong'),
  'grease': asset('C25_02_paralysis', 'gap'),
  'greater-invisibility': asset('C24_11_stealth', 'exact'),
  'greater-restoration': asset('C24_04_cure_poison', 'exact'),
  'guardian-of-faith': asset('C24_15_blessing', 'strong'),
  'guards-and-wards': asset('C24_09_barrier', 'strong'),
  'guidance': asset('C24_15_blessing', 'strong'),
  'guiding-bolt': asset('C23_12_arrow_of_light', 'exact'),
  'gust-of-wind': asset('C23_07_wind_blade', 'strong'),
  'hallow': asset('C24_15_blessing', 'strong'),
  'hallucinatory-terrain': asset('C25_14_colorless', 'gap'),
  'harm': asset('C23_13_dark_orb', 'exact'),
  'haste': asset('C24_07_haste', 'exact'),
  'heal': asset('C24_01_heal', 'exact'),
  'healing-word': asset('C24_01_heal', 'exact'),
  'heat-metal': asset('C25_10_burn', 'exact'),
  'hellish-rebuke': asset('C23_01_fireball', 'strong'),
  'heroes-feast': asset('C24_02_group_heal', 'strong'),
  'heroism': asset('C24_05_defense_up', 'strong'),
  'hideous-laughter': asset('C25_04_confusion', 'strong'),
  'hold-monster': asset('C25_02_paralysis', 'exact'),
  'hold-person': asset('C25_02_paralysis', 'exact'),
  'holy-aura': asset('C24_15_blessing', 'exact'),
  'hunters-mark': asset('C24_06_attack_up', 'strong'),
  'hypnotic-pattern': asset('C25_04_confusion', 'strong'),
  'ice-storm': asset('C23_04_blizzard', 'exact'),
  'identify': asset('C24_12_appraise', 'exact'),
  'illusory-script': asset('C25_14_colorless', 'gap'),
  'imprisonment': asset('C24_09_barrier', 'strong'),
  'incendiary-cloud': asset('C23_16_ash_mist', 'strong'),
  'inflict-wounds': asset('C23_13_dark_orb', 'exact'),
  'insect-plague': asset('C23_16_ash_mist', 'gap'),
  'instant-summons': asset('C24_13_teleport', 'gap'),
  'invisibility': asset('C24_11_stealth', 'exact'),
  'irresistible-dance': asset('C25_04_confusion', 'strong'),
  'jump': asset('C24_14_levitate', 'strong'),
  'knock': asset('C25_16_focus', 'gap'),
  'legend-lore': asset('C24_12_appraise', 'exact'),
  'lesser-restoration': asset('C24_04_cure_poison', 'exact'),
  'levitate': asset('C24_14_levitate', 'exact'),
  'light': asset('C23_12_arrow_of_light', 'exact'),
  'lightning-bolt': asset('C23_05_lightning_bolt', 'exact'),
  'locate-animals-or-plants': asset('C24_12_appraise', 'strong'),
  'locate-creature': asset('C24_12_appraise', 'strong'),
  'locate-object': asset('C24_12_appraise', 'strong'),
  'longstrider': asset('C24_07_haste', 'strong'),
  'mage-armor': asset('C24_05_defense_up', 'strong'),
  'mage-hand': asset('C25_16_focus', 'gap'),
  'magic-circle': asset('C24_09_barrier', 'strong'),
  'magic-jar': asset('C23_13_dark_orb', 'gap'),
  'magic-missile': asset('C23_15_prism_beam', 'strong'),
  'magic-mouth': asset('C25_16_focus', 'gap'),
  'magic-weapon': asset('C24_06_attack_up', 'exact'),
  'magnificent-mansion': asset('C24_09_barrier', 'gap'),
  'major-image': asset('C25_14_colorless', 'gap'),
  'mass-cure-wounds': asset('C24_02_group_heal', 'exact'),
  'mass-heal': asset('C24_02_group_heal', 'exact'),
  'mass-healing-word': asset('C24_02_group_heal', 'exact'),
  'mass-suggestion': asset('C25_08_charm', 'exact'),
  'maze': asset('C25_04_confusion', 'strong'),
  'meld-into-stone': asset('C23_09_stone_spike', 'strong'),
  'mending': asset('C25_16_focus', 'gap'),
  'message': asset('C25_16_focus', 'gap'),
  'meteor-swarm': asset('C23_14_meteor', 'exact'),
  'mind-blank': asset('C24_05_defense_up', 'strong'),
  'minor-illusion': asset('C25_14_colorless', 'gap'),
  'mirage-arcane': asset('C25_14_colorless', 'gap'),
  'mirror-image': asset('C25_14_colorless', 'strong'),
  'mislead': asset('C25_14_colorless', 'gap'),
  'misty-step': asset('C24_13_teleport', 'exact'),
  'modify-memory': asset('C25_08_charm', 'strong'),
  'moonbeam': asset('C23_12_arrow_of_light', 'strong'),
  'move-earth': asset('C23_10_earth_crack', 'exact'),
  'nondetection': asset('C24_11_stealth', 'strong'),
  'pass-without-trace': asset('C24_11_stealth', 'exact'),
  'passwall': asset('C23_09_stone_spike', 'strong'),
  'phantasmal-killer': asset('C25_13_fear', 'strong'),
  'phantom-steed': asset('C24_13_teleport', 'gap'),
  'planar-ally': asset('C24_13_teleport', 'gap'),
  'planar-binding': asset('C24_09_barrier', 'strong'),
  'plane-shift': asset('C24_13_teleport', 'exact'),
  'plant-growth': asset('C23_10_earth_crack', 'gap'),
  'poison-spray': asset('C25_01_poison', 'exact'),
  'polymorph': asset('C24_08_magic_up', 'strong'),
  'power-word-kill': asset('C23_13_dark_orb', 'strong'),
  'power-word-stun': asset('C25_02_paralysis', 'exact'),
  'prayer-of-healing': asset('C24_02_group_heal', 'strong'),
  'prestidigitation': asset('C25_16_focus', 'weak'),
  'prismatic-spray': asset('C23_15_prism_beam', 'exact'),
  'prismatic-wall': asset('C23_15_prism_beam', 'exact'),
  'private-sanctum': asset('C24_09_barrier', 'gap'),
  'produce-flame': asset('C25_10_burn', 'exact'),
  'programmed-illusion': asset('C25_14_colorless', 'gap'),
  'project-image': asset('C25_14_colorless', 'strong'),
  'protection-from-energy': asset('C24_05_defense_up', 'exact'),
  'protection-from-evil-and-good': asset('C24_09_barrier', 'strong'),
  'protection-from-poison': asset('C24_04_cure_poison', 'strong'),
  'purify-food-and-drink': asset('C24_04_cure_poison', 'strong'),
  'raise-dead': asset('C24_03_revive', 'exact'),
  'ray-of-enfeeblement': asset('C25_12_weaken', 'exact'),
  'ray-of-frost': asset('C23_03_ice_lance', 'exact'),
  'regenerate': asset('C25_15_regeneration', 'exact'),
  'reincarnate': asset('C24_03_revive', 'strong'),
  'remove-curse': asset('C25_07_curse', 'strong'),
  'resilient-sphere': asset('C24_09_barrier', 'strong'),
  'resistance': asset('C24_05_defense_up', 'strong'),
  'resurrection': asset('C24_03_revive', 'exact'),
  'reverse-gravity': asset('C24_14_levitate', 'strong'),
  'revivify': asset('C24_03_revive', 'exact'),
  'rope-trick': asset('C25_16_focus', 'gap'),
  'sacred-flame': asset('C23_12_arrow_of_light', 'exact'),
  'sanctuary': asset('C24_09_barrier', 'strong'),
  'scorching-ray': asset('C23_01_fireball', 'strong'),
  'scrying': asset('C24_12_appraise', 'exact'),
  'secret-chest': asset('C25_16_focus', 'gap'),
  'see-invisibility': asset('C24_12_appraise', 'strong'),
  'seeming': asset('C25_14_colorless', 'strong'),
  'sending': asset('C25_16_focus', 'gap'),
  'sequester': asset('C24_11_stealth', 'gap'),
  'shapechange': asset('C24_08_magic_up', 'strong'),
  'shatter': asset('C23_06_thundercloud', 'strong'),
  'shield': asset('C24_09_barrier', 'exact'),
  'shield-of-faith': asset('C24_05_defense_up', 'exact'),
  'shillelagh': asset('C24_06_attack_up', 'strong'),
  'shocking-grasp': asset('C23_05_lightning_bolt', 'exact'),
  'silence': asset('C25_05_silence', 'exact'),
  'silent-image': asset('C25_14_colorless', 'gap'),
  'simulacrum': asset('C25_14_colorless', 'strong'),
  'sleep': asset('C25_03_sleep', 'exact'),
  'sleet-storm': asset('C23_04_blizzard', 'exact'),
  'slow': asset('C25_12_weaken', 'strong'),
  'spare-the-dying': asset('C24_03_revive', 'strong'),
  'speak-with-animals': asset('C25_16_focus', 'gap'),
  'speak-with-dead': asset('C24_12_appraise', 'strong'),
  'speak-with-plants': asset('C25_16_focus', 'gap'),
  'spider-climb': asset('C24_14_levitate', 'strong'),
  'spike-growth': asset('C23_10_earth_crack', 'strong'),
  'spirit-guardians': asset('C24_15_blessing', 'strong'),
  'spiritual-weapon': asset('C24_06_attack_up', 'strong'),
  'stinking-cloud': asset('C25_01_poison', 'strong'),
  'stone-shape': asset('C23_09_stone_spike', 'strong'),
  'stoneskin': asset('C24_05_defense_up', 'exact'),
  'storm-of-vengeance': asset('C23_06_thundercloud', 'exact'),
  'suggestion': asset('C25_08_charm', 'strong'),
  'sunbeam': asset('C23_12_arrow_of_light', 'exact'),
  'sunburst': asset('C23_12_arrow_of_light', 'exact'),
  'symbol': asset('C24_09_barrier', 'strong'),
  'telekinesis': asset('C23_15_prism_beam', 'strong'),
  'telepathic-bond': asset('C25_16_focus', 'gap'),
  'teleport': asset('C24_13_teleport', 'exact'),
  'teleportation-circle': asset('C24_13_teleport', 'exact'),
  'thaumaturgy': asset('C25_16_focus', 'weak'),
  'thunderwave': asset('C23_06_thundercloud', 'strong'),
  'time-stop': asset('C24_07_haste', 'gap'),
  'tiny-hut': asset('C24_09_barrier', 'gap'),
  'tongues': asset('C24_12_appraise', 'strong'),
  'transport-via-plants': asset('C24_13_teleport', 'strong'),
  'tree-stride': asset('C24_13_teleport', 'strong'),
  'true-polymorph': asset('C24_08_magic_up', 'strong'),
  'true-resurrection': asset('C24_03_revive', 'exact'),
  'true-seeing': asset('C24_12_appraise', 'exact'),
  'true-strike': asset('C24_06_attack_up', 'strong'),
  'unseen-servant': asset('C25_16_focus', 'gap'),
  'vampiric-touch': asset('C23_13_dark_orb', 'exact'),
  'vicious-mockery': asset('C25_04_confusion', 'strong'),
  'wall-of-fire': asset('C23_02_pillar_of_fire', 'exact'),
  'wall-of-force': asset('C24_09_barrier', 'strong'),
  'wall-of-ice': asset('C23_04_blizzard', 'strong'),
  'wall-of-stone': asset('C24_09_barrier', 'strong'),
  'wall-of-thorns': asset('C23_10_earth_crack', 'strong'),
  'warding-bond': asset('C24_05_defense_up', 'strong'),
  'water-breathing': asset('C23_11_water_vortex', 'strong'),
  'water-walk': asset('C23_11_water_vortex', 'strong'),
  'web': asset('C25_02_paralysis', 'strong'),
  'weird': asset('C25_13_fear', 'exact'),
  'wind-walk': asset('C24_14_levitate', 'exact'),
  'wind-wall': asset('C23_07_wind_blade', 'strong'),
  'wish': asset('C25_16_focus', 'exact'),
  'word-of-recall': asset('C24_13_teleport', 'exact'),
  'zone-of-truth': asset('C25_08_charm', 'strong'),
}

/** All shipped spell icon files (47), useful for coverage checks. */
export const spellIconIds: readonly SpellIconId[] = Object.keys(iconSources) as SpellIconId[]

export function getSpellIcon(spellId: string | null | undefined): SpellIconAsset | null {
  if (spellId === null || spellId === undefined || spellId.length === 0) return null
  return spellIcons[spellId] ?? null
}
