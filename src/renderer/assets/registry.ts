import antitoxin from './items/antitoxin.png'
import explorersPack from './items/explorers-pack.png'
import hempenRope from './items/hempen-rope.png'
import potionOfHealing from './items/potion-of-healing.png'
import scrollOfProtection from './items/scroll-of-protection.png'
import torch from './items/torch.png'
import breastplate from './items/equipment/breastplate.png'
import chainMail from './items/equipment/chain-mail.png'
import chainShirt from './items/equipment/chain-shirt.png'
import draconicResilience from './items/equipment/draconic-resilience.png'
import halfPlate from './items/equipment/half-plate.png'
import hide from './items/equipment/hide.png'
import leather from './items/equipment/leather.png'
import mageArmor from './items/equipment/mage-armor.png'
import padded from './items/equipment/padded.png'
import plate from './items/equipment/plate.png'
import ringMail from './items/equipment/ring-mail.png'
import scaleMail from './items/equipment/scale-mail.png'
import shield from './items/equipment/shield.png'
import splint from './items/equipment/splint.png'
import studdedLeather from './items/equipment/studded-leather.png'
import unarmored from './items/equipment/unarmored.png'
import unarmoredDefenseBarbarian from './items/equipment/unarmored-defense-barbarian.png'
import unarmoredDefenseMonk from './items/equipment/unarmored-defense-monk.png'
import battleaxe from './items/equipment/battleaxe.png'
import blowgun from './items/equipment/blowgun.png'
import club from './items/equipment/club.png'
import crossbowHand from './items/equipment/crossbow-hand.png'
import crossbowHeavy from './items/equipment/crossbow-heavy.png'
import crossbowLight from './items/equipment/crossbow-light.png'
import dagger from './items/equipment/dagger.png'
import dart from './items/equipment/dart.png'
import flail from './items/equipment/flail.png'
import glaive from './items/equipment/glaive.png'
import greataxe from './items/equipment/greataxe.png'
import greatclub from './items/equipment/greatclub.png'
import greatsword from './items/equipment/greatsword.png'
import halberd from './items/equipment/halberd.png'
import handaxe from './items/equipment/handaxe.png'
import javelin from './items/equipment/javelin.png'
import lance from './items/equipment/lance.png'
import lightHammer from './items/equipment/light-hammer.png'
import longbow from './items/equipment/longbow.png'
import longsword from './items/equipment/longsword.png'
import mace from './items/equipment/mace.png'
import maul from './items/equipment/maul.png'
import morningstar from './items/equipment/morningstar.png'
import net from './items/equipment/net.png'
import pike from './items/equipment/pike.png'
import quarterstaff from './items/equipment/quarterstaff.png'
import rapier from './items/equipment/rapier.png'
import scimitar from './items/equipment/scimitar.png'
import shortbow from './items/equipment/shortbow.png'
import shortsword from './items/equipment/shortsword.png'
import sickle from './items/equipment/sickle.png'
import sling from './items/equipment/sling.png'
import spear from './items/equipment/spear.png'
import trident from './items/equipment/trident.png'
import warPick from './items/equipment/war-pick.png'
import warhammer from './items/equipment/warhammer.png'
import whip from './items/equipment/whip.png'
import crownGuard from './portraits/crown-guard.svg'
import dorna from './portraits/dorna-kamnever.svg'
import kai from './portraits/kai-vorobey.svg'
import liel from './portraits/liel-vetrokrylaya.svg'

export interface PortraitAsset {
  src: string
  alt: string
  /** Colour used by the initials fallback while a real portrait is missing. */
  accent: string
}

export type PortraitKey = 'pc-liyel' | 'comp-dorna' | 'comp-kai' | 'enemy-crown-guard'

/**
 * Character and enemy portraits shown in the party rail, initiative cards and
 * the traveler's notes. Keys are stable content ids; names are accepted as a
 * convenience by `getCharacterPortrait`.
 */
export const characterPortraits: Record<PortraitKey, PortraitAsset> = {
  'pc-liyel': { src: liel, alt: 'Лиэль Ветрокрылая', accent: '#54765b' },
  'comp-dorna': { src: dorna, alt: 'Дорна Камневер', accent: '#55707a' },
  'comp-kai': { src: kai, alt: 'Кай Воробей', accent: '#5a5145' },
  'enemy-crown-guard': { src: crownGuard, alt: 'Страж расколотой короны', accent: '#5c3a3a' }
}

