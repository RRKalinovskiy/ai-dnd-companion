import type {
  AbilityScores,
  CharacterSheet,
  ClassDefinition,
  Currency,
  Item
} from '../shared/contracts'
import type { LoadoutTier } from '../shared/loadouts'
import { LoadoutTierSchema } from '../shared/loadouts'
import { itemStatsFor } from '../content/adventuringGear'
import {
  getLoadoutDefinition,
  isRecommendedBackground,
  isRecommendedClass,
  type LoadoutItem
} from '../content/loadouts'
import { findEquipment } from '../content/equipment'
import { srd2014Pack } from '../content/srd'
import { computeArmorClass } from './equipment'
import {
  equipStartingKit,
  isBodyArmor,
  isShield,
  isTwoHandedWeapon,
  isWeapon
} from './inventory'

/**
 * Pure starting-loadout resolver (Phase 6 V0, freeze §11.1).
 *
 * One resolver feeds both the builder preview and `buildCharacter`, so the AC
 * shown before creation is computed from exactly the inventory the sheet will
 * receive. The resolver never reads a client-supplied item list or price: the
 * only input is `{ tier, classId, background? }` plus optional ability scores
 * for warnings.
 */

export interface ResolvedLoadoutRow {
  itemId: string
  name: string
  quantity: number
  essential: boolean
  equipped: boolean
  costCp: number
  weightLb: number
}

export interface StartingLoadoutAudit {
  /** Sum of `costCp × quantity`, excluding 0-gp essentials. */
  kitValueCp: number
  cashCp: number
  totalValueCp: number
  /** Highest unit price in the kit, excluding essentials. */
  maxItemCostCp: number
  /** Number of merged rows, not the sum of quantities. */
  itemRows: number
  weightLb: number
}

export interface ResolvedStartingLoadout {
  tier: LoadoutTier
  loadoutId: string
  version: number
  items: Item[]
  rows: ResolvedLoadoutRow[]
  currencyCp: number
  currency: Currency
  warnings: string[]
  audit: StartingLoadoutAudit
  recommended: boolean
}

export interface ResolveStartingLoadoutOptions {
  classId: string
  tier: LoadoutTier
  background?: string
  abilities?: AbilityScores
}

export interface ApplyStartingLoadoutOptions {
  tier: LoadoutTier
  classId?: string
  background?: string
}

const CURRENCY_GP_CP = 100
const CURRENCY_SP_CP = 10
const MAX_QUANTITY = 99

const WEAPON_PROFICIENCY_NAME: Readonly<Record<string, string>> = {
  battleaxe: 'battleaxes',
  blowgun: 'blowguns',
  club: 'clubs',
  'crossbow-hand': 'hand crossbows',
  'crossbow-heavy': 'heavy crossbows',
  'crossbow-light': 'light crossbows',
  dagger: 'daggers',
  dart: 'darts',
  flail: 'flails',
  glaive: 'glaives',
  greataxe: 'greataxes',
  greatclub: 'greatclubs',
  greatsword: 'greatswords',
  halberd: 'halberds',
  handaxe: 'handaxes',
  javelin: 'javelins',
  lance: 'lances',
  'light-hammer': 'light hammers',
  longbow: 'longbows',
  longsword: 'longswords',
  mace: 'maces',
  maul: 'mauls',
  morningstar: 'morningstars',
  net: 'nets',
  pike: 'pikes',
  quarterstaff: 'quarterstaffs',
  rapier: 'rapiers',
  scimitar: 'scimitars',
  shortbow: 'shortbows',
  shortsword: 'shortswords',
  sickle: 'sickles',
  sling: 'slings',
  spear: 'spears',
  trident: 'tridents',
  'war-pick': 'war picks',
  warhammer: 'warhammers',
  whip: 'whips'
}

/** Druids will not wear metal body armor; the shield in our kits is wood. */
const DRUID_FORBIDDEN_ARMOR = new Set([
  'chain-mail',
  'chain-shirt',
  'scale-mail',
  'breastplate',
  'half-plate',
  'ring-mail',
  'splint',
  'plate',
  'studded-leather'
])

