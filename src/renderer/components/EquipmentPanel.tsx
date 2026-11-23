import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import type { CharacterSheet as CharacterSheetData, Item } from '@shared/contracts'
import { computeArmorClass } from '@core/equipment'
import {
  equippedWeaponSlots,
  explicitWeaponHand,
  hasShieldWeaponConflict,
  isTwoHandedWeapon
} from '@core/inventory'
import { useI18n } from '../../i18n'
import type { TranslationParams } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'
import { useGame } from '../hooks/useGame'
import { useGameStore } from '../store/gameStore'
import { ItemIcon } from './ItemIcon'
import './EquipmentPanel.css'

export interface EquipmentPanelProps {
  /**
   * Provided by the host when the panel is opened as a modal or a separate
   * tab. The host owns the backdrop, focus trap and Escape handling.
   */
  onClose?: () => void
}

type ArmorKind = 'light' | 'medium' | 'heavy' | 'shield'
type Translate = (key: string, params?: TranslationParams) => string

function itemLabel(item: Item): string {
  return localizedName('item', item.id, item.name)
}

interface AcPart {
  label: string
  value: number
  modifier: boolean
}

interface AcBreakdown {
  total: number
  parts: AcPart[]
  armor: Item | null
  hasEquipment: boolean
  strengthWarning: string | null
}

interface SlotView {
  id: string
  title: string
  hint: string
  items: Item[]
}

interface Feedback {
  kind: 'success' | 'error'
  text: string
}

const ARMOR_KIND_KEYS: Record<ArmorKind, string> = {
  light: 'sheet.armorType.light',
  medium: 'sheet.armorType.medium',
  heavy: 'sheet.armorType.heavy',
  shield: 'sheet.armorType.shield'
}

const ITEM_TYPE_KEYS: Record<string, string> = {
  armor: 'sheet.itemType.armor',
  shield: 'sheet.armorType.shield',
  weapon: 'sheet.itemType.weapon',
  gear: 'sheet.itemType.gear',
  tool: 'sheet.itemType.tool',
  focus: 'sheet.itemType.focus'
}

const WEAPON_CATEGORY_KEYS: Record<string, string> = {
  'simple-melee': 'equipment.weaponCategory.simpleMelee',
  'martial-melee': 'equipment.weaponCategory.martialMelee',
  'simple-ranged': 'equipment.weaponCategory.simpleRanged',
  'martial-ranged': 'equipment.weaponCategory.martialRanged'
}

const DAMAGE_TYPE_KEYS: Record<string, string> = {
  acid: 'sheet.damage.acid',
  bludgeoning: 'sheet.damage.bludgeoning',
  cold: 'sheet.damage.cold',
  fire: 'sheet.damage.fire',
  force: 'sheet.damage.force',
  lightning: 'sheet.damage.lightning',
  necrotic: 'sheet.damage.necrotic',
  piercing: 'sheet.damage.piercing',
  poison: 'sheet.damage.poison',
  psychic: 'sheet.damage.psychic',
  radiant: 'sheet.damage.radiant',
  slashing: 'sheet.damage.slashing',
  thunder: 'sheet.damage.thunder'
}

const ABILITY_KEYS: Record<string, string> = {
  str: 'stats.str',
  dex: 'stats.dex',
  con: 'stats.con',
  int: 'stats.int',
  wis: 'stats.wis',
  cha: 'stats.cha'
}

/** Armor, shields and weapons are the only rows the engine equips. */
const EQUIPPABLE_TYPES = new Set(['armor', 'weapon', 'shield'])

