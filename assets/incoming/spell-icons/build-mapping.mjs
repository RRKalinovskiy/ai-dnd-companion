// Spell icon mapping research generator.
// Not application code. Run from this folder: node build-mapping.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../..')
const spells = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'src/content/srd/spells.normalized.json'), 'utf8')
)

const I = {
  FIREBALL: 'C23_01_fireball',
  PILLAR: 'C23_02_pillar_of_fire',
  ICE_LANCE: 'C23_03_ice_lance',
  BLIZZARD: 'C23_04_blizzard',
  LIGHTNING: 'C23_05_lightning_bolt',
  THUNDERCLOUD: 'C23_06_thundercloud',
  WIND_BLADE: 'C23_07_wind_blade',
  TORNADO: 'C23_08_tornado',
  STONE_SPIKE: 'C23_09_stone_spike',
  EARTH_CRACK: 'C23_10_earth_crack',
  WATER: 'C23_11_water_vortex',
  LIGHT: 'C23_12_arrow_of_light',
  DARK: 'C23_13_dark_orb',
  METEOR: 'C23_14_meteor',
  PRISM: 'C23_15_prism_beam',
  ASH_MIST: 'C23_16_ash_mist',
  HEAL: 'C24_01_heal',
  GROUP_HEAL: 'C24_02_group_heal',
  REVIVE: 'C24_03_revive',
  CURE_POISON: 'C24_04_cure_poison',
  DEFENSE: 'C24_05_defense_up',
  ATTACK: 'C24_06_attack_up',
  HASTE: 'C24_07_haste',
  MAGIC_UP: 'C24_08_magic_up',
  BARRIER: 'C24_09_barrier',
  REFLECT: 'C24_10_reflect',
  STEALTH: 'C24_11_stealth',
  APPRAISE: 'C24_12_appraise',
  TELEPORT: 'C24_13_teleport',
  LEVITATE: 'C24_14_levitate',
  BLESS: 'C24_15_blessing',
  PRISM_BLESS: 'C24_16_prism_blessing',
  POISON: 'C25_01_poison',
  PARALYSIS: 'C25_02_paralysis',
  SLEEP: 'C25_03_sleep',
  CONFUSION: 'C25_04_confusion',
  SILENCE: 'C25_05_silence',
  BLIND: 'C25_06_blind',
  CURSE: 'C25_07_curse',
  CHARM: 'C25_08_charm',
  FREEZE: 'C25_09_freeze',
  BURN: 'C25_10_burn',
  PETRIFY: 'C25_11_petrify',
  WEAKEN: 'C25_12_weaken',
  FEAR: 'C25_13_fear',
  COLORLESS: 'C25_14_colorless',
  REGEN: 'C25_15_regeneration',
  FOCUS: 'C25_16_focus'
}

const ICONS = [
  ['C23_01_fireball', 'Attack', 'Огненный шар', 'fireball'],
  ['C23_02_pillar_of_fire', 'Attack', 'Столб огня', 'pillar of fire'],
  ['C23_03_ice_lance', 'Attack', 'Ледяное копьё', 'ice lance'],
  ['C23_04_blizzard', 'Attack', 'Метель', 'blizzard'],
  ['C23_05_lightning_bolt', 'Attack', 'Молния', 'lightning bolt'],
  ['C23_06_thundercloud', 'Attack', 'Грозовая туча', 'thundercloud'],
  ['C23_07_wind_blade', 'Attack', 'Клинок ветра', 'wind blade'],
  ['C23_08_tornado', 'Attack', 'Смерч', 'tornado'],
  ['C23_09_stone_spike', 'Attack', 'Каменный шип', 'stone spike'],
  ['C23_10_earth_crack', 'Attack', 'Разлом земли', 'earth crack'],
  ['C23_11_water_vortex', 'Attack', 'Водоворот', 'water vortex'],
  ['C23_12_arrow_of_light', 'Attack', 'Стрела света', 'arrow of light'],
  ['C23_13_dark_orb', 'Attack', 'Тёмная сфера', 'dark orb'],
  ['C23_14_meteor', 'Attack', 'Метеор', 'meteor'],
  ['C23_15_prism_beam', 'Attack', 'Призматический луч', 'prism beam'],
  ['C23_16_ash_mist', 'Attack', 'Пепельный туман', 'ash mist'],
  ['C24_01_heal', 'Support', 'Лечение', 'heal'],
  ['C24_02_group_heal', 'Support', 'Групповое лечение', 'group heal'],
  ['C24_03_revive', 'Support', 'Воскрешение', 'revive'],
  ['C24_04_cure_poison', 'Support', 'Снятие яда', 'cure poison'],
  ['C24_05_defense_up', 'Support', 'Защита ↑', 'defense up'],
  ['C24_06_attack_up', 'Support', 'Атака ↑', 'attack up'],
  ['C24_07_haste', 'Support', 'Ускорение', 'haste'],
  ['C24_08_magic_up', 'Support', 'Магия ↑', 'magic up'],
  ['C24_09_barrier', 'Support', 'Барьер', 'barrier'],
  ['C24_10_reflect', 'Support', 'Отражение', 'reflect'],
  ['C24_11_stealth', 'Support', 'Скрытность', 'stealth'],
  ['C24_12_appraise', 'Support', 'Анализ', 'appraise'],
  ['C24_13_teleport', 'Support', 'Телепорт', 'teleport'],
  ['C24_14_levitate', 'Support', 'Левитация', 'levitate'],
  ['C24_15_blessing', 'Support', 'Благословение', 'blessing'],
  ['C24_16_prism_blessing', 'Support', 'Призматическое благословение', 'prism blessing'],
  ['C25_01_poison', 'Status', 'Яд', 'poison'],
  ['C25_02_paralysis', 'Status', 'Паралич', 'paralysis'],
  ['C25_03_sleep', 'Status', 'Сон', 'sleep'],
  ['C25_04_confusion', 'Status', 'Замешательство', 'confusion'],
  ['C25_05_silence', 'Status', 'Тишина', 'silence'],
  ['C25_06_blind', 'Status', 'Слепота', 'blind'],
  ['C25_07_curse', 'Status', 'Проклятие', 'curse'],
  ['C25_08_charm', 'Status', 'Очарование', 'charm'],
  ['C25_09_freeze', 'Status', 'Заморозка', 'freeze'],
  ['C25_10_burn', 'Status', 'Горение', 'burn'],
  ['C25_11_petrify', 'Status', 'Окаменение', 'petrify'],
  ['C25_12_weaken', 'Status', 'Ослабление', 'weaken'],
  ['C25_13_fear', 'Status', 'Страх', 'fear'],
  ['C25_14_colorless', 'Status', 'Бесцветность', 'colorless'],
  ['C25_15_regeneration', 'Status', 'Регенерация', 'regeneration'],
  ['C25_16_focus', 'Status', 'Средоточие', 'focus']
].map(([id, group, ru, en]) => ({
  id,
  group,
  ru,
  en,
  file: `${id}.png`,
  image: `colorlesslab/c23-c25-128/${id}.png`
}))