function classDefinitionFor(classId: string): ClassDefinition {
  const classDef = srd2014Pack.classes.find((candidate) => candidate.id === classId)
  if (classDef === undefined) {
    throw new Error(`Класс "${classId}" не найден в контенте 5e 2014.`)
  }
  return classDef
}

function assertQuantity(itemId: string, quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new Error(
      `Количество предмета "${itemId}" должно быть целым от 1 до ${MAX_QUANTITY}.`
    )
  }
}

/**
 * Merges identical item ids, summing quantities. First-seen order is kept so
 * the result is deterministic and class armor/weapon slots appear before
 * gear. An item stays essential only when every occurrence is essential.
 */
export function mergeLoadoutItems(
  ...groups: ReadonlyArray<readonly LoadoutItem[]>
): LoadoutItem[] {
  const merged = new Map<string, LoadoutItem>()

  for (const group of groups) {
    for (const entry of group) {
      assertQuantity(entry.itemId, entry.quantity)
      const existing = merged.get(entry.itemId)

      if (existing === undefined) {
        const copy: LoadoutItem = {
          itemId: entry.itemId,
          quantity: entry.quantity
        }
        if (entry.equip !== undefined) copy.equip = entry.equip
        if (entry.essential === true) copy.essential = true
        merged.set(entry.itemId, copy)
        continue
      }

      const quantity = existing.quantity + entry.quantity
      if (quantity > MAX_QUANTITY) {
        throw new Error(
          `Количество предмета "${entry.itemId}" превышает ${MAX_QUANTITY}.`
        )
      }

      const next: LoadoutItem = {
        itemId: existing.itemId,
        quantity
      }
      if (existing.equip !== undefined) next.equip = existing.equip
      if (existing.essential === true && entry.essential === true) next.essential = true
      merged.set(entry.itemId, next)
    }
  }

  return [...merged.values()]
}

function createInventoryRows(rows: readonly LoadoutItem[]): Item[] {
  const inventory: Item[] = []

  for (const row of rows) {    const source = findEquipment(row.itemId)
    if (source === undefined) {
      throw new Error(`Снаряжение "${row.itemId}" не найдено в каталоге.`)
    }

    const copy = structuredClone(source)
    copy.quantity = row.quantity
    copy.equipped = false

    // The Phase 4 armor/weapon JSON does not carry cost/weight yet. Enrich the
    // clone (never the shared catalog) so the sheet and preview show the same
    // official weight even before the S1 normalizer lands.
    const stats = itemStatsFor(row.itemId, source)
    if (stats !== undefined) {
      copy.properties = {
        ...copy.properties,
        costCp:
          typeof copy.properties.costCp === 'number'
            ? copy.properties.costCp
            : stats.costCp,
        weightLb:
          typeof copy.properties.weightLb === 'number'
            ? copy.properties.weightLb
            : stats.weightLb,
        costSource:
          typeof copy.properties.costSource === 'string'
            ? copy.properties.costSource
            : stats.costSource,
        weightSource:
          typeof copy.properties.weightSource === 'string'
            ? copy.properties.weightSource
            : stats.weightSource
      }
    }

    inventory.push(copy)
  }

  return equipStartingKit(inventory)
}

/**
 * Public wrapper for callers that already have a merged/partial item list.
 * It merges duplicates, validates ids, attaches item stats and applies
 * `equipStartingKit`.
 */
export function createInventoryFromLoadout(items: readonly LoadoutItem[]): Item[] {
  return createInventoryRows(mergeLoadoutItems(items))
}

function normalizeWeaponCategory(category: string): 'simple' | 'martial' | null {
  if (category === 'simple-melee' || category === 'simple-ranged') {
    return 'simple'
  }
  if (category === 'martial-melee' || category === 'martial-ranged') {
    return 'martial'
  }
  return null
}

function proficiencyList(values: readonly string[]): Set<string> {
  return new Set(values.map((value) => value.trim().toLowerCase()))
}