const portraitAliases: Record<string, PortraitKey> = {
  liel: 'pc-liyel',
  'liel-vetrokrylaya': 'pc-liyel',
  'лиэль': 'pc-liyel',
  'лиэль ветрокрылая': 'pc-liyel',
  dorna: 'comp-dorna',
  'dorna-kamnever': 'comp-dorna',
  'дорна': 'comp-dorna',
  'дорна камневер': 'comp-dorna',
  kai: 'comp-kai',
  'kai-vorobey': 'comp-kai',
  'кай': 'comp-kai',
  'кай воробей': 'comp-kai',
  'crown-guard': 'enemy-crown-guard',
  'boss-crown-guard': 'enemy-crown-guard',
  'страж короны': 'enemy-crown-guard',
  'страж расколотой короны': 'enemy-crown-guard'
}

export interface ItemIconAsset {
  src: string
  alt: string
  /**
   * True when the source pack has no one-to-one match for the catalog item and
   * the nearest thematic icon is used instead. The UI may still show the icon;
   * this flag is for asset audits and previews.
   */
  fallback?: boolean
  /** Original Colorless Lab file name (256 px), kept for provenance. */
  source?: string
}

export type ItemIconKey =
  | 'potion-of-healing'
  | 'scroll-of-protection'
  | 'antitoxin'
  | 'torch'
  | 'hempen-rope'
  | 'explorers-pack'

/**
 * Shop and inventory illustrations. Goods use the six-item Colorless Lab
 * starter set; equipment is registered separately in `equipmentIcons` so the
 * shop ids stay stable.
 */
export const itemIcons: Record<ItemIconKey, ItemIconAsset> = {
  'potion-of-healing': { src: potionOfHealing, alt: 'Зелье лечения' },
  'scroll-of-protection': { src: scrollOfProtection, alt: 'Свиток защиты' },
  antitoxin: { src: antitoxin, alt: 'Противоядие' },
  torch: { src: torch, alt: 'Факел' },
  'hempen-rope': { src: hempenRope, alt: 'Пеньковая верёвка' },
  'explorers-pack': { src: explorersPack, alt: 'Набор путешественника' }
}

/**
 * Armor and weapon icons from the SRD catalog. Keys are the stable content ids
 * from `armor.normalized.json` / `weapons.normalized.json`; files live in
 * `assets/items/equipment/<id>.png`.
 */