// fit:
//   exact  — icon directly depicts the core effect
//   strong — close visual/mechanical analog
//   weak   — generic school/role placeholder, readable but not specific
//   gap    — no adequate icon in C23–C25; fallback only keeps the UI complete
// note: short reason for weak/gap; also used as gap family label.
const M = {
  // ---------- Cantrips ----------
  'acid-splash': [I.POISON, 'gap', 'acid'],
  'chill-touch': [I.DARK, 'exact'],
  'dancing-lights': [I.LIGHT, 'strong'],
  'druidcraft': [I.FOCUS, 'weak', 'nature utility'],
  'eldritch-blast': [I.PRISM, 'strong'],
  'fire-bolt': [I.FIREBALL, 'exact'],
  'guidance': [I.BLESS, 'strong'],
  'light': [I.LIGHT, 'exact'],
  'mage-hand': [I.FOCUS, 'gap', 'utility hand'],
  'mending': [I.FOCUS, 'gap', 'utility object'],
  'message': [I.FOCUS, 'gap', 'communication'],
  'minor-illusion': [I.COLORLESS, 'gap', 'illusion'],
  'poison-spray': [I.POISON, 'exact'],
  'prestidigitation': [I.FOCUS, 'weak', 'utility'],
  'produce-flame': [I.BURN, 'exact'],
  'ray-of-frost': [I.ICE_LANCE, 'exact'],
  'resistance': [I.DEFENSE, 'strong'],
  'sacred-flame': [I.LIGHT, 'exact'],
  'shillelagh': [I.ATTACK, 'strong'],
  'shocking-grasp': [I.LIGHTNING, 'exact'],
  'spare-the-dying': [I.REVIVE, 'strong'],
  'thaumaturgy': [I.FOCUS, 'weak', 'utility'],
  'true-strike': [I.ATTACK, 'strong'],
  'vicious-mockery': [I.CONFUSION, 'strong'],

  // ---------- Level 1 ----------
  'alarm': [I.BARRIER, 'gap', 'utility ward'],
  'animal-friendship': [I.CHARM, 'strong'],
  'bane': [I.WEAKEN, 'strong'],
  'bless': [I.BLESS, 'exact'],
  'burning-hands': [I.FIREBALL, 'strong'],
  'charm-person': [I.CHARM, 'exact'],
  'color-spray': [I.PRISM_BLESS, 'strong'],
  'command': [I.CHARM, 'strong'],
  'comprehend-languages': [I.APPRAISE, 'strong'],
  'create-or-destroy-water': [I.WATER, 'strong'],
  'cure-wounds': [I.HEAL, 'exact'],
  'detect-evil-and-good': [I.APPRAISE, 'strong'],
  'detect-magic': [I.APPRAISE, 'exact'],
  'detect-poison-and-disease': [I.APPRAISE, 'strong'],
  'disguise-self': [I.COLORLESS, 'gap', 'illusion disguise'],
  'divine-favor': [I.ATTACK, 'strong'],
  'entangle': [I.PARALYSIS, 'strong'],
  'expeditious-retreat': [I.HASTE, 'strong'],
  'faerie-fire': [I.PRISM_BLESS, 'strong'],
  'false-life': [I.HEAL, 'strong'],
  'feather-fall': [I.LEVITATE, 'strong'],
  'find-familiar': [I.TELEPORT, 'gap', 'summon'],
  'floating-disk': [I.FOCUS, 'gap', 'utility object'],
  'fog-cloud': [I.ASH_MIST, 'exact'],
  'goodberry': [I.HEAL, 'strong'],
  'grease': [I.PARALYSIS, 'gap', 'terrain'],
  'guiding-bolt': [I.LIGHT, 'exact'],
  'healing-word': [I.HEAL, 'exact'],
  'hellish-rebuke': [I.FIREBALL, 'strong'],
  'heroism': [I.DEFENSE, 'strong'],
  'hideous-laughter': [I.CONFUSION, 'strong'],
  'hunters-mark': [I.ATTACK, 'strong'],
  'identify': [I.APPRAISE, 'exact'],
  'illusory-script': [I.COLORLESS, 'gap', 'illusion'],
  'inflict-wounds': [I.DARK, 'exact'],
  'jump': [I.LEVITATE, 'strong'],
  'longstrider': [I.HASTE, 'strong'],
  'mage-armor': [I.DEFENSE, 'strong'],
  'magic-missile': [I.PRISM, 'strong'],
  'protection-from-evil-and-good': [I.BARRIER, 'strong'],
  'purify-food-and-drink': [I.CURE_POISON, 'strong'],
  'sanctuary': [I.BARRIER, 'strong'],
  'shield': [I.BARRIER, 'exact'],
  'shield-of-faith': [I.DEFENSE, 'exact'],
  'silent-image': [I.COLORLESS, 'gap', 'illusion'],
  'sleep': [I.SLEEP, 'exact'],
  'speak-with-animals': [I.FOCUS, 'gap', 'communication'],
  'thunderwave': [I.THUNDERCLOUD, 'strong'],
  'unseen-servant': [I.FOCUS, 'gap', 'summon'],

  // ---------- Level 2 ----------
  'acid-arrow': [I.POISON, 'gap', 'acid'],
  'aid': [I.BLESS, 'strong'],
  'alter-self': [I.MAGIC_UP, 'strong'],
  'animal-messenger': [I.CHARM, 'gap', 'communication'],
  'arcane-lock': [I.BARRIER, 'strong'],
  'arcanists-magic-aura': [I.COLORLESS, 'gap', 'illusion aura'],
  'augury': [I.APPRAISE, 'strong'],
  'barkskin': [I.DEFENSE, 'strong'],
  'blindnessdeafness': [I.BLIND, 'exact'],
  'blur': [I.COLORLESS, 'strong'],
  'branding-smite': [I.LIGHT, 'strong'],
  'calm-emotions': [I.CHARM, 'strong'],
  'continual-flame': [I.BURN, 'exact'],
  'darkness': [I.ASH_MIST, 'strong'],
  'darkvision': [I.FOCUS, 'gap', 'senses'],
  'detect-thoughts': [I.APPRAISE, 'strong'],
  'enhance-ability': [I.MAGIC_UP, 'strong'],
  'enlargereduce': [I.MAGIC_UP, 'strong'],
  'enthrall': [I.CHARM, 'strong'],
  'find-steed': [I.TELEPORT, 'gap', 'summon'],
  'find-traps': [I.APPRAISE, 'exact'],
  'flame-blade': [I.ATTACK, 'strong'],
  'flaming-sphere': [I.FIREBALL, 'strong'],
  'gentle-repose': [I.REVIVE, 'strong'],
  'gust-of-wind': [I.WIND_BLADE, 'strong'],
  'heat-metal': [I.BURN, 'exact'],
  'hold-person': [I.PARALYSIS, 'exact'],
  'invisibility': [I.STEALTH, 'exact'],
  'knock': [I.FOCUS, 'gap', 'utility object'],
  'lesser-restoration': [I.CURE_POISON, 'exact'],
  'levitate': [I.LEVITATE, 'exact'],
  'locate-animals-or-plants': [I.APPRAISE, 'strong'],
  'locate-object': [I.APPRAISE, 'strong'],
  'magic-mouth': [I.FOCUS, 'gap', 'illusion communication'],
  'magic-weapon': [I.ATTACK, 'exact'],
  'mirror-image': [I.COLORLESS, 'strong'],
  'misty-step': [I.TELEPORT, 'exact'],
  'moonbeam': [I.LIGHT, 'strong'],
  'pass-without-trace': [I.STEALTH, 'exact'],
  'prayer-of-healing': [I.GROUP_HEAL, 'strong'],
  'protection-from-poison': [I.CURE_POISON, 'strong'],
  'ray-of-enfeeblement': [I.WEAKEN, 'exact'],
  'rope-trick': [I.FOCUS, 'gap', 'utility space'],
  'scorching-ray': [I.FIREBALL, 'strong'],
  'see-invisibility': [I.APPRAISE, 'strong'],
  'shatter': [I.THUNDERCLOUD, 'strong'],
  'silence': [I.SILENCE, 'exact'],
  'spider-climb': [I.LEVITATE, 'strong'],
  'spike-growth': [I.EARTH_CRACK, 'strong'],
  'spiritual-weapon': [I.ATTACK, 'strong'],
  'suggestion': [I.CHARM, 'strong'],
  'warding-bond': [I.DEFENSE, 'strong'],
  'web': [I.PARALYSIS, 'strong'],
  'zone-of-truth': [I.CHARM, 'strong'],

  // ---------- Level 3 ----------
  'animate-dead': [I.DARK, 'gap', 'summon undead'],
  'beacon-of-hope': [I.BLESS, 'exact'],
  'bestow-curse': [I.CURSE, 'exact'],
  'blink': [I.TELEPORT, 'strong'],
  'call-lightning': [I.THUNDERCLOUD, 'strong'],
  'clairvoyance': [I.APPRAISE, 'strong'],
  'conjure-animals': [I.TELEPORT, 'gap', 'summon'],
  'counterspell': [I.REFLECT, 'exact'],
  'create-food-and-water': [I.GROUP_HEAL, 'strong'],
  'daylight': [I.LIGHT, 'exact'],
  'dispel-magic': [I.REFLECT, 'exact'],
  'fear': [I.FEAR, 'exact'],
  'fireball': [I.FIREBALL, 'exact'],
  'fly': [I.LEVITATE, 'exact'],
  'gaseous-form': [I.COLORLESS, 'strong'],
  'glyph-of-warding': [I.BARRIER, 'strong'],
  'haste': [I.HASTE, 'exact'],
  'hypnotic-pattern': [I.CONFUSION, 'strong'],
  'lightning-bolt': [I.LIGHTNING, 'exact'],
  'magic-circle': [I.BARRIER, 'strong'],
  'major-image': [I.COLORLESS, 'gap', 'illusion'],
  'mass-healing-word': [I.GROUP_HEAL, 'exact'],
  'meld-into-stone': [I.STONE_SPIKE, 'strong'],
  'nondetection': [I.STEALTH, 'strong'],
  'phantom-steed': [I.TELEPORT, 'gap', 'summon'],
  'plant-growth': [I.EARTH_CRACK, 'gap', 'nature terrain'],
  'protection-from-energy': [I.DEFENSE, 'exact'],
  'remove-curse': [I.CURSE, 'strong'],
  'revivify': [I.REVIVE, 'exact'],
  'sending': [I.FOCUS, 'gap', 'communication'],
  'sleet-storm': [I.BLIZZARD, 'exact'],
  'slow': [I.WEAKEN, 'strong'],
  'speak-with-dead': [I.APPRAISE, 'strong'],
  'speak-with-plants': [I.FOCUS, 'gap', 'communication'],
  'spirit-guardians': [I.BLESS, 'strong'],
  'stinking-cloud': [I.POISON, 'strong'],
  'tiny-hut': [I.BARRIER, 'gap', 'utility space'],
  'tongues': [I.APPRAISE, 'strong'],
  'vampiric-touch': [I.DARK, 'exact'],
  'water-breathing': [I.WATER, 'strong'],
  'water-walk': [I.WATER, 'strong'],
  'wind-wall': [I.WIND_BLADE, 'strong'],

  // ---------- Level 4 ----------
  'arcane-eye': [I.APPRAISE, 'strong'],
  'banishment': [I.TELEPORT, 'strong'],
  'black-tentacles': [I.PARALYSIS, 'strong'],
  'blight': [I.DARK, 'exact'],
  'compulsion': [I.CHARM, 'strong'],
  'confusion': [I.CONFUSION, 'exact'],
  'conjure-minor-elementals': [I.TELEPORT, 'gap', 'summon'],
  'conjure-woodland-beings': [I.TELEPORT, 'gap', 'summon'],
  'control-water': [I.WATER, 'exact'],
  'death-ward': [I.DEFENSE, 'strong'],
  'dimension-door': [I.TELEPORT, 'exact'],
  'divination': [I.APPRAISE, 'exact'],
  'dominate-beast': [I.CHARM, 'exact'],
  'fabricate': [I.FOCUS, 'gap', 'creation'],
  'faithful-hound': [I.TELEPORT, 'gap', 'summon'],
  'fire-shield': [I.DEFENSE, 'strong'],
  'freedom-of-movement': [I.HASTE, 'strong'],
  'giant-insect': [I.MAGIC_UP, 'strong'],
  'greater-invisibility': [I.STEALTH, 'exact'],
  'guardian-of-faith': [I.BLESS, 'strong'],
  'hallucinatory-terrain': [I.COLORLESS, 'gap', 'illusion terrain'],
  'ice-storm': [I.BLIZZARD, 'exact'],
  'locate-creature': [I.APPRAISE, 'strong'],
  'phantasmal-killer': [I.FEAR, 'strong'],
  'polymorph': [I.MAGIC_UP, 'strong'],
  'private-sanctum': [I.BARRIER, 'gap', 'utility space'],
  'resilient-sphere': [I.BARRIER, 'strong'],
  'secret-chest': [I.FOCUS, 'gap', 'utility object'],
  'stone-shape': [I.STONE_SPIKE, 'strong'],
  'stoneskin': [I.DEFENSE, 'exact'],
  'wall-of-fire': [I.PILLAR, 'exact'],

  // ---------- Level 5 ----------
  'animate-objects': [I.MAGIC_UP, 'gap', 'summon objects'],
  'antilife-shell': [I.BARRIER, 'strong'],
  'arcane-hand': [I.PRISM, 'strong'],
  'awaken': [I.MAGIC_UP, 'strong'],
  'cloudkill': [I.POISON, 'exact'],
  'commune': [I.APPRAISE, 'exact'],
  'commune-with-nature': [I.APPRAISE, 'strong'],
  'cone-of-cold': [I.BLIZZARD, 'exact'],
  'conjure-elemental': [I.TELEPORT, 'gap', 'summon'],
  'contact-other-plane': [I.APPRAISE, 'strong'],
  'contagion': [I.POISON, 'strong'],
  'creation': [I.FOCUS, 'gap', 'creation'],
  'dispel-evil-and-good': [I.REFLECT, 'strong'],
  'dominate-person': [I.CHARM, 'exact'],
  'dream': [I.SLEEP, 'strong'],
  'flame-strike': [I.PILLAR, 'exact'],
  'geas': [I.CHARM, 'strong'],
  'greater-restoration': [I.CURE_POISON, 'exact'],
  'hallow': [I.BLESS, 'strong'],
  'hold-monster': [I.PARALYSIS, 'exact'],
  'insect-plague': [I.ASH_MIST, 'gap', 'summon swarm'],
  'legend-lore': [I.APPRAISE, 'exact'],
  'mass-cure-wounds': [I.GROUP_HEAL, 'exact'],
  'mislead': [I.COLORLESS, 'gap', 'illusion'],
  'modify-memory': [I.CHARM, 'strong'],
  'passwall': [I.STONE_SPIKE, 'strong'],
  'planar-binding': [I.BARRIER, 'strong'],
  'raise-dead': [I.REVIVE, 'exact'],
  'reincarnate': [I.REVIVE, 'strong'],
  'scrying': [I.APPRAISE, 'exact'],
  'seeming': [I.COLORLESS, 'strong'],
  'telekinesis': [I.PRISM, 'strong'],
  'telepathic-bond': [I.FOCUS, 'gap', 'communication'],
  'teleportation-circle': [I.TELEPORT, 'exact'],
  'tree-stride': [I.TELEPORT, 'strong'],
  'wall-of-force': [I.BARRIER, 'strong'],
  'wall-of-stone': [I.BARRIER, 'strong'],

  // ---------- Level 6 ----------
  'blade-barrier': [I.WIND_BLADE, 'strong'],
  'chain-lightning': [I.LIGHTNING, 'exact'],
  'circle-of-death': [I.DARK, 'exact'],
  'conjure-fey': [I.TELEPORT, 'gap', 'summon'],
  'contingency': [I.FOCUS, 'gap', 'utility'],
  'create-undead': [I.DARK, 'gap', 'summon undead'],
  'disintegrate': [I.PRISM, 'strong'],
  'eyebite': [I.DARK, 'gap', 'gaze'],
  'find-the-path': [I.APPRAISE, 'exact'],
  'flesh-to-stone': [I.PETRIFY, 'exact'],
  'forbiddance': [I.BARRIER, 'strong'],
  'freezing-sphere': [I.BLIZZARD, 'strong'],
  'globe-of-invulnerability': [I.BARRIER, 'exact'],
  'guards-and-wards': [I.BARRIER, 'strong'],
  'harm': [I.DARK, 'exact'],
  'heal': [I.HEAL, 'exact'],
  'heroes-feast': [I.GROUP_HEAL, 'strong'],
  'instant-summons': [I.TELEPORT, 'gap', 'summon object'],
  'irresistible-dance': [I.CONFUSION, 'strong'],
  'magic-jar': [I.DARK, 'gap', 'possession'],
  'mass-suggestion': [I.CHARM, 'exact'],
  'move-earth': [I.EARTH_CRACK, 'exact'],
  'planar-ally': [I.TELEPORT, 'gap', 'summon'],
  'programmed-illusion': [I.COLORLESS, 'gap', 'illusion'],
  'sunbeam': [I.LIGHT, 'exact'],
  'transport-via-plants': [I.TELEPORT, 'strong'],
  'true-seeing': [I.APPRAISE, 'exact'],
  'wall-of-ice': [I.BLIZZARD, 'strong'],
  'wall-of-thorns': [I.EARTH_CRACK, 'strong'],
  'wind-walk': [I.LEVITATE, 'exact'],
  'word-of-recall': [I.TELEPORT, 'exact'],

  // ---------- Level 7 ----------
  'arcane-sword': [I.ATTACK, 'strong'],
  'conjure-celestial': [I.PRISM_BLESS, 'gap', 'summon'],
  'delayed-blast-fireball': [I.FIREBALL, 'exact'],
  'divine-word': [I.LIGHT, 'strong'],
  'etherealness': [I.TELEPORT, 'strong'],
  'finger-of-death': [I.DARK, 'exact'],
  'fire-storm': [I.PILLAR, 'exact'],
  'forcecage': [I.BARRIER, 'exact'],
  'magnificent-mansion': [I.BARRIER, 'gap', 'utility space'],
  'mirage-arcane': [I.COLORLESS, 'gap', 'illusion terrain'],
  'plane-shift': [I.TELEPORT, 'exact'],
  'prismatic-spray': [I.PRISM, 'exact'],
  'project-image': [I.COLORLESS, 'strong'],
  'regenerate': [I.REGEN, 'exact'],
  'resurrection': [I.REVIVE, 'exact'],
  'reverse-gravity': [I.LEVITATE, 'strong'],
  'sequester': [I.STEALTH, 'gap', 'utility'],
  'simulacrum': [I.COLORLESS, 'strong'],
  'symbol': [I.BARRIER, 'strong'],
  'teleport': [I.TELEPORT, 'exact'],

  // ---------- Level 8 ----------
  'animal-shapes': [I.MAGIC_UP, 'strong'],
  'antimagic-field': [I.BARRIER, 'strong'],
  'antipathysympathy': [I.CHARM, 'strong'],
  'clone': [I.COLORLESS, 'strong'],
  'control-weather': [I.TORNADO, 'strong'],
  'demiplane': [I.TELEPORT, 'gap', 'utility space'],
  'dominate-monster': [I.CHARM, 'exact'],
  'earthquake': [I.EARTH_CRACK, 'exact'],
  'feeblemind': [I.CONFUSION, 'strong'],
  'glibness': [I.CHARM, 'strong'],
  'holy-aura': [I.BLESS, 'exact'],
  'incendiary-cloud': [I.ASH_MIST, 'strong'],
  'maze': [I.CONFUSION, 'strong'],
  'mind-blank': [I.DEFENSE, 'strong'],
  'power-word-stun': [I.PARALYSIS, 'exact'],
  'sunburst': [I.LIGHT, 'exact'],

  // ---------- Level 9 ----------
  'astral-projection': [I.TELEPORT, 'strong'],
  'foresight': [I.APPRAISE, 'strong'],
  'gate': [I.TELEPORT, 'exact'],
  'imprisonment': [I.BARRIER, 'strong'],
  'mass-heal': [I.GROUP_HEAL, 'exact'],
  'meteor-swarm': [I.METEOR, 'exact'],
  'power-word-kill': [I.DARK, 'strong'],
  'prismatic-wall': [I.PRISM, 'exact'],
  'shapechange': [I.MAGIC_UP, 'strong'],
  'storm-of-vengeance': [I.THUNDERCLOUD, 'exact'],
  'time-stop': [I.HASTE, 'gap', 'time'],
  'true-polymorph': [I.MAGIC_UP, 'strong'],
  'true-resurrection': [I.REVIVE, 'exact'],
  'weird': [I.FEAR, 'exact'],
  'wish': [I.FOCUS, 'exact']
}