function hasArmorProficiency(
  classDef: ClassDefinition,
  armorType: string
): boolean {
  const proficiencies = proficiencyList(classDef.armorProficiencies)
  if (armorType === 'shield') {
    return proficiencies.has('shields')
  }
  if (proficiencies.has('all armor')) {
    return true
  }
  return proficiencies.has(`${armorType} armor`)
}

function hasWeaponProficiency(classDef: ClassDefinition, item: Item): boolean {
  const proficiencies = proficiencyList(classDef.weaponProficiencies)
  const category =
    typeof item.properties.category === 'string'
      ? normalizeWeaponCategory(item.properties.category)
      : null

  if (category === 'simple' && proficiencies.has('simple weapons')) {
    return true
  }
  if (category === 'martial' && proficiencies.has('martial weapons')) {
    return true
  }

  const named = WEAPON_PROFICIENCY_NAME[item.id]
  return named !== undefined && proficiencies.has(named)
}

/**
 * Hard legality checks for a tier kit. Returns human-readable issues instead
 * of throwing so the same function can power manual-mode warnings. Tier mode
 * treats a non-empty result as an error.
 */
export function loadoutIssuesForClass(
  classId: string,
  items: readonly Item[]
): string[] {
  const classDef = classDefinitionFor(classId)
  const issues: string[] = []
  const equipped = items.filter((item) => item.equipped)
  const bodyArmor = items.filter(isBodyArmor)
  const shields = items.filter(isShield)
  const equippedWeapons = equipped.filter(isWeapon)
  const equippedTwoHanded = equippedWeapons.filter(isTwoHandedWeapon)
  const equippedShields = equipped.filter(isShield)

  if (bodyArmor.length > 1) {
    issues.push('в наборе больше одной брони тела.')
  }
  if (shields.length > 1) {
    issues.push('в наборе больше одного щита.')
  }
  if (equippedWeapons.length > 2) {
    issues.push('экипировано больше двух одноручных оружий.')
  }
  if (equippedTwoHanded.length > 1) {
    issues.push('экипировано больше одного двуручного оружия.')
  }
  if (equippedTwoHanded.length > 0 && equippedShields.length > 0) {
    issues.push('двуручное оружие несовместимо со щитом.')
  }

  for (const item of items) {
    if (isBodyArmor(item)) {
      const armorType =
        typeof item.properties.armorType === 'string'
          ? item.properties.armorType.trim().toLowerCase()
          : ''
      if (armorType === '') {
        issues.push(`у предмета "${item.name}" не указан тип брони.`)
      } else if (!hasArmorProficiency(classDef, armorType)) {
        issues.push(`класс не владеет бронёй "${item.name}".`)
      }
      if (classId === 'druid' && DRUID_FORBIDDEN_ARMOR.has(item.id)) {
        issues.push(`друид не носит металлическую броню "${item.name}".`)
      }
      continue
    }

    if (isShield(item)) {
      if (!hasArmorProficiency(classDef, 'shield')) {
        issues.push(`класс не владеет щитом "${item.name}".`)
      }
      continue
    }

    if (isWeapon(item) && !hasWeaponProficiency(classDef, item)) {
      issues.push(`класс не владеет оружием "${item.name}".`)
    }
  }

  if (classId === 'monk' && (bodyArmor.length > 0 || shields.length > 0)) {
    issues.push('монах не носит броню и щит: Защита без доспехов перестаёт работать.')
  }

  if (
    (classId === 'wizard' || classId === 'sorcerer') &&
    (bodyArmor.length > 0 || shields.length > 0)
  ) {
    issues.push('класс не носит броню и щит.')
  }

  return issues
}

/** Tier mode is strict: any issue is a content error, not a warning. */
export function validateLoadoutForClass(
  classId: string,
  items: readonly Item[]
): void {
  const issues = loadoutIssuesForClass(classId, items)
  if (issues.length > 0) {
    throw new Error(
      `Нелегальный стартовый набор для класса "${classId}": ${issues.join(' ')}`
    )
  }
}