export const equipmentIcons: Record<string, ItemIconAsset> = {
  // Armor (18)
  breastplate: { src: breastplate, alt: 'Нагрудник', source: 'C08_05_iron_breastplate.png' },
  'chain-mail': { src: chainMail, alt: 'Кольчуга', source: 'C08_04_chainmail.png' },
  'chain-shirt': {
    src: chainShirt,
    alt: 'Кольчужная рубаха',
    fallback: true,
    source: 'C08_04_chainmail.png'
  },
  'draconic-resilience': {
    src: draconicResilience,
    alt: 'Драконья стойкость',
    fallback: true,
    source: 'C17_05_dragon_scale.png'
  },
  'half-plate': {
    src: halfPlate,
    alt: 'Полулаты',
    fallback: true,
    source: 'C08_05_iron_breastplate.png'
  },
  hide: { src: hide, alt: 'Шкура', fallback: true, source: 'C08_11_fur_coat.png' },
  leather: { src: leather, alt: 'Кожаная броня', source: 'C08_03_leather_armor.png' },
  'mage-armor': {
    src: mageArmor,
    alt: 'Доспех мага',
    fallback: true,
    source: 'C08_07_wizard_robe.png'
  },
  padded: {
    src: padded,
    alt: 'Стёганая броня',
    fallback: true,
    source: 'C08_01_cloth_tunic.png'
  },
  plate: { src: plate, alt: 'Латный доспех', source: 'C08_06_knight_plate_armor.png' },
  'ring-mail': {
    src: ringMail,
    alt: 'Кольчатая броня',
    fallback: true,
    source: 'C08_04_chainmail.png'
  },
  'scale-mail': {
    src: scaleMail,
    alt: 'Чешуйчатая броня',
    fallback: true,
    source: 'C08_13_dragon_scale_armor.png'
  },
  shield: { src: shield, alt: 'Щит', source: 'C06_03_round_shield.png' },
  splint: { src: splint, alt: 'Наборная броня', fallback: true, source: 'C08_16_ash_armor.png' },
  'studded-leather': {
    src: studdedLeather,
    alt: 'Клёпаная кожаная броня',
    fallback: true,
    source: 'C08_09_thief_garb.png'
  },
  unarmored: {
    src: unarmored,
    alt: 'Без брони',
    fallback: true,
    source: 'C08_02_traveler_s_clothes.png'
  },
  'unarmored-defense-barbarian': {
    src: unarmoredDefenseBarbarian,
    alt: 'Без брони (варвар)',
    fallback: true,
    source: 'C17_03_beast_pelt.png'
  },
  'unarmored-defense-monk': {
    src: unarmoredDefenseMonk,
    alt: 'Без брони (монах)',
    fallback: true,
    source: 'C08_08_healer_s_robe.png'
  },

  // Weapons (37)
  battleaxe: { src: battleaxe, alt: 'Боевой топор', source: 'C02_02_battle_axe.png' },
  blowgun: { src: blowgun, alt: 'Духовая трубка', source: 'C05_15_blowgun.png' },
  club: { src: club, alt: 'Дубинка', fallback: true, source: 'C02_06_smith_s_hammer.png' },
  'crossbow-hand': {
    src: crossbowHand,
    alt: 'Ручной арбалет',
    fallback: true,
    source: 'C03_12_crossbow.png'
  },
  'crossbow-heavy': {
    src: crossbowHeavy,
    alt: 'Тяжёлый арбалет',
    fallback: true,
    source: 'C03_12_crossbow.png'
  },
  'crossbow-light': {
    src: crossbowLight,
    alt: 'Лёгкий арбалет',
    fallback: true,
    source: 'C03_12_crossbow.png'
  },
  dagger: { src: dagger, alt: 'Кинжал', source: 'C05_02_dagger.png' },
  dart: { src: dart, alt: 'Дротик', fallback: true, source: 'C05_06_throwing_knives.png' },
  flail: { src: flail, alt: 'Цеп', source: 'C02_09_flail.png' },
  glaive: { src: glaive, alt: 'Глефа', source: 'C03_05_glaive.png' },
  greataxe: { src: greataxe, alt: 'Секира', source: 'C02_05_great_axe.png' },
  greatclub: {
    src: greatclub,
    alt: 'Палица',
    fallback: true,
    source: 'C04_01_wooden_staff.png'
  },
  greatsword: { src: greatsword, alt: 'Двуручный меч', source: 'C01_06_greatsword.png' },
  halberd: { src: halberd, alt: 'Алебарда', source: 'C03_06_halberd.png' },
  handaxe: { src: handaxe, alt: 'Ручной топор', source: 'C02_01_hand_axe.png' },
  javelin: { src: javelin, alt: 'Метательное копьё', source: 'C03_07_javelin.png' },
  lance: { src: lance, alt: 'Копьё всадника', source: 'C03_03_jousting_lance.png' },
  'light-hammer': {
    src: lightHammer,
    alt: 'Лёгкий молот',
    fallback: true,
    source: 'C02_06_smith_s_hammer.png'
  },
  longbow: { src: longbow, alt: 'Длинный лук', source: 'C03_10_longbow.png' },
  longsword: { src: longsword, alt: 'Длинный меч', source: 'C01_03_steel_longsword.png' },
  mace: { src: mace, alt: 'Булава', source: 'C02_08_flanged_mace.png' },
  maul: { src: maul, alt: 'Молот', source: 'C02_10_stone_maul.png' },
  morningstar: {
    src: morningstar,
    alt: 'Моргенштерн',
    fallback: true,
    source: 'C02_08_flanged_mace.png'
  },
  net: { src: net, alt: 'Сеть', source: 'C05_16_throwing_net.png' },
  pike: { src: pike, alt: 'Пика', fallback: true, source: 'C03_01_wooden_spear.png' },
  quarterstaff: { src: quarterstaff, alt: 'Боевой посох', source: 'C04_01_wooden_staff.png' },
  rapier: { src: rapier, alt: 'Рапира', source: 'C01_07_rapier.png' },
  scimitar: { src: scimitar, alt: 'Скимитар', source: 'C01_05_scimitar.png' },
  shortbow: { src: shortbow, alt: 'Короткий лук', source: 'C03_09_short_bow.png' },
  shortsword: {
    src: shortsword,
    alt: 'Короткий меч',
    fallback: true,
    source: 'C01_02_iron_sword.png'
  },
  sickle: {
    src: sickle,
    alt: 'Серп',
    fallback: true,
    source: 'C01_08_curved_single_edged_blade.png'
  },
  sling: { src: sling, alt: 'Праща', source: 'C05_12_sling.png' },
  spear: { src: spear, alt: 'Копьё', source: 'C03_02_iron_spear.png' },
  trident: { src: trident, alt: 'Трезубец', source: 'C03_04_trident.png' },
  'war-pick': { src: warPick, alt: 'Клевец', fallback: true, source: 'C20_04_pickaxe.png' },
  warhammer: { src: warhammer, alt: 'Боевой молот', source: 'C02_07_war_hammer.png' },
  whip: { src: whip, alt: 'Кнут', fallback: true, source: 'C20_03_coil_of_rope.png' }
}