const iconById = new Map(ICONS.map((icon) => [icon.id, icon]))
const rows = []
const missing = []
for (const spell of spells) {
  const hit = M[spell.id]
  if (!hit) {
    missing.push(spell.id)
    continue
  }
  const [iconId, fit, note = ''] = hit
  const icon = iconById.get(iconId)
  if (!icon) throw new Error(`Unknown icon ${iconId} for ${spell.id}`)
  rows.push({
    id: spell.id,
    name: spell.name,
    level: spell.level,
    school: spell.school,
    iconId,
    iconFile: icon.file,
    iconLabel: icon.ru,
    fit,
    gapFamily: fit === 'gap' || fit === 'weak' ? note : '',
    note
  })
}

if (missing.length) {
  console.error('UNMAPPED SPELLS:', missing)
  process.exit(1)
}

const byFit = Object.fromEntries(
  ['exact', 'strong', 'weak', 'gap'].map((fit) => [fit, rows.filter((r) => r.fit === fit).length])
)
const semantic = byFit.exact + byFit.strong

// Phase 0 / V0 spell pack: all 13 ids are already inside the 319 SRD rows.
const V0_IDS = [
  'vicious-mockery',
  'healing-word',
  'faerie-fire',
  'heat-metal',
  'hypnotic-pattern',
  'misty-step',
  'shatter',
  'cure-wounds',
  'bless',
  'shield-of-faith',
  'guiding-bolt',
  'spiritual-weapon',
  'revivify'
]
const v0Rows = rows.filter((r) => V0_IDS.includes(r.id))
const v0 = {
  total: v0Rows.length,
  exact: v0Rows.filter((r) => r.fit === 'exact').length,
  strong: v0Rows.filter((r) => r.fit === 'strong').length,
  weak: v0Rows.filter((r) => r.fit === 'weak').length,
  gap: v0Rows.filter((r) => r.fit === 'gap').length,
  semanticPct: +((v0Rows.filter((r) => r.fit === 'exact' || r.fit === 'strong').length / v0Rows.length) * 100).toFixed(1),
  spells: v0Rows.map((r) => ({ id: r.id, name: r.name, iconId: r.iconId, fit: r.fit }))
}
const groups = {}
for (const row of rows) {
  const icon = iconById.get(row.iconId)
  groups[row.iconId] ??= { icon, spells: [], moves: { exact: 0, strong: 0, weak: 0, gap: 0 } }
  groups[row.iconId].spells.push(row)
  groups[row.iconId].moves[row.fit]++
}
for (const group of Object.values(groups)) {
  group.spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
}