function numberProperty(item: Item, key: string): number | null {
  const value = item.properties[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function stringProperty(item: Item, key: string): string | null {
  const value = item.properties[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function booleanProperty(item: Item, key: string): boolean {
  return item.properties[key] === true
}

function itemArmorKind(item: Item): ArmorKind | null {
  const raw = stringProperty(item, 'armorType')
  if (raw === 'light' || raw === 'medium' || raw === 'heavy' || raw === 'shield') {
    return raw
  }
  return item.type === 'shield' ? 'shield' : null
}

function isBodyArmor(item: Item): boolean {
  return item.type === 'armor' && itemArmorKind(item) !== 'shield'
}

function itemTypeLabel(item: Item, t: Translate): string {
  const kind = itemArmorKind(item)
  if (kind !== null) return t(ARMOR_KIND_KEYS[kind])
  const key = ITEM_TYPE_KEYS[item.type]
  return key === undefined ? t('equipment.unknownItem') : t(key)
}

/** Phase 5 contract: reference entries such as Mage Armor are not wearable. */
function isEquippable(item: Item): boolean {
  return item.properties.equippable !== false
}

function canToggle(item: Item): boolean {
  return EQUIPPABLE_TYPES.has(item.type) || item.properties.equippable === true
}

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

function damageTypeLabel(value: string, t: Translate): string {
  const key = DAMAGE_TYPE_KEYS[value.toLowerCase()]
  return key === undefined ? value : t(key)
}

function itemWeight(item: Item): number | null {
  const value = item.properties.weight
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value)
    if (Number.isFinite(parsed) && parsed >= 0) return parsed
  }
  return null
}

function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

/** Short combat/armor facts shown as badges on every item card. */
function itemFacts(item: Item, t: Translate): string[] {
  const facts: string[] = []
  const kind = itemArmorKind(item)

  if (kind === 'shield') {
    facts.push(t('sheet.itemShieldAc', { bonus: numberProperty(item, 'acBonus') ?? 2 }))
  } else if (kind !== null) {
    const baseAc = numberProperty(item, 'baseAc')
    if (baseAc !== null) facts.push(t('sheet.itemArmorAc', { ac: baseAc }))
    if (kind === 'medium') {
      facts.push(t('sheet.itemDexCap', { max: numberProperty(item, 'maxDex') ?? 2 }))
    }
  }

  const category = stringProperty(item, 'category')
  if (item.type === 'weapon' && category !== null) {
    const key = WEAPON_CATEGORY_KEYS[category]
    if (key !== undefined) facts.push(t(key))
  }

  const damage = stringProperty(item, 'damage')
  if (damage !== null) {
    const damageType = stringProperty(item, 'damageType')
    facts.push(
      damageType !== null
        ? t('equipment.damageWithType', {
            damage,
            type: damageTypeLabel(damageType, t)
          })
        : damage
    )
  }

  const attackAbility = stringProperty(item, 'attackAbility')
  if (attackAbility !== null && ABILITY_KEYS[attackAbility] !== undefined) {
    facts.push(t('equipment.attackWith', { ability: t(ABILITY_KEYS[attackAbility]) }))
  }

  const range = stringProperty(item, 'range')
  if (range !== null) facts.push(t('equipment.rangeWith', { range }))

  const strength =
    numberProperty(item, 'strengthRequirement') ?? numberProperty(item, 'strength')
  if (strength !== null) facts.push(t('sheet.itemStrength', { strength }))

  return facts
}

/** Named properties plus SRD free-form properties (versatile, loading, ...). */
function itemPropertyTags(item: Item, t: Translate): string[] {
  const tags: string[] = []

  if (booleanProperty(item, 'finesse')) tags.push(t('equipment.property.finesse'))
  if (booleanProperty(item, 'light')) tags.push(t('equipment.property.light'))
  if (booleanProperty(item, 'twoHanded')) tags.push(t('equipment.property.twoHanded'))
  if (booleanProperty(item, 'ranged')) tags.push(t('equipment.property.ranged'))
  if (booleanProperty(item, 'stealthDisadvantage')) {
    tags.push(t('sheet.itemStealthDisadvantage'))
  }

  const raw: unknown = item.properties.properties
  if (Array.isArray(raw)) {
    for (const entry of raw as unknown[]) {
      const text = typeof entry === 'string' ? entry.trim() : ''
      if (text.length > 0 && !tags.includes(text)) tags.push(text)
    }
  }

  return tags
}

function armorDexBonus(
  kind: Exclude<ArmorKind, 'shield'>,
  maxDex: number | null,
  dexModifier: number
): number {
  if (kind === 'heavy') return 0
  if (kind === 'medium') return Math.min(dexModifier, Math.min(maxDex ?? 2, 2))
  return maxDex === null ? dexModifier : Math.min(dexModifier, maxDex)
}

interface BodyArmorView {
  item: Item
  baseAc: number
  dexBonus: number
}

/** Mirrors the best-armor selection in `core/equipment.ts` for display only. */
function bestBodyArmor(equipped: readonly Item[], dexModifier: number): BodyArmorView | null {
  let best: BodyArmorView | null = null

  for (const item of equipped) {
    const kind = itemArmorKind(item)
    if (kind === null || kind === 'shield') continue

    const baseAc = numberProperty(item, 'baseAc')
    if (baseAc === null || baseAc <= 0) continue

    const maxDex = numberProperty(item, 'maxDex')
    const normalizedMaxDex = maxDex === null ? null : Math.max(0, Math.floor(maxDex))
    const candidate: BodyArmorView = {
      item,
      baseAc: Math.floor(baseAc),
      dexBonus: armorDexBonus(kind, normalizedMaxDex, dexModifier)
    }
    if (best === null || candidate.baseAc + candidate.dexBonus > best.baseAc + best.dexBonus) {
      best = candidate
    }
  }

  return best
}

function bestShield(equipped: readonly Item[]): { item: Item; bonus: number } | null {
  let best: { item: Item; bonus: number } | null = null

  for (const item of equipped) {
    if (itemArmorKind(item) !== 'shield') continue
    const bonus = Math.max(0, Math.floor(numberProperty(item, 'acBonus') ?? 2))
    if (best === null || bonus > best.bonus) {
      best = { item, bonus }
    }
  }

  return best
}

/**
 * Display-only AC recap. The total comes from the canonical
 * `computeArmorClass`; equipment contributes armor + DEX + shield, and any
 * remaining class feature bonus is folded into "Other (features)".
 */
function armorBreakdown(sheet: CharacterSheetData, t: Translate): AcBreakdown {
  const equipped = sheet.inventory.filter((item) => item.equipped)
  const dexModifier = abilityModifier(sheet.abilities.dex)
  const armor = bestBodyArmor(equipped, dexModifier)
  const shield = bestShield(equipped)
  const parts: AcPart[] = []

  if (armor !== null) {
    parts.push({ label: itemLabel(armor.item), value: armor.baseAc, modifier: false })
    if (armor.dexBonus !== 0) {
      parts.push({ label: t('stats.dex'), value: armor.dexBonus, modifier: true })
    }
  } else {
    parts.push({ label: t('sheet.acNoArmor'), value: 10, modifier: false })
    parts.push({ label: t('stats.dex'), value: dexModifier, modifier: true })
  }

  if (shield !== null) {
    parts.push({ label: itemLabel(shield.item), value: shield.bonus, modifier: true })
  }

  const total = computeArmorClass(sheet)
  const partsTotal = parts.reduce((sum, part) => sum + part.value, 0)
  if (partsTotal !== total) {
    parts.push({ label: t('equipment.otherTraits'), value: total - partsTotal, modifier: true })
  }

  const armorStrength =
    armor === null
      ? null
      : (numberProperty(armor.item, 'strengthRequirement') ??
        numberProperty(armor.item, 'strength'))
  const strengthWarning =
    armorStrength !== null && sheet.abilities.str < armorStrength
      ? t('sheet.acStrengthWarning', {
          str: sheet.abilities.str,
          required: armorStrength
        })
      : null

  return {
    total,
    parts,
    armor: armor?.item ?? null,
    hasEquipment: armor !== null || shield !== null,
    strengthWarning
  }
}

interface EquipmentItemCardProps {
  item: Item
  busy: boolean
  disabled: boolean
  onToggle: (item: Item) => void
}

function EquipmentItemCard({
  item,
  busy,
  disabled,
  onToggle
}: EquipmentItemCardProps): ReactElement {
  const { t } = useI18n()
  const description =
    item.description.length > 0
      ? localizedDescription('item', item.id, item.description)
      : ''
  const facts = itemFacts(item, t)
  const properties = itemPropertyTags(item, t)
  const weight = itemWeight(item)
  const toggleable = canToggle(item)
  const actionLabel = item.equipped ? t('equipment.unequip') : t('equipment.equip')

  return (
    <li className={`equipment-item${item.equipped ? ' equipment-item--equipped' : ''}`}>
      <div className="equipment-item__head">
        <div className="equipment-item__identity">
          <ItemIcon itemId={item.id} name={itemLabel(item)} size="sm" decorative showFallback={false} />
          <h4 className="equipment-item__name">{itemLabel(item)}</h4>
        </div>
        {item.equipped ? (
          <span className="badge badge--success">{t('sheet.equipped')}</span>
        ) : (
          <span className="badge">{t('sheet.inBag')}</span>
        )}
      </div>

      <div className="equipment-item__tags">
        <span className="badge badge--info">{itemTypeLabel(item, t)}</span>
        {facts.map((fact, index) => (
          <span className="badge" key={`${fact}-${index}`}>
            {fact}
          </span>
        ))}
        {item.quantity > 1 ? <span className="badge">×{item.quantity}</span> : null}
        {weight !== null ? (
          <span className="badge" title={t('equipment.weightTitle')}>
            {t('equipment.weightValue', { weight: formatWeight(weight) })}
          </span>
        ) : null}
      </div>

      {description.length > 0 ? (
        <p className="equipment-item__description">{description}</p>
      ) : null}

      {properties.length > 0 ? (
        <p className="equipment-item__properties">
          <span className="equipment-item__properties-label">
            {t('equipment.properties')}:
          </span>{' '}
          {properties.join(' · ')}
        </p>
      ) : null}

      {toggleable ? (
        <div className="equipment-item__actions">
          <button
            type="button"
            className={item.equipped ? 'btn btn--sm' : 'btn btn--sm btn--primary'}
            aria-label={t('equipment.toggleAria', { action: actionLabel, name: itemLabel(item) })}
            title={t('equipment.toggleTitle', { action: actionLabel, name: itemLabel(item) })}
            disabled={disabled}
            onClick={() => onToggle(item)}
          >
            {busy ? t('equipment.applying') : actionLabel}
          </button>
        </div>
      ) : (
        <p className="equipment-item__note">{t('equipment.notEquippable')}</p>
      )}
    </li>
  )
}

export default function EquipmentPanel({ onClose }: EquipmentPanelProps): ReactElement {
  const headingId = useId()
  const backpackId = useId()
  const { t } = useI18n()

  const { snapshot, loading, error, reload, dispatch } = useGame()
  const [busyItemId, setBusyItemId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  // Without a close callback the host already renders its own modal/tab
  // chrome (A3's shared sheet modal), so the panel stays content-only.
  const standalone = onClose !== undefined

  if (snapshot === null) {
    return (
      <section
        className={`equipment-panel${standalone ? ' equipment-panel--standalone' : ''}`}
        aria-labelledby={standalone ? headingId : undefined}
        aria-label={standalone ? undefined : t('equipment.title')}
      >
        {standalone ? (
          <header className="equipment-panel__header">
            <div className="equipment-panel__heading">
              <p className="panel__eyebrow">{t('equipment.eyebrow')}</p>
              <h2 className="equipment-panel__title" id={headingId}>
                {t('equipment.title')}
              </h2>
              <p className="equipment-panel__subtitle">{t('equipment.subtitle')}</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('equipment.close')}
              onClick={onClose}
            >
              ×
            </button>
          </header>
        ) : null}
        <div className="equipment-panel__body">
          <div className="empty-state">
            <strong>
              {loading ? t('app.loading') : t('equipment.stateUnavailable')}
            </strong>
            <p>{error ?? t('app.preparing')}</p>
            {!loading ? (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => {
                  void reload()
                }}
              >
                {t('action.retry')}
              </button>
            ) : null}
          </div>
        </div>
      </section>
    )
  }

  const sheet = snapshot.character
  const visibleItems = sheet.inventory.filter(isEquippable)
  const hiddenItemCount = sheet.inventory.length - visibleItems.length
  const equippedItems = visibleItems.filter((item) => item.equipped)

  const bodyArmor = equippedItems.filter(isBodyArmor)
  const shields = equippedItems.filter((item) => itemArmorKind(item) === 'shield')
  const weaponSlots = equippedWeaponSlots(sheet.inventory)
  const weapons = [...weaponSlots.main, ...weaponSlots.off]
  const mainHand = weaponSlots.main
  const offHand = weaponSlots.off
  const twoHandedEquipped = weapons.some(isTwoHandedWeapon)
  const conflictingExplicitHands =
    weapons.filter((item) => explicitWeaponHand(item) === 'main').length > 1 ||
    weapons.filter((item) => explicitWeaponHand(item) === 'off').length > 1

  // Old saves may predate the hand rules. Keep every item visible, but explain
  // why the loadout is illegal instead of silently hiding one weapon.
  const loadoutWarning =
    twoHandedEquipped && (weapons.length > 1 || shields.length > 0)
      ? t('equipment.warnTwoHanded')
      : hasShieldWeaponConflict(sheet.inventory)
        ? t('equipment.warnShieldConflict')
        : weapons.length > 2
          ? t('equipment.warnTooManyWeapons', { count: weapons.length })
          : conflictingExplicitHands
            ? t('equipment.warnDuplicateHands')
            : null

  const slotted = new Set<Item>([...bodyArmor, ...shields, ...weapons])
  const backpack = visibleItems.filter((item) => !slotted.has(item))

  const slots: SlotView[] = [
    {
      id: 'armor',
      title: t('equipment.armor'),
      hint:
        bodyArmor.length > 1
          ? t('equipment.hintArmorMultiple')
          : t('equipment.hintArmorSingle'),
      items: bodyArmor
    },
    {
      id: 'shield',
      title: t('sheet.armorType.shield'),
      hint:
        shields.length > 1
          ? t('equipment.hintShieldMultiple')
          : t('equipment.hintShieldSingle'),
      items: shields
    },
    {
      id: 'main-hand',
      title: t('equipment.mainHand'),
      hint: t('equipment.hintMainHand'),
      items: mainHand
    },
    {
      id: 'off-hand',
      title: t('equipment.offHand'),
      hint:
        offHand.length > 1
          ? t('equipment.hintOffHandMultiple')
          : t('equipment.hintOffHandSingle'),
      items: offHand
    }
  ]

  const breakdown = armorBreakdown(sheet, t)
  const totalQuantity = visibleItems.reduce((sum, item) => sum + item.quantity, 0)
  const weightedItems = visibleItems
    .map((item) => ({ weight: itemWeight(item), quantity: item.quantity }))
    .filter((entry): entry is { weight: number; quantity: number } => entry.weight !== null)
  const knownWeight = weightedItems.reduce(
    (sum, entry) => sum + entry.weight * entry.quantity,
    0
  )
  const weightComplete =
    visibleItems.length > 0 && weightedItems.length === visibleItems.length
  const busy = busyItemId !== null

  async function handleToggle(item: Item): Promise<void> {
    if (busyItemId !== null) return
    setBusyItemId(item.id)
    setFeedback(null)

    try {
      const next = await dispatch({
        type: 'inventory.toggle-equip',
        itemId: item.id
      })
      if (next === null) {
        setFeedback({
          kind: 'error',
          text: useGameStore.getState().error ?? t('equipment.toggleRejected')
        })
        return
      }
      setFeedback({
        kind: 'success',
        text: item.equipped
          ? t('equipment.unequipped', { name: itemLabel(item) })
          : t('equipment.equipped', { name: itemLabel(item) })
      })
    } catch (caught) {
      setFeedback({
        kind: 'error',
        text:
          caught instanceof Error && caught.message.trim().length > 0
            ? caught.message
            : t('equipment.toggleFailed')
      })
    } finally {
      setBusyItemId(null)
    }
  }

  return (
    <section
      className={`equipment-panel${standalone ? ' equipment-panel--standalone' : ''}`}
      aria-labelledby={standalone ? headingId : undefined}
      aria-label={standalone ? undefined : t('equipment.title')}
    >
      {standalone ? (
        <header className="equipment-panel__header">
          <div className="equipment-panel__heading">
            <p className="panel__eyebrow">{t('equipment.eyebrow')}</p>
            <h2 className="equipment-panel__title" id={headingId}>
              {t('equipment.title')}
            </h2>
            <p className="equipment-panel__subtitle">
              {sheet.name} ·{' '}
              {t('sheet.equippedCount', {
                equipped: equippedItems.length,
                total: visibleItems.length
              })}
            </p>
          </div>
          <div className="equipment-panel__header-side">
            <span className="equipment-panel__ac-chip" title={t('equipment.acChipTitle')}>
              {t('common.ac')} {breakdown.total}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('equipment.close')}
              title={t('equipment.close')}
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>
      ) : null}

      <div className="equipment-panel__body">
        <section className="equipment-ac" aria-label={t('equipment.acSectionLabel')}>
          <div className="equipment-ac__summary">
            <span className="equipment-ac__value">{breakdown.total}</span>
            <div className="equipment-ac__summary-text">
              <span className="equipment-ac__label">{t('common.acLong')}</span>
              <span className="equipment-ac__state">
                {breakdown.hasEquipment
                  ? t('sheet.acWithEquipment')
                  : t('sheet.acWithoutEquipment')}
              </span>
            </div>
          </div>

          <dl className="equipment-ac__breakdown">
            {breakdown.parts.map((part, index) => (
              <div className="equipment-ac__part" key={`${part.label}-${index}`}>
                <dt>{part.label}</dt>
                <dd>{part.modifier ? formatSigned(part.value) : part.value}</dd>
              </div>
            ))}
            <div className="equipment-ac__part equipment-ac__part--total">
              <dt>{t('sheet.acTotal')}</dt>
              <dd>{breakdown.total}</dd>
            </div>
          </dl>

          {breakdown.total !== sheet.ac ? (
            <p className="equipment-ac__note">
              {t('equipment.acSavedNote', { ac: sheet.ac })}
            </p>
          ) : null}
          {breakdown.strengthWarning !== null ? (
            <p className="equipment-ac__note equipment-ac__note--warning" role="note">
              {breakdown.strengthWarning}
            </p>
          ) : null}
        </section>

        <div className="equipment-summary" aria-label={t('equipment.summaryLabel')}>
          <span className="chip">
            {t('sheet.equippedCount', {
              equipped: equippedItems.length,
              total: visibleItems.length
            })}
          </span>
          {totalQuantity !== visibleItems.length ? (
            <span className="chip">
              {t('equipment.totalUnits', { count: totalQuantity })}
            </span>
          ) : null}
          {weightedItems.length > 0 ? (
            <span
              className="chip"
              title={
                weightComplete
                  ? t('equipment.weightTotalTitle')
                  : t('equipment.weightPartialTitle')
              }
            >
              {weightComplete ? '' : '≈'}
              {t('equipment.weightValue', { weight: formatWeight(knownWeight) })}
            </span>
          ) : null}
        </div>

        {loadoutWarning !== null ? (
          <p
            className="equipment-panel__hint equipment-ac__note--warning"
            role="note"
          >
            {loadoutWarning}
          </p>
        ) : null}

        <div className="equipment-slots">
          {slots.map((slot) => {
            const slotHeadingId = `${headingId}-${slot.id}`
            return (
              <section
                className="equipment-slot"
                key={slot.id}
                aria-labelledby={slotHeadingId}
              >
                <div className="equipment-slot__head">
                  <h3 className="equipment-slot__title" id={slotHeadingId}>
                    {slot.title}
                  </h3>
                  <span
                    className={
                      slot.items.length > 0 ? 'badge badge--success' : 'badge'
                    }
                  >
                    {slot.items.length > 0
                      ? t('equipment.slotOccupied')
                      : t('equipment.slotFree')}
                  </span>
                </div>
                <p className="equipment-slot__hint">{slot.hint}</p>
                {slot.items.length > 0 ? (
                  <ul className="equipment-item-list">
                    {slot.items.map((item) => (
                      <EquipmentItemCard
                        key={item.id}
                        item={item}
                        busy={busyItemId === item.id}
                        disabled={busy}
                        onToggle={(target) => {
                          void handleToggle(target)
                        }}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="equipment-slot__empty">{t('equipment.empty')}</p>
                )}
              </section>
            )
          })}
        </div>

        <section className="equipment-backpack" aria-labelledby={backpackId}>
          <div className="equipment-backpack__head">
            <div className="equipment-backpack__heading">
              <h3 className="equipment-backpack__title" id={backpackId}>
                {t('equipment.backpack')}
              </h3>
              <p className="equipment-backpack__hint">{t('equipment.backpackHint')}</p>
            </div>
            <span className="badge">{backpack.length}</span>
          </div>

          {backpack.length > 0 ? (
            <ul className="equipment-backpack__grid">
              {backpack.map((item) => (
                <EquipmentItemCard
                  key={item.id}
                  item={item}
                  busy={busyItemId === item.id}
                  disabled={busy}
                  onToggle={(target) => {
                    void handleToggle(target)
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="equipment-backpack__empty">
              {visibleItems.length === 0
                ? t('equipment.noMatchingItems')
                : t('equipment.backpackEmpty')}
            </p>
          )}

          {hiddenItemCount > 0 ? (
            <p className="equipment-panel__hint">
              {t('equipment.hiddenItems', { count: hiddenItemCount })}
            </p>
          ) : null}
        </section>

        {feedback !== null ? (
          <p
            className={`equipment-panel__feedback equipment-panel__feedback--${feedback.kind}`}
            role={feedback.kind === 'error' ? 'alert' : 'status'}
          >
            {feedback.kind === 'success' ? `${t('common.success')}: ` : `${t('common.error')}: `}
            {feedback.text}
          </p>
        ) : null}

        {error !== null && feedback === null ? (
          <p className="equipment-panel__feedback equipment-panel__feedback--error" role="alert">
            {t('errors.host', { message: error })}
          </p>
        ) : null}
      </div>
    </section>
  )
}