/** Manual mode keeps the old sandbox behaviour: issues are warnings only. */
export function customLoadoutWarnings(
  classId: string,
  items: readonly Item[]
): string[] {
  const issues = loadoutIssuesForClass(classId, items)
  return issues.map((issue) => {
    const sentence = `${issue.charAt(0).toUpperCase()}${issue.slice(1)}`
    return `${sentence} Штрафы 5e в ручном режиме не автоматизированы; для сбалансированного старта выберите тир.`
  })
}

export function currencyFromCp(totalCp: number): Currency {
  if (!Number.isSafeInteger(totalCp) || totalCp < 0) {
    throw new Error('Сумма в меди должна быть неотрицательным целым числом.')
  }
  return {
    cp: totalCp % CURRENCY_SP_CP,
    sp: Math.floor((totalCp % CURRENCY_GP_CP) / CURRENCY_SP_CP),
    ep: 0,
    gp: Math.floor(totalCp / CURRENCY_GP_CP),
    pp: 0
  }
}

export function currencyToCp(currency: Currency): number {
  const values = [currency.cp, currency.sp, currency.ep, currency.gp, currency.pp]
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error('Валюта должна состоять из неотрицательных целых чисел.')
  }
  return (
    currency.cp +
    currency.sp * CURRENCY_SP_CP +
    currency.ep * 50 +
    currency.gp * CURRENCY_GP_CP +
    currency.pp * 1000
  )
}

function warningForClass(classId: string, tier: LoadoutTier): string[] {
  const warnings: string[] = []
  if (classId === 'monk') {
    warnings.push('Монах не носит броню и щит: AC = 10 + ЛОВ + МДР.')
  }
  if (classId === 'wizard') {
    warnings.push('У волшебника нет брони; книга и фокус — в рюкзаке.')
  }
  if (classId === 'druid') {
    warnings.push('Друид не носит металлическую броню; набор использует кожу и дерево.')
  }
  if (
    tier === 'pauper' &&
    (classId === 'ranger' ||
      classId === 'fighter' ||
      classId === 'paladin' ||
      classId === 'barbarian')
  ) {
    warnings.push(
      'Бедняк без брони и дальнего оружия особенно уязвим на 1 уровне; держитесь отряда.'
    )
  }
  return warnings
}

function strengthWarnings(inventory: readonly Item[], abilities?: AbilityScores): string[] {
  if (abilities === undefined) {
    return []
  }

  const warnings: string[] = []
  for (const item of inventory) {
    if (!item.equipped || !isBodyArmor(item)) continue
    const required = item.properties.strength
    if (
      typeof required === 'number' &&
      Number.isFinite(required) &&
      abilities.str < required
    ) {
      warnings.push(
        `«${item.name}» требует СИЛ ${required}; иначе скорость −10 фт (правило 5e, в MVP показываем предупреждение).`
      )
    }
  }

  const totalWeight = inventoryWeightLb(inventory)
  const capacity = abilities.str * 15
  if (totalWeight > capacity) {
    warnings.push(
      `Вес ${formatPounds(totalWeight)} lb при грузоподъёмности ${capacity} lb (СИЛ ${abilities.str} × 15).`
    )
  }

  return warnings
}

export function inventoryWeightLb(items: readonly Item[]): number {
  let total = 0
  for (const item of items) {
    const stats = itemStatsFor(item.id, item)
    if (stats !== undefined) {
      total += stats.weightLb * item.quantity
    }
  }
  return roundPounds(total)
}

function roundPounds(value: number): number {
  return Math.round(value * 10) / 10
}