const GAP_GROUP = {
  summon: 'Summon',
  'summon undead': 'Summon',
  'summon swarm': 'Summon',
  'summon objects': 'Summon',
  'summon object': 'Summon',
  illusion: 'Illusion',
  'illusion disguise': 'Illusion',
  'illusion terrain': 'Illusion',
  'illusion dream': 'Illusion',
  'illusion aura': 'Illusion',
  'illusion communication': 'Illusion',
  'utility space': 'Utility / space',
  'utility object': 'Utility / space',
  'utility ward': 'Utility / space',
  utility: 'Utility / space',
  'utility hand': 'Utility / space',
  creation: 'Utility / space',
  communication: 'Communication / senses',
  senses: 'Communication / senses',
  acid: 'Damage types',
  'nature terrain': 'Terrain / nature',
  'nature utility': 'Terrain / nature',
  terrain: 'Terrain / nature',
  gaze: 'Special',
  possession: 'Special',
  time: 'Special'
}

const gapsByFamily = {}
for (const row of rows.filter((r) => r.fit === 'gap' || r.fit === 'weak')) {
  gapsByFamily[row.gapFamily] ??= []
  gapsByFamily[row.gapFamily].push(row)
}

const gapsByGroup = {}
for (const [family, list] of Object.entries(gapsByFamily)) {
  const group = GAP_GROUP[family] || 'Other'
  gapsByGroup[group] ??= []
  gapsByGroup[group].push(...list.map((row) => ({ ...row, family })))
}
for (const list of Object.values(gapsByGroup)) list.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))