const itemAliases: Record<string, string> = {
  // Existing shop goods
  'potion-of-healing': 'potion-of-healing',
  'healing-potion': 'potion-of-healing',
  potion: 'potion-of-healing',
  'зелье лечения': 'potion-of-healing',
  'scroll-of-protection': 'scroll-of-protection',
  'scroll-protection': 'scroll-of-protection',
  'свиток защиты': 'scroll-of-protection',
  antitoxin: 'antitoxin',
  'противоядие': 'antitoxin',
  'противогриб': 'antitoxin',
  torch: 'torch',
  'факел': 'torch',
  'hempen-rope': 'hempen-rope',
  rope: 'hempen-rope',
  'пеньковая верёвка': 'hempen-rope',
  'пеньковая веревка': 'hempen-rope',
  'explorers-pack': 'explorers-pack',
  "explorer's-pack": 'explorers-pack',
  'набор путешественника': 'explorers-pack'
}

/**
 * Display-name aliases for the SRD equipment catalog. Hyphenated ids already
 * resolve directly; these entries cover spaces, punctuation and Russian names.
 */
const equipmentAliases: Record<string, string> = {
  // Armor — English
  'breast plate': 'breastplate',
  'chain mail': 'chain-mail',
  chainmail: 'chain-mail',
  'chain shirt': 'chain-shirt',
  'draconic resilience': 'draconic-resilience',
  'half plate': 'half-plate',
  halfplate: 'half-plate',
  'mage armor': 'mage-armor',
  'ring mail': 'ring-mail',
  ringmail: 'ring-mail',
  'scale mail': 'scale-mail',
  scalemail: 'scale-mail',
  'splint mail': 'splint',
  'studded leather': 'studded-leather',
  'studded leather armor': 'studded-leather',
  'unarmored defense (barbarian)': 'unarmored-defense-barbarian',
  'unarmored defense barbarian': 'unarmored-defense-barbarian',
  'unarmored-defense (barbarian)': 'unarmored-defense-barbarian',
  'unarmored defense (monk)': 'unarmored-defense-monk',
  'unarmored defense monk': 'unarmored-defense-monk',
  'unarmored-defense (monk)': 'unarmored-defense-monk',

  // Armor — Russian
  нагрудник: 'breastplate',
  кираса: 'breastplate',
  кольчуга: 'chain-mail',
  'кольчужная рубаха': 'chain-shirt',
  'драконья стойкость': 'draconic-resilience',
  полулаты: 'half-plate',
  'полулатный доспех': 'half-plate',
  шкура: 'hide',
  'шкурная броня': 'hide',
  'кожаная броня': 'leather',
  'кожаный доспех': 'leather',
  'доспех мага': 'mage-armor',
  'магический доспех': 'mage-armor',
  'стёганая броня': 'padded',
  'стеганая броня': 'padded',
  стёганка: 'padded',
  'латная броня': 'plate',
  'латный доспех': 'plate',
  латы: 'plate',
  'кольчатая броня': 'ring-mail',
  'чешуйчатая броня': 'scale-mail',
  щит: 'shield',
  'наборная броня': 'splint',
  сплинт: 'splint',
  'клёпаная кожаная броня': 'studded-leather',
  'клепаная кожаная броня': 'studded-leather',
  'клёпаная кожа': 'studded-leather',
  'клепаная кожа': 'studded-leather',
  'без брони': 'unarmored',
  'без брони (варвар)': 'unarmored-defense-barbarian',
  'без брони варвар': 'unarmored-defense-barbarian',
  'без брони (монах)': 'unarmored-defense-monk',
  'без брони монах': 'unarmored-defense-monk',

  // Weapons — English
  'battle axe': 'battleaxe',
  'blow gun': 'blowgun',
  'crossbow, hand': 'crossbow-hand',
  'hand crossbow': 'crossbow-hand',
  'crossbow, heavy': 'crossbow-heavy',
  'heavy crossbow': 'crossbow-heavy',
  'crossbow, light': 'crossbow-light',
  'light crossbow': 'crossbow-light',
  'great axe': 'greataxe',
  'great club': 'greatclub',
  'great sword': 'greatsword',
  'hand axe': 'handaxe',
  'light hammer': 'light-hammer',
  'long bow': 'longbow',
  'long sword': 'longsword',
  'morning star': 'morningstar',
  'quarter staff': 'quarterstaff',
  'short bow': 'shortbow',
  'short sword': 'shortsword',
  'war pick': 'war-pick',
  warpick: 'war-pick',
  'war hammer': 'warhammer',

  // Weapons — Russian
  'боевой топор': 'battleaxe',
  'духовая трубка': 'blowgun',
  дубинка: 'club',
  палка: 'club',
  'ручной арбалет': 'crossbow-hand',
  'тяжёлый арбалет': 'crossbow-heavy',
  'тяжелый арбалет': 'crossbow-heavy',
  'лёгкий арбалет': 'crossbow-light',
  'легкий арбалет': 'crossbow-light',
  кинжал: 'dagger',
  дротик: 'dart',
  цеп: 'flail',
  кистень: 'flail',
  глефа: 'glaive',
  секира: 'greataxe',
  'большой топор': 'greataxe',
  палица: 'greatclub',
  'большая дубинка': 'greatclub',
  'двуручный меч': 'greatsword',
  'большой меч': 'greatsword',
  алебарда: 'halberd',
  'ручной топор': 'handaxe',
  'метательное копьё': 'javelin',
  'метательное копье': 'javelin',
  'копьё всадника': 'lance',
  'копье всадника': 'lance',
  'рыцарское копьё': 'lance',
  'рыцарское копье': 'lance',
  ланс: 'lance',
  'лёгкий молот': 'light-hammer',
  'легкий молот': 'light-hammer',
  'длинный лук': 'longbow',
  'длинный меч': 'longsword',
  булава: 'mace',
  молот: 'maul',
  кувалда: 'maul',
  моргенштерн: 'morningstar',
  сеть: 'net',
  пика: 'pike',
  'боевой посох': 'quarterstaff',
  посох: 'quarterstaff',
  рапира: 'rapier',
  скимитар: 'scimitar',
  'короткий лук': 'shortbow',
  'короткий меч': 'shortsword',
  серп: 'sickle',
  праща: 'sling',
  копьё: 'spear',
  копье: 'spear',
  трезубец: 'trident',
  клевец: 'war-pick',
  'боевой клевец': 'war-pick',
  кирка: 'war-pick',
  'боевой молот': 'warhammer',
  кнут: 'whip',
  хлыст: 'whip'
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function findIcon(key: string): ItemIconAsset | undefined {
  if (Object.prototype.hasOwnProperty.call(itemIcons, key)) {
    return itemIcons[key as ItemIconKey]
  }
  if (Object.prototype.hasOwnProperty.call(equipmentIcons, key)) {
    return equipmentIcons[key]
  }
  return undefined
}

export function getCharacterPortrait(keyOrName?: string | null): PortraitAsset | undefined {
  if (!keyOrName) return undefined
  const normalized = normalize(keyOrName)
  const key = portraitAliases[normalized] ?? (normalized as PortraitKey)
  return characterPortraits[key] ?? undefined
}

export function getItemIcon(keyOrName?: string | null): ItemIconAsset | undefined {
  if (!keyOrName) return undefined
  const normalized = normalize(keyOrName)
  const alias = itemAliases[normalized] ?? equipmentAliases[normalized]
  const direct = findIcon(alias ?? normalized)
  if (direct !== undefined) return direct

  // Catalogue names such as "Crossbow, hand" and "Explorer's Pack" differ from
  // their ids only by punctuation/spaces; try the slug before giving up.
  const slug = normalized.replace(/[(),']/g, '').replace(/\s+/g, '-')
  return findIcon(slug)
}

/** Two-letter fallback used when a character has no portrait yet. */
export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const first = parts[0]?.[0] ?? '?'
  const second = parts[1]?.[0] ?? ''
  return `${first}${second}`.toUpperCase()
}