function formatPounds(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function buildRows(
  merged: readonly LoadoutItem[],
  inventory: readonly Item[]
): ResolvedLoadoutRow[] {
  return merged.map((entry) => {
    const item = inventory.find((candidate) => candidate.id === entry.itemId)
    if (item === undefined) {
      throw new Error(`Предмет "${entry.itemId}" потерялся при создании инвентаря.`)
    }
    const stats = itemStatsFor(entry.itemId, item)
    return {
      itemId: entry.itemId,
      name: item.name,
      quantity: entry.quantity,
      essential: entry.essential === true,
      equipped: item.equipped,
      costCp: stats?.costCp ?? 0,
      weightLb: stats?.weightLb ?? 0
    }
  })
}

function auditRows(rows: readonly ResolvedLoadoutRow[], currencyCp: number): StartingLoadoutAudit {
  let kitValueCp = 0
  let maxItemCostCp = 0
  let weightLb = 0

  for (const row of rows) {
    weightLb += row.weightLb * row.quantity
    if (row.essential) continue
    kitValueCp += row.costCp * row.quantity
    maxItemCostCp = Math.max(maxItemCostCp, row.costCp)
  }

  return {
    kitValueCp,
    cashCp: currencyCp,
    totalValueCp: kitValueCp + currencyCp,
    maxItemCostCp,
    itemRows: rows.length,
    weightLb: roundPounds(weightLb)
  }
}

/**
 * Resolves a tier for one class. Pure and deterministic: the same input gives
 * the same item order, quantities, currency and audit.
 */
export function resolveStartingLoadout(
  options: ResolveStartingLoadoutOptions
): ResolvedStartingLoadout {
  const parsedTier = LoadoutTierSchema.safeParse(options.tier)
  if (!parsedTier.success) {
    throw new Error(`Неизвестный стартовый тир: "${String(options.tier)}".`)
  }
  const tier = parsedTier.data
  const definition = getLoadoutDefinition(tier)
  const classDef = classDefinitionFor(options.classId)
  const kit = definition.classKits[classDef.id]

  if (kit === undefined) {
    throw new Error(
      `Для класса "${classDef.id}" нет стартового набора; выберите ручной режим.`
    )
  }

  const merged = mergeLoadoutItems(kit, definition.commonItems)
  const inventory = createInventoryRows(merged)
  validateLoadoutForClass(classDef.id, inventory)

  const rows = buildRows(merged, inventory)
  const currencyCp = definition.currencyCp
  const currency = currencyFromCp(currencyCp)
  const warnings = [
    ...definition.warnings,
    ...warningForClass(classDef.id, tier),
    ...strengthWarnings(inventory, options.abilities)
  ]

  return {
    tier,
    loadoutId: definition.id,
    version: definition.version,
    items: inventory,
    rows,
    currencyCp,
    currency,
    warnings,
    audit: auditRows(rows, currencyCp),
    recommended:
      isRecommendedClass(tier, classDef.id) ||
      isRecommendedBackground(tier, options.background)
  }
}

/**
 * Replaces a sheet's inventory and wallet with a tier. Used by tests and by
 * future re-apply flows; it keeps every other sheet field untouched and
 * recomputes AC through the same resolver path.
 */
export function applyStartingLoadout(
  sheet: CharacterSheet,
  options: ApplyStartingLoadoutOptions
): CharacterSheet {
  const classId = options.classId ?? sheet.classes[0]?.classId
  if (classId === undefined) {
    throw new Error('У листа нет класса: стартовый набор нельзя применить.')
  }

  const resolved = resolveStartingLoadout({
    classId,
    tier: options.tier,
    background: options.background ?? sheet.background,
    abilities: sheet.abilities
  })
  const next: CharacterSheet = {
    ...sheet,
    inventory: resolved.items,
    currency: resolved.currency,
    ac: 0
  }
  next.ac = computeArmorClass(next, next.inventory)
  return next
}

/** AC preview that is guaranteed to use the final inventory. */
export function armorClassForInventory(
  sheet: Omit<CharacterSheet, 'ac' | 'inventory'>,
  inventory: readonly Item[]
): number {
  const items = [...inventory]
  return computeArmorClass({ ...sheet, ac: 0, inventory: items }, items)
}

/** Guard used by content tests and the builder when a kit id is misspelled. */
export function loadoutItemIds(classId: string, tier: LoadoutTier): string[] {
  return resolveStartingLoadout({ classId, tier }).rows.map((row) => row.itemId)
}