const coverage = {
  totalSpells: spells.length,
  mapped: rows.length,
  byFit,
  semanticCoverage: +(semantic / rows.length).toFixed(4),
  semanticCoveragePct: +((semantic / rows.length) * 100).toFixed(1),
  distinctIcons: new Set(rows.map((r) => r.iconId)).size,
  availableIcons: ICONS.length,
  unusedIcons: ICONS.filter((icon) => !new Set(rows.map((r) => r.iconId)).has(icon.id)).map((icon) => icon.id),
  iconUsage: Object.values(groups)
    .map(({ icon, spells: list }) => ({ id: icon.id, label: icon.ru, count: list.length }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
  v0,
  gapsByFamily: Object.fromEntries(
    Object.entries(gapsByFamily)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([family, list]) => [family, list.length])
  ),
  gapsByGroup: Object.fromEntries(
    Object.entries(gapsByGroup)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([group, list]) => [group, list.length])
  ),
  bySchool: Object.fromEntries(
    [...new Set(rows.map((r) => r.school))].sort().map((school) => {
      const list = rows.filter((r) => r.school === school)
      return [
        school,
        {
          total: list.length,
          exact: list.filter((r) => r.fit === 'exact').length,
          strong: list.filter((r) => r.fit === 'strong').length,
          weak: list.filter((r) => r.fit === 'weak').length,
          gap: list.filter((r) => r.fit === 'gap').length,
          semantic: list.filter((r) => r.fit === 'exact' || r.fit === 'strong').length
        }
      ]
    })
  ),
  byLevel: Object.fromEntries(
    [...new Set(rows.map((r) => r.level))].sort((a, b) => a - b).map((level) => {
      const list = rows.filter((r) => r.level === level)
      return [
        level,
        {
          total: list.length,
          exact: list.filter((r) => r.fit === 'exact').length,
          strong: list.filter((r) => r.fit === 'strong').length,
          weak: list.filter((r) => r.fit === 'weak').length,
          gap: list.filter((r) => r.fit === 'gap').length,
          semantic: list.filter((r) => r.fit === 'exact' || r.fit === 'strong').length
        }
      ]
    })
  )
}

const csvEscape = (value) => {
  const s = String(value ?? '')
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
const csv = [
  ['spell_id', 'name', 'level', 'school', 'icon_id', 'icon_file', 'icon_label', 'fit', 'gap_family', 'note'],
  ...rows.map((r) => [r.id, r.name, r.level, r.school, r.iconId, r.iconFile, r.iconLabel, r.fit, r.gapFamily, r.note])
]
  .map((line) => line.map(csvEscape).join(','))
  .join('\n')

fs.writeFileSync(path.join(here, 'spell-icon-map.json'), JSON.stringify({ coverage, rows }, null, 2))
fs.writeFileSync(path.join(here, 'spell-icon-map.csv'), `\ufeff${csv}\n`, 'utf8')
fs.writeFileSync(path.join(here, 'coverage.json'), JSON.stringify(coverage, null, 2))

// Gap reference icons from the game-icons sample (line style; gap-fill only).
const GAP_REFS = {
  summon: [
    ['lorc/magic-gate', 'призыв / портал'],
    ['skoll/raise-skeleton', 'нежить'],
    ['lorc/hound', 'зверь / слуга'],
    ['lorc/dragon-head', 'большое существо']
  ],
  illusion: [
    ['lorc/mirror-mirror', 'зеркало / двойник'],
    ['lorc/double-face-mask', 'маска / обман'],
    ['delapouite/all-seeing-eye', 'наблюдение'],
    ['delapouite/dream-catcher', 'сон / морок']
  ],
  'utility space': [
    ['delapouite/hut', 'хижина'],
    ['delapouite/chest', 'тайник'],
    ['lorc/key', 'ключ / доступ'],
    ['lorc/scroll-unfurled', 'свиток']
  ],
  'utility object': [
    ['delapouite/chest', 'сундук'],
    ['lorc/locked-chest', 'запертый тайник'],
    ['lorc/key', 'ключ'],
    ['delapouite/ringing-alarm', 'сигнал']
  ],
  'utility ward': [
    ['delapouite/ringing-alarm', 'сигнализация'],
    ['lorc/locked-chest', 'замок'],
    ['delapouite/barrier', 'барьер'],
    ['lorc/magic-shield', 'защита']
  ],
  communication: [
    ['lorc/telepathy', 'телепатия'],
    ['delapouite/tongue', 'язык'],
    ['lorc/sonic-shout', 'крик'],
    ['lorc/open-book', 'знание']
  ],
  senses: [
    ['delapouite/night-vision', 'ночное зрение'],
    ['lorc/third-eye', 'третий глаз'],
    ['delapouite/all-seeing-eye', 'наблюдение'],
    ['lorc/compass', 'поиск пути']
  ],
  acid: [
    ['sbed/acid', 'кислота'],
    ['lorc/poison-gas', 'едкий газ'],
    ['lorc/magic-swirl', 'энергия'],
    ['sbed/acid', 'капля']
  ],
  'nature terrain': [
    ['delapouite/growth', 'рост'],
    ['lorc/vine-whip', 'лозы'],
    ['lorc/thorny-vine', 'шипы'],
    ['delapouite/plant-seed', 'семя']
  ],
  terrain: [
    ['lorc/grease-trap', 'скользкая ловушка'],
    ['lorc/cobweb', 'паутина'],
    ['lorc/vine-whip', 'лозы'],
    ['delapouite/plant-seed', 'почва']
  ],
  'summon undead': [
    ['skoll/raise-skeleton', 'скелет'],
    ['skoll/raise-zombie', 'зомби'],
    ['skoll/skeleton', 'нежить'],
    ['delapouite/shambling-zombie', 'зомби']
  ],
  'summon swarm': [
    ['lorc/insect-jaws', 'насекомые'],
    ['lorc/cobweb', 'паутина'],
    ['delapouite/plant-seed', 'рой'],
    ['lorc/poison-gas', 'облако']
  ],
  'summon objects': [
    ['delapouite/chest', 'предмет'],
    ['lorc/crystal-wand', 'магический предмет'],
    ['lorc/scroll-unfurled', 'свиток'],
    ['delapouite/golem-head', 'конструкт']
  ],
  'summon object': [
    ['delapouite/chest', 'предмет'],
    ['lorc/locked-chest', 'тайник'],
    ['lorc/key', 'ключ'],
    ['lorc/scroll-unfurled', 'свиток']
  ],
  creation: [
    ['delapouite/chest', 'созданный предмет'],
    ['lorc/crystal-wand', 'магия'],
    ['delapouite/hut', 'строение'],
    ['lorc/scroll-unfurled', 'запись']
  ],
  illusion_disguise: [
    ['lorc/double-face-mask', 'личина'],
    ['delapouite/invisible-face', 'невидимость'],
    ['lorc/mirror-mirror', 'отражение'],
    ['lorc/drama-masks', 'образ']
  ],
  'illusion terrain': [
    ['delapouite/dream-catcher', 'морок'],
    ['lorc/drama-masks', 'иллюзия'],
    ['delapouite/all-seeing-eye', 'обман зрения'],
    ['lorc/mirror-mirror', 'отражение']
  ],
  'illusion dream': [
    ['delapouite/dream-catcher', 'сон'],
    ['lorc/sleepy', 'дремота'],
    ['lorc/drama-masks', 'видение'],
    ['delapouite/night-vision', 'ночь']
  ],
  'illusion aura': [
    ['lorc/magic-swirl', 'аура'],
    ['delapouite/all-seeing-eye', 'маскировка'],
    ['lorc/double-face-mask', 'обман'],
    ['lorc/mirror-mirror', 'отражение']
  ],
  'illusion communication': [
    ['lorc/drama-masks', 'иллюзия'],
    ['delapouite/tongue', 'речь'],
    ['lorc/telepathy', 'послание'],
    ['delapouite/dream-catcher', 'морок']
  ],
  gaze: [
    ['lorc/third-eye', 'взгляд'],
    ['delapouite/all-seeing-eye', 'глаз'],
    ['lorc/psychic-waves', 'психика'],
    ['lorc/brain', 'разум']
  ],
  possession: [
    ['lorc/brain', 'разум'],
    ['lorc/ghost-ally', 'дух'],
    ['lorc/magic-jar' /* intentionally unresolved */, 'сосуд']
  ],
  time: [
    ['lorc/hourglass', 'песочные часы'],
    ['lorc/sands-of-time', 'время'],
    ['delapouite/ringing-alarm', 'момент'],
    ['lorc/maze', 'ловушка времени']
  ]
}

const exists = (rel) => fs.existsSync(path.join(here, 'game-icons-sample', `${rel}.svg`))

const GROUP_REFS = {
  Summon: [
    ['lorc/magic-gate', 'портал призыва'],
    ['skoll/raise-skeleton', 'нежить'],
    ['lorc/hound', 'зверь / слуга'],
    ['lorc/dragon-head', 'большое существо']
  ],
  Illusion: [
    ['lorc/mirror-mirror', 'зеркало / двойник'],
    ['lorc/double-face-mask', 'маска / обман'],
    ['delapouite/all-seeing-eye', 'наблюдение'],
    ['delapouite/dream-catcher', 'сон / морок']
  ],
  'Utility / space': [
    ['delapouite/hut', 'хижина'],
    ['delapouite/chest', 'тайник'],
    ['lorc/key', 'ключ / доступ'],
    ['lorc/scroll-unfurled', 'свиток']
  ],
  'Communication / senses': [
    ['lorc/telepathy', 'телепатия'],
    ['delapouite/tongue', 'язык'],
    ['lorc/sonic-shout', 'крик'],
    ['delapouite/night-vision', 'ночное зрение']
  ],
  'Damage types': [
    ['sbed/acid', 'кислота'],
    ['lorc/poison-gas', 'едкий газ'],
    ['lorc/cubeforce', 'силовое поле'],
    ['lorc/psychic-waves', 'психика']
  ],
  'Terrain / nature': [
    ['delapouite/growth', 'рост'],
    ['lorc/vine-whip', 'лозы'],
    ['lorc/thorny-vine', 'шипы'],
    ['lorc/grease-trap', 'скользкая поверхность']
  ],
  Special: [
    ['lorc/hourglass', 'время'],
    ['lorc/brain', 'разум'],
    ['lorc/third-eye', 'взгляд'],
    ['lorc/sands-of-time', 'остановка времени']
  ]
}

const gapHtml = Object.entries(gapsByGroup)
  .sort((a, b) => b[1].length - a[1].length)
  .map(([group, list]) => {
    const refs = (GROUP_REFS[group] || [])
      .filter(([rel]) => exists(rel))
      .map(
        ([rel]) =>
          `<figure class="ref"><img src="game-icons-sample/${rel}.svg" alt=""><figcaption>${rel}</figcaption></figure>`
      )
      .join('')
    const families = [...new Set(list.map((r) => r.family))]
    return `<section class="gap-family">
      <h3>${escapeHtml(group)} <span class="count">${list.length}</span></h3>
      <p class="spell-list">${list
        .map((r) => `<span title="${escapeHtml(r.name)} (${r.level}) · ${escapeHtml(r.family)}">${escapeHtml(r.name)}</span>`)
        .join(' · ')}</p>
      <p class="families">${families.map(escapeHtml).join(' · ')}</p>
      <div class="refs">${refs || '<em>нет референса в сэмпле</em>'}</div>
    </section>`
  })
  .join('')

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

const iconCards = [...ICONS]
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((icon) => {
    const group = groups[icon.id] || {
      icon,
      spells: [],
      moves: { exact: 0, strong: 0, weak: 0, gap: 0 }
    }
    const list = group.spells
    const moves = group.moves
    const names = list.length ? list.map((s) => escapeHtml(s.name)).join(' · ') : 'Не используется в текущем mapping — alternate для холод/контроль.'
    return `<article class="icon-card">
      <img src="${icon.image}" alt="${escapeHtml(icon.ru)}" loading="lazy">
      <div class="icon-meta">
        <code>${icon.id}</code>
        <strong>${escapeHtml(icon.ru)}</strong>
        <span>${escapeHtml(icon.en)}</span>
        <span class="moves">${moves.exact}E · ${moves.strong}S · ${moves.weak}W · ${moves.gap}G</span>
        <span class="used">${list.length} закл.${list.length === 0 ? ' · alternate' : ''}</span>
      </div>
      <p class="icon-spells">${names}</p>
    </article>`
  })
  .join('')

const schoolRows = Object.entries(coverage.bySchool)
  .map(
    ([school, s]) =>
      `<tr><td>${school}</td><td>${s.total}</td><td>${s.exact}</td><td>${s.strong}</td><td>${s.weak}</td><td>${s.gap}</td><td>${((s.semantic / s.total) * 100).toFixed(0)}%</td></tr>`
  )
  .join('')

const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spell icons — контактный лист</title>
<style>
  :root { color-scheme: light; --ink:#3d3227; --muted:#6b5a48; --paper:#fbf4e4; --line:#c8b28c; --accent:#8d3a35; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px; background:var(--paper); color:var(--ink); font:15px/1.5 Georgia, serif; }
  h1 { margin:0 0 4px; font-size:30px; }
  h2 { margin:40px 0 12px; border-bottom:2px solid var(--line); padding-bottom:6px; font-size:22px; }
  h3 { margin:0 0 6px; font-size:17px; }
  a { color:var(--accent); }
  .lede { max-width:1000px; color:var(--muted); }
  .stats { display:flex; flex-wrap:wrap; gap:10px; margin:18px 0 8px; }
  .stat { background:#f3e7d0; border:1px solid var(--line); border-radius:10px; padding:8px 14px; }
  .stat b { display:block; font-size:22px; }
  .stat span { color:var(--muted); font-size:12px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(238px,1fr)); gap:12px; }
  .icon-card { display:grid; grid-template-columns:96px 1fr; gap:10px; background:#fffaf0; border:1px solid var(--line); border-radius:12px; padding:10px; }
  .icon-card img { width:96px; height:96px; object-fit:contain; }
  .icon-meta { display:flex; flex-direction:column; gap:2px; font-size:12px; min-width:0; }
  .icon-meta code { font-size:10px; color:var(--muted); overflow-wrap:anywhere; }
  .icon-meta strong { font-size:15px; }
  .moves { color:var(--accent); }
  .used { color:var(--muted); }
  .icon-spells { grid-column:1 / -1; margin:0; font-size:12px; color:var(--muted); }
  .gap-family { background:#fffaf0; border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:12px; }
  .gap-family .count { background:var(--accent); color:white; border-radius:999px; padding:1px 8px; font-size:13px; }
  .spell-list { margin:6px 0 4px; color:var(--muted); font-size:13px; }
  .families { margin:0 0 10px; color:var(--accent); font-size:11px; font-family:ui-monospace, monospace; }
  .refs { display:flex; gap:10px; flex-wrap:wrap; }
  .ref { margin:0; width:110px; text-align:center; font-size:10px; color:var(--muted); }
  .ref img { width:64px; height:64px; object-fit:contain; background:#f3e7d0; border-radius:10px; padding:6px; }
  table { border-collapse:collapse; width:100%; max-width:900px; background:#fffaf0; }
  th, td { border:1px solid var(--line); padding:6px 8px; text-align:left; }
  th { background:#f3e7d0; }
  .split { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
  .note { background:#f3e7d0; border-left:4px solid var(--accent); padding:10px 14px; border-radius:0 8px 8px 0; }
  @media (max-width:700px) { body { padding:16px; } .split { grid-template-columns:1fr; } }
</style>
</head>
<body>
<h1>Spell icons — контактный лист</h1>
<p class="lede">Исследовательский артефакт. Не UI. База — 48 painted PNG из Colorless Lab (C23–C25, 128 px sample).
Справочные line-иконки — game-icons.net (CC BY 3.0), только для оценки пробелов. Полный mapping: <a href="spell-icon-map.csv">spell-icon-map.csv</a>.</p>

<div class="stats">
  <div class="stat"><b>${coverage.totalSpells}</b><span>заклинаний SRD</span></div>
  <div class="stat"><b>${coverage.distinctIcons}/${coverage.availableIcons}</b><span>иконок задействовано</span></div>
  <div class="stat"><b>${coverage.semanticCoveragePct}%</b><span>exact + strong</span></div>
  <div class="stat"><b>${coverage.v0.semanticPct}%</b><span>V0 pack (${coverage.v0.total} закл.)</span></div>
  <div class="stat"><b>${byFit.exact}</b><span>exact</span></div>
  <div class="stat"><b>${byFit.strong}</b><span>strong</span></div>
  <div class="stat"><b>${byFit.weak}</b><span>weak</span></div>
  <div class="stat"><b>${byFit.gap}</b><span>gap</span></div>
</div>

<div class="note">
  <b>Как читать.</b> <code>exact</code> — иконка прямо показывает эффект; <code>strong</code> — близкий аналог;
  <code>weak</code> — общий placeholder школы/роли; <code>gap</code> — в C23–C25 нет подходящего образа,
  иконка оставлена только чтобы не ломать сетку. 48 иконок переиспользуются: у одного изображения может быть
  несколько заклинаний. Это нормально для списка заклинаний, но не для «уникальная иконка на каждое».
  V0-пакет — это 13 заклинаний из тех же 319; отдельных строк он не добавляет.
</div>

<h2>1. Painted-набор Colorless Lab: 48 иконок</h2>
<div class="grid">${iconCards}</div>

<h2>2. Пробелы (${byFit.gap + byFit.weak}) и референсы для добора</h2>
<p class="lede">Сгруппировано по отсутствующему визуальному понятию. Line-иконки справа — не финальный стиль,
а доказательство, что concept существует и его можно отрисовать/заказать в painted-стиле Colorless Lab.</p>
${gapHtml}

<h2>3. Покрытие по школам</h2>
<table>
<tr><th>Школа</th><th>Всего</th><th>exact</th><th>strong</th><th>weak</th><th>gap</th><th>semantic</th></tr>
${schoolRows}
</table>

<h2>4. Line-набор game-icons.net: сэмпл для gap-fill</h2>
<p class="lede">78 SVG, только для проверки семантики и как временные placeholders. В финальном UI не смешивать
с painted-иконками без перерисовки. Лицензия CC BY 3.0, авторы: Lorc, Delapouite, Skoll, Sbed.</p>
<div class="grid" id="line-grid"></div>

<script>
const lineIcons = ${JSON.stringify(
  fs
    .readdirSync(path.join(here, 'game-icons-sample'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) =>
      fs
        .readdirSync(path.join(here, 'game-icons-sample', d.name))
        .filter((f) => f.endsWith('.svg'))
        .map((f) => ({ author: d.name, name: f.replace(/\\.svg$/, ''), src: `game-icons-sample/${d.name}/${f}` }))
    )
    .sort((a, b) => a.name.localeCompare(b.name))
)};
document.getElementById('line-grid').innerHTML = lineIcons.map((i) =>
  '<article class="icon-card"><img src="' + i.src + '" alt="" loading="lazy">' +
  '<div class="icon-meta"><code>' + i.author + '</code><strong>' + i.name + '</strong>' +
  '<span class="used">CC BY 3.0</span></div></article>'
).join('');
</script>
</body>
</html>`

fs.writeFileSync(path.join(here, 'contact-sheet.html'), html)

const gapRows = rows
  .filter((r) => r.fit === 'gap' || r.fit === 'weak')
  .sort((a, b) => a.gapFamily.localeCompare(b.gapFamily) || a.level - b.level || a.name.localeCompare(b.name))
const gapsMd = `# Пробелы: 319 SRD-заклинаний

Ручная таблица mapping находится в \`build-mapping.mjs\`; цифры пересчитываются
\`node build-mapping.mjs\`. V0-пакет — 13 заклинаний из этих же 319, отдельных
строк нет; все 13 попадают в exact/strong.

- Всего: **${rows.length}**
- exact: **${byFit.exact}**
- strong: **${byFit.strong}**
- weak: **${byFit.weak}**
- gap: **${byFit.gap}**
- semantic coverage (exact + strong): **${coverage.semanticCoveragePct}%**
- задействовано иконок: **${coverage.distinctIcons} / ${coverage.availableIcons}**

## Сводка по семействам

| Группа | Кол-во | Что нужно |
|---|---:|---|
${Object.entries(gapsByGroup)
  .sort((a, b) => b[1].length - a[1].length)
  .map(([group, list]) => `| ${group} | ${list.length} | ${gapNeed(group)} |`)
  .join('\n')}

## Полный список

| Заклинание | Ур. | Школа | Fit | Семейство | Fallback |
|---|---:|---|---|---|---|
${gapRows.map((r) => `| ${r.name} (\`${r.id}\`) | ${r.level} | ${r.school} | ${r.fit} | ${r.gapFamily} | \`${r.iconId}\` |`).join('\n')}

## Что закрывать первым

1. **Summon (${gapsByGroup.Summon?.length || 0})** — самая большая дыра. Нужны: зверь, фейри, небожитель, элементаль, нежить, конструкт, фамильяр, скакун, слуга/рука, рой.
2. **Utility / space (${gapsByGroup['Utility / space']?.length || 0})** — хижина, особняк, тайник, ключ, дверь, свиток, сигнализация, складное пространство.
3. **Illusion (${gapsByGroup.Illusion?.length || 0})** — зеркало, маска, двойник, морок, мираж, сон.
4. **Communication / senses (${gapsByGroup['Communication / senses']?.length || 0})** — уста/язык, телепатия, речь, ночное зрение, поиск.
5. **Damage / terrain / special (${(gapsByGroup['Damage types']?.length || 0) + (gapsByGroup['Terrain / nature']?.length || 0) + (gapsByGroup.Special?.length || 0)})** — кислота, растительность, взгляд, одержимость, время.

## Рекомендуемый добор

Не 60 отдельных иконок (57 gap + 3 weak), а **24–32 painted-иконки** по семействам.
Это закрывает почти все 319 заклинаний при сохранении единого стиля; остальные
5–10% остаются на осознанный generic fallback.
`
fs.writeFileSync(path.join(here, 'gaps.md'), gapsMd)

function gapNeed(group) {
  const map = {
    Summon: 'существо/призыв: зверь, фейри, небожитель, элементаль, нежить, конструкт, фамильяр, скакун, слуга, рой',
    Illusion: 'зеркало/маска/двойник/морок/мираж/сон',
    'Utility / space': 'хижина/особняк/тайник/ключ/свиток/сигнализация/складное пространство',
    'Communication / senses': 'уста/язык/телепатия/послание/ночное зрение/поиск',
    'Damage types': 'кислота и силовое поле отдельно от огня/яда',
    'Terrain / nature': 'растительность/почва/скользкая поверхность',
    Special: 'взгляд/одержимость/остановка времени'
  }
  return map[group] || 'уточнить'
}

console.log(JSON.stringify(coverage, null, 2))
console.log('Written: spell-icon-map.json, spell-icon-map.csv, coverage.json, contact-sheet.html, gaps.md')
