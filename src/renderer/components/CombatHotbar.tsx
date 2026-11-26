import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type {
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement
} from 'react'
import type {
  CharacterSheet as CharacterSheetData,
  Combatant,
  CombatState,
  GameSnapshot,
  Item,
  Spell
} from '@shared/contracts'

import { useI18n } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'
import {
  localizeCastingTime,
  localizeComponents,
  localizeDuration,
  localizeRange,
  localizeSpellSchool
} from '../../i18n/spellMetaRu'
import { useGame } from '../hooks/useGame'
import { useGameStore } from '../store/gameStore'
import { filterCombatSpells } from './combatSpellFilter'
import { ItemIcon } from './ItemIcon'
import { Portrait } from './Portrait'
import {
  conditionDescription,
  conditionLabel,
  hpMeterFillClass,
  hpPercent,
  spellLabel
} from './combatWindowModel'
import {
  availableCombatSpells,
  briefSpellDescription,
  defaultSpellSelection,
  heroStorageId,
  isSpellSelected,
  mergeSpellOrder,
  moveSpellInOrder,
  orderCombatSpellEntries,
  placeHoverCard,
  readSpellLock,
  readSpellOrder,
  writeSpellLock,
  writeSpellOrder
} from './combatSpellBarModel'
import type {
  CombatSpellEntry,
  HoverCardPlacement,
  RectLike,
  SpellDropPosition,
  StorageLike
} from './combatSpellBarModel'
import {
  groupSpellsByLevel,
  HOTBAR_TABS,
  hotbarConditions,
  hotbarEconomy,
  hotbarItems,
  hotbarResources,
  hotbarWeaponSlots,
  SPELL_CIRCLE_ROMAN,
  spellSlotCounters
} from './combatHotbarModel'
import type { HotbarTab } from './combatHotbarModel'
import { getSpellIcon } from './spellIcons'
import {
  describeEffect,
  levelLabel,
  sortSpells,
  spellName
} from './spellRules'
import {
  spellAreaShapeKey
} from './spellArea'
import type { SpellArea } from './spellArea'
import './CombatHotbar.css'

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect

export interface CombatHotbarProps {
  combat: CombatState
  active: Combatant
  tab: HotbarTab
  onTabChange: (tab: HotbarTab) => void
  hasMap?: boolean
  busy?: boolean
  canAttack: boolean
  attackReason: string
  onAttack: () => void
  onAreaChange?: (area: SpellArea | null) => void
  /** Host snapshot override; the component falls back to `useGame()`. */
  snapshotProp?: GameSnapshot | null
  /** Restores a spell selection (deep link / tests). */
  initialSelectedSpellId?: string
}

interface ActionTileProps {
  id: string
  name: string
  bang: string
  reason: string | null
  badge?: string
  item?: Item
  onClick?: () => void
}

function ActionTile({
  id,
  name,
  bang,
  reason,
  badge,
  item,
  onClick
}: ActionTileProps): ReactElement {
  const disabled = reason !== null
  const label = disabled ? `${name} — ${reason}` : name

  return (
    <li className={`cw-hotbar__tile${disabled ? ' is-disabled' : ''}`}>
      <button
        type="button"
        className="cw-hotbar__tile-btn"
        data-tile-id={id}
        data-disabled={disabled ? 'true' : 'false'}
        aria-disabled={disabled || undefined}
        aria-label={label}
        title={label}
        onClick={disabled ? undefined : onClick}
      >
        <span className="cw-hotbar__tile-icon">
          {item !== undefined ? (
            <ItemIcon itemId={item.id} name={item.name} size="md" decorative />
          ) : (
            <span className="cw-hotbar__glyph" aria-hidden="true">
              {bang}
            </span>
          )}
        </span>
        {badge !== undefined ? (
          <span className="cw-hotbar__badge">{badge}</span>
        ) : null}
        {disabled ? (
          <span className="cw-hotbar__tile-lock" aria-hidden="true">
            !
          </span>
        ) : null}
        <span className="cw-hotbar__tile-name">{name}</span>
      </button>
    </li>
  )
}

function SpellIconView({
  spell,
  size
}: {
  spell: Spell
  size: 'grid' | 'card'
}): ReactElement {
  const icon = getSpellIcon(spell.id)
  return (
    <span className={`cw-hotbar__icon cw-hotbar__icon--${size}`} aria-hidden="true">
      {icon !== null ? (
        <img src={icon.src} alt="" loading="lazy" draggable={false} />
      ) : (
        <span className="cw-hotbar__rune">✦</span>
      )}
    </span>
  )
}

function LockIcon({ locked }: { locked: boolean }): ReactElement {
  return (
    <svg
      className="cw-hotbar__lock-icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="5" y="10" width="14" height="10" rx="2" />
      {locked ? (
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      ) : (
        <path d="M8 10V7a4 4 0 0 1 7.6-1.7" />
      )}
    </svg>
  )
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

const ACTION_BADGE_KEYS: Record<string, string> = {
  action: 'combat.hotbar.actionBadge.action',
  bonus: 'combat.hotbar.actionBadge.bonus',
  reaction: 'combat.hotbar.actionBadge.reaction',
  free: 'combat.hotbar.actionBadge.free',
  passive: 'combat.hotbar.actionBadge.passive'
}

function localStore(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function findSheet(
  snapshot: GameSnapshot | null,
  sheetId: string
): CharacterSheetData | null {
  if (snapshot === null) return null
  if (snapshot.character.id === sheetId) return snapshot.character
  return (
    snapshot.companions.find((companion) => companion.sheet.id === sheetId)?.sheet ?? null
  )
}

interface Preferences {
  heroId: string
  order: string[]
  locked: boolean
}

function loadPreferences(heroId: string): Preferences {
  const storage = localStore()
  return {
    heroId,
    order: readSpellOrder(storage, heroId),
    locked: readSpellLock(storage, heroId)
  }
}

function spellDescription(spell: Spell): string {
  return localizedDescription('spell', spell.id, spell.description)
}

function itemName(item: Item): string {
  return localizedName('item', item.id, item.name)
}

function featureName(feature: CharacterSheetData['features'][number]): string {
  return localizedName('feature', feature.id, feature.name)
}

function errorMessage(value: unknown, fallback: string): string {
  if (value instanceof Error && value.message.trim().length > 0) return value.message
  if (typeof value === 'string' && value.trim().length > 0) return value
  return fallback
}

/**
 * Bottom combat hotbar in the style of a party-based RPG: hero vitals, weapon
 * hands, category tabs with actions/spells/items, spell circles, action economy
 * and the reorder lock. It reuses the existing spell rules and combat intents;
 * actions the engine cannot resolve stay visible but disabled with a reason.
 */
export default function CombatHotbar({
  combat,
  active,
  tab,
  onTabChange,
  hasMap = false,
  busy = false,
  canAttack,
  attackReason,
  onAttack,
  onAreaChange,
  snapshotProp,
  initialSelectedSpellId
}: CombatHotbarProps): ReactElement {
  const { t } = useI18n()
  const game = useGame()
  const snapshot = snapshotProp === undefined ? game.snapshot : snapshotProp
  const loading = snapshotProp === undefined ? game.loading : false
  const error = snapshotProp === undefined ? game.error : null
  const castSpell = game.castSpell
  const tabsId = useId()
  const tooltipId = useId()
  const targetSelectId = useId()
  const slotSelectId = useId()

  const cardRef = useRef<HTMLDivElement | null>(null)

  const actor =
    combat.combatants.find((candidate) => candidate.id === active.id) ?? active
  const activeTurn =
    combat.combatants.find((combatant) => combatant.isActive) ?? active
  const sheet =
    findSheet(snapshot, actor.characterId ?? actor.id) ??
    (actor.kind === 'player' ? (snapshot?.character ?? null) : null)
  const spells = sheet?.spells ?? []
  const heroId = heroStorageId(actor)

  const [preferences, setPreferences] = useState<Preferences>(() =>
    loadPreferences(heroId)
  )
  const [selectedId, setSelectedId] = useState(initialSelectedSpellId ?? '')
  const [targetId, setTargetId] = useState('')
  const [slotLevel, setSlotLevel] = useState<number | undefined>(undefined)
  const [isCasting, setIsCasting] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [hoverAnchor, setHoverAnchor] = useState<RectLike | null>(null)
  const [placement, setPlacement] = useState<HoverCardPlacement | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{
    id: string
    position: SpellDropPosition
  } | null>(null)

  useEffect(() => {
    if (preferences.heroId === heroId) return
    setPreferences(loadPreferences(heroId))
  }, [heroId, preferences.heroId])

  useEffect(() => {
    if (tab === 'class') return
    setSelectedId('')
    setFeedback(null)
    setDragId(null)
    setDropTarget(null)
  }, [tab])

  const allIds = useMemo(
    () => sortSpells(filterCombatSpells(spells)).map((spell) => spell.id),
    [spells]
  )
  const baseOrder = preferences.heroId === heroId ? preferences.order : []
  const locked = preferences.heroId === heroId ? preferences.locked : false
  const effectiveOrder = mergeSpellOrder(baseOrder, allIds)

  const entries = useMemo(
    () =>
      availableCombatSpells({
        snapshot,
        combat,
        loading,
        sheet,
        actor,
        active: activeTurn,
        spells,
        t
      }),
    [snapshot, combat, loading, sheet, actor, activeTurn, spells, t]
  )
  const orderedEntries = useMemo(
    () => orderCombatSpellEntries(entries, effectiveOrder),
    [entries, effectiveOrder]
  )
  const selectedEntry =
    tab === 'class'
      ? (orderedEntries.find((entry) => entry.spell.id === selectedId) ?? null)
      : null
  const hoverEntry =
    tab === 'class'
      ? (orderedEntries.find((entry) => entry.spell.id === hoverId) ?? null)
      : null
  const selectedTarget =
    selectedEntry === null
      ? null
      : (selectedEntry.targetCandidates.find((candidate) => candidate.id === targetId) ??
        selectedEntry.targetCandidates[0] ??
        null)
  const selectedSlot =
    selectedEntry === null
      ? undefined
      : (selectedEntry.slots.find((slot) => slot.level === slotLevel)?.level ??
        selectedEntry.slotLevel)
  const selectedArea = selectedEntry?.area ?? null
  const enemyCount = combat.combatants.filter(
    (combatant) => combatant.kind === 'enemy' && combatant.hp.current > 0
  ).length

  const weaponSlots = hotbarWeaponSlots(sheet)
  const slotCounters = spellSlotCounters(sheet)
  const economy = hotbarEconomy(actor)
  const conditions = hotbarConditions(actor)
  const items = hotbarItems(sheet)
  const resources = hotbarResources(sheet)
  const spellGroups = groupSpellsByLevel(orderedEntries)
  const classFeatures =
    sheet?.features.filter((feature) => feature.action !== 'passive') ?? []
  const passiveFeatures =
    sheet?.features.filter((feature) => feature.action === 'passive') ?? []
  const concentrationId = actor.concentrationSpellId?.trim() ?? ''
  const concentrationSpell =
    concentrationId.length === 0
      ? undefined
      : spells.find((spell) => spell.id === concentrationId)

  const commonActions: ReadonlyArray<{ id: string; nameKey: string; glyph: string }> = [
    { id: 'dash', nameKey: 'combat.hotbar.actions.dash', glyph: '»' },
    { id: 'dodge', nameKey: 'combat.hotbar.actions.dodge', glyph: '◈' },
    { id: 'help', nameKey: 'combat.hotbar.actions.help', glyph: '?' },
    { id: 'hide', nameKey: 'combat.hotbar.actions.hide', glyph: '◐' },
    { id: 'disengage', nameKey: 'combat.hotbar.actions.disengage', glyph: '↩' }
  ]

  const tabCounts: Record<HotbarTab, number> = {
    general: commonActions.length + 1,
    class: classFeatures.length + orderedEntries.length,
    items: items.length,
    passives: passiveFeatures.length,
    special: resources.length + (concentrationId.length > 0 ? 1 : 0)
  }

  useEffect(() => {
    onAreaChange?.(selectedArea)
  }, [onAreaChange, selectedArea])

  useEffect(() => {
    return () => {
      onAreaChange?.(null)
    }
  }, [onAreaChange])

  useIsomorphicLayoutEffect(() => {
    if (hoverId === null || hoverAnchor === null) {
      setPlacement(null)
      return
    }
    const card = cardRef.current
    if (card === null) return
    const rect = card.getBoundingClientRect()
    setPlacement(
      placeHoverCard(
        hoverAnchor,
        { width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight }
      )
    )
  }, [hoverId, hoverAnchor])

  useEffect(() => {
    if (hoverId === null || hoverAnchor === null) return
    const update = (): void => {
      const card = cardRef.current
      if (card === null) return
      const rect = card.getBoundingClientRect()
      setPlacement(
        placeHoverCard(
          hoverAnchor,
          { width: rect.width, height: rect.height },
          { width: window.innerWidth, height: window.innerHeight }
        )
      )
    }
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [hoverId, hoverAnchor])

  function showCard(entry: CombatSpellEntry, element: HTMLElement): void {
    const rect = element.getBoundingClientRect()
    setHoverId(entry.spell.id)
    setHoverAnchor({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height
    })
  }

  function hideCard(): void {
    setHoverId(null)
    setHoverAnchor(null)
    setPlacement(null)
  }

  function selectSpell(entry: CombatSpellEntry): void {
    const selection = defaultSpellSelection(entry)
    setSelectedId(selection.spellId)
    setTargetId(selection.targetId)
    setSlotLevel(selection.slotLevel)
    setFeedback(null)
  }

  function commitOrder(next: string[]): void {
    setPreferences({ heroId, order: next, locked })
    writeSpellOrder(localStore(), heroId, next)
  }

  function toggleLock(): void {
    const next = !locked
    setPreferences({ heroId, order: effectiveOrder, locked: next })
    writeSpellLock(localStore(), heroId, next)
  }

  function handleDragStart(
    event: ReactDragEvent<HTMLButtonElement>,
    entry: CombatSpellEntry
  ): void {
    if (locked || busy) {
      event.preventDefault()
      return
    }
    setDragId(entry.spell.id)
    setDropTarget(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', entry.spell.id)
  }

  function handleDragOver(
    event: ReactDragEvent<HTMLButtonElement>,
    entry: CombatSpellEntry
  ): void {
    if (locked || busy || dragId === null || dragId === entry.spell.id) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    setDropTarget({
      id: entry.spell.id,
      position: event.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
    })
  }

  function handleDrop(
    event: ReactDragEvent<HTMLButtonElement>,
    entry: CombatSpellEntry
  ): void {
    event.preventDefault()
    if (dragId === null || locked || busy) return
    const position = dropTarget?.id === entry.spell.id ? dropTarget.position : 'before'
    commitOrder(moveSpellInOrder(effectiveOrder, dragId, entry.spell.id, position))
    setDragId(null)
    setDropTarget(null)
  }

  function handleDragEnd(): void {
    setDragId(null)
    setDropTarget(null)
  }

  async function handleCast(): Promise<void> {
    if (
      selectedEntry === null ||
      busy ||
      isCasting ||
      selectedEntry.blockReason !== null
    ) {
      return
    }

    const spell = selectedEntry.spell
    const slot = spell.level === 0 ? undefined : selectedSlot
    if (spell.level > 0 && slot === undefined) return

    const targetIds =
      selectedEntry.targetMode === 'none'
        ? []
        : selectedTarget !== null
          ? [selectedTarget.id]
          : []
    if (selectedEntry.targetMode !== 'none' && targetIds.length === 0) return

    setIsCasting(true)
    setFeedback(null)
    try {
      const succeeded = await castSpell(actor.id, spell.id, targetIds, slot)
      if (succeeded) {
        setFeedback({
          kind: 'success',
          text: t('spells.castSuccess', { name: spellName(spell) })
        })
      } else {
        const latestError = useGameStore.getState().error
        setFeedback({
          kind: 'error',
          text: latestError ?? t('spells.castRejected')
        })
      }
    } catch (caught) {
      setFeedback({
        kind: 'error',
        text: errorMessage(caught, t('spells.castFailed'))
      })
    } finally {
      setIsCasting(false)
    }
  }

  function areaBadgeLabel(area: SpellArea): string {
    return t('combat.spellArea.badge', {
      shape: t(spellAreaShapeKey(area.shape)),
      size: area.sizeFeet
    })
  }

  function targetLabel(entry: CombatSpellEntry): string {
    if (entry.targetMode === 'ally') return t('spells.targetHeal')
    if (entry.targetMode === 'enemy') return t('spells.targetEnemy')
    return t('spells.target')
  }

  const selectedReason =
    selectedEntry === null
      ? null
      : isCasting
        ? t('spells.castingInProgress')
        : busy
          ? t('combat.spellBar.busy')
          : selectedEntry.blockReason ??
            t('spells.ready', { name: spellName(selectedEntry.spell) })

  function handleHotbarKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Escape' || selectedEntry === null) return
    event.preventDefault()
    event.stopPropagation()
    setSelectedId('')
    setFeedback(null)
  }

  const hp = actor.hp
  const percent = hpPercent(hp)

  const generalTiles = (
    <ul className="cw-hotbar__tiles" aria-label={t('combat.hotbar.tabs.general')}>
      <li className="cw-hotbar__tile">
        <button
          type="button"
          className={`cw-hotbar__tile-btn cw-hotbar__tile-btn--attack${
            canAttack && !busy ? '' : ' is-disabled'
          }`}
          data-tile-id="attack"
          data-disabled={canAttack && !busy ? 'false' : 'true'}
          aria-disabled={canAttack && !busy ? undefined : true}
          aria-label={
            canAttack && !busy ? t('combat.attack') : attackReason
          }
          title={canAttack && !busy ? t('combat.attack') : attackReason}
          onClick={canAttack && !busy ? onAttack : undefined}
        >
          <span className="cw-hotbar__tile-icon">
            {weaponSlots.main !== null ? (
              <ItemIcon
                itemId={weaponSlots.main.id}
                name={weaponSlots.main.name}
                size="md"
                decorative
              />
            ) : (
              <span className="cw-hotbar__glyph" aria-hidden="true">
                ⚔
              </span>
            )}
          </span>
          <span className="cw-hotbar__badge">
            {t('combat.hotbar.actionBadge.action')}
          </span>
          <span className="cw-hotbar__tile-name">{t('combat.attack')}</span>
        </button>
      </li>
      {commonActions.map((action) => (
        <ActionTile
          key={action.id}
          id={action.id}
          name={t(action.nameKey)}
          bang={action.glyph}
          reason={t('combat.hotbar.notAutomated')}
        />
      ))}
    </ul>
  )

  const classTiles = (
    <div className="cw-hotbar__groups">
      {classFeatures.length > 0 ? (
        <section className="cw-hotbar__tier" aria-label={t('combat.hotbar.features')}>
          <span className="cw-hotbar__tier-label">{t('combat.hotbar.features')}</span>
          <ul className="cw-hotbar__tiles">
            {classFeatures.map((feature) => {
              const resource =
                feature.resourceId === undefined
                  ? undefined
                  : sheet?.resources[feature.resourceId]
              const badge =
                resource === undefined
                  ? t(
                      ACTION_BADGE_KEYS[feature.action] ??
                        'combat.hotbar.actionBadge.passive'
                    )
                  : `${Math.max(0, resource.max - resource.used)}/${resource.max}`
              return (
                <ActionTile
                  key={feature.id}
                  id={`feature-${feature.id}`}
                  name={featureName(feature)}
                  bang="✦"
                  reason={t('combat.hotbar.featureNotAutomated')}
                  badge={badge}
                />
              )
            })}
          </ul>
        </section>
      ) : null}

      {spellGroups.map((group) => (
        <section
          key={group.level}
          className="cw-hotbar__tier"
          aria-label={
            group.level === 0
              ? t('spells.cantrip')
              : t('combat.hotbar.circle', {
                  circle: SPELL_CIRCLE_ROMAN[group.level] ?? group.level
                })
          }
        >
          <span className="cw-hotbar__tier-label">
            {group.level === 0
              ? '0'
              : (SPELL_CIRCLE_ROMAN[group.level] ?? group.level)}
          </span>
          <ul className="cw-hotbar__tiles">
            {group.entries.map((entry) => {
              const spell = entry.spell
              const selected = isSpellSelected(entry, selectedId)
              const isDropTarget = dropTarget?.id === spell.id
              const dropPosition = isDropTarget ? dropTarget?.position : undefined
              const classes = [
                'cw-hotbar__tile',
                selected ? 'is-selected' : '',
                dragId === spell.id ? 'is-dragging' : '',
                dropPosition === undefined ? '' : `is-drop-${dropPosition}`
              ]
                .filter(Boolean)
                .join(' ')

              return (
                <li key={spell.id} className={classes}>
                  <button
                    type="button"
                    className="cw-hotbar__tile-btn"
                    data-spell-id={spell.id}
                    aria-pressed={selected}
                    aria-describedby={hoverId === spell.id ? tooltipId : undefined}
                    aria-label={t('combat.spellBar.iconTitle', {
                      name: spellName(spell),
                      level: levelLabel(spell.level, t)
                    })}
                    title={t('combat.spellBar.iconTitle', {
                      name: spellName(spell),
                      level: levelLabel(spell.level, t)
                    })}
                    draggable={!locked && !busy}
                    onClick={() => selectSpell(entry)}
                    onMouseEnter={(event) => showCard(entry, event.currentTarget)}
                    onMouseLeave={hideCard}
                    onFocus={(event) => showCard(entry, event.currentTarget)}
                    onBlur={hideCard}
                    onDragStart={(event) => handleDragStart(event, entry)}
                    onDragOver={(event) => handleDragOver(event, entry)}
                    onDrop={(event) => handleDrop(event, entry)}
                    onDragEnd={handleDragEnd}
                  >
                    <SpellIconView spell={spell} size="grid" />
                    <span className="cw-hotbar__badge">
                      {spell.level === 0 ? '0' : spell.level}
                    </span>
                    {isDropTarget ? (
                      <span className="cw-hotbar__drop-marker" aria-hidden="true" />
                    ) : null}
                    <span className="cw-hotbar__tile-name">{spellName(spell)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {classFeatures.length === 0 && spellGroups.length === 0 ? (
        <p className="cw-hotbar__empty-note">{t('combat.hotbar.noSpellsNow')}</p>
      ) : null}
    </div>
  )

  const itemTiles = (
    <ul className="cw-hotbar__tiles" aria-label={t('combat.hotbar.tabs.items')}>
      {items.map((item) => (
        <ActionTile
          key={item.id}
          id={`item-${item.id}`}
          name={itemName(item)}
          bang="◆"
          reason={t('combat.hotbar.itemNotAutomated')}
          item={item}
          badge={item.quantity > 1 ? `×${item.quantity}` : undefined}
        />
      ))}
    </ul>
  )

  const passiveTiles = (
    <ul className="cw-hotbar__tiles" aria-label={t('combat.hotbar.tabs.passives')}>
      {passiveFeatures.map((feature) => (
        <ActionTile
          key={feature.id}
          id={`passive-${feature.id}`}
          name={featureName(feature)}
          bang="◇"
          reason={t('combat.hotbar.passiveOnly')}
          badge={t('combat.hotbar.actionBadge.passive')}
        />
      ))}
    </ul>
  )

  const specialTiles = (
    <ul className="cw-hotbar__tiles" aria-label={t('combat.hotbar.tabs.special')}>
      {concentrationId.length > 0 ? (
        <ActionTile
          id="concentration"
          name={
            concentrationSpell === undefined
              ? titleCaseId(concentrationId)
              : spellName(concentrationSpell)
          }
          bang="✦"
          reason={t('combat.hotbar.concentrationActive')}
          badge={t('combat.hotbar.concentrationBadge')}
        />
      ) : null}
      {resources.map((resource) => (
        <ActionTile
          key={resource.id}
          id={`resource-${resource.id}`}
          name={titleCaseId(resource.id)}
          bang="◆"
          reason={t('combat.hotbar.resourceNotAutomated')}
          badge={`${resource.remaining}/${resource.max}`}
        />
      ))}
    </ul>
  )

  const tabPanel =
    tab === 'general' ? (
      generalTiles
    ) : tab === 'class' ? (
      classTiles
    ) : tab === 'items' ? (
      items.length > 0 ? (
        itemTiles
      ) : (
        <p className="cw-hotbar__empty-note">{t('combat.hotbar.emptyItems')}</p>
      )
    ) : tab === 'passives' ? (
      passiveFeatures.length > 0 ? (
        passiveTiles
      ) : (
        <p className="cw-hotbar__empty-note">{t('combat.hotbar.emptyPassives')}</p>
      )
    ) : resources.length > 0 || concentrationId.length > 0 ? (
      specialTiles
    ) : (
      <p className="cw-hotbar__empty-note">{t('combat.hotbar.emptySpecial')}</p>
    )

  return (
    <section
      className="cw-hotbar"
      aria-label={t('combat.hotbar.title')}
      data-hotbar="true"
      data-tab={tab}
      onKeyDown={handleHotbarKeyDown}
    >
      <div className="cw-hotbar__hero">
        <span className="cw-hotbar__portrait">
          <Portrait
            characterId={actor.characterId ?? actor.id}
            name={actor.name}
            size="md"
            decorative
          />
        </span>
        <div className="cw-hotbar__hero-body">
          <div className="cw-hotbar__hero-head">
            <strong>{actor.name}</strong>
            <span className="cw-hotbar__hp-text">
              {t('combat.hotbar.hp', { current: hp.current, max: hp.max })}
              {hp.temp > 0 ? (
                <span className="cw-hotbar__temp"> +{hp.temp}</span>
              ) : null}
            </span>
          </div>
          <div
            className="meter meter--sm cw-hotbar__meter"
            role="progressbar"
            aria-label={t('combat.hpAria', { name: actor.name })}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, hp.max)}
            aria-valuenow={hp.current}
          >
            <span className={hpMeterFillClass(percent)} style={{ width: `${percent}%` }} />
          </div>
          <ul className="cw-hotbar__conditions" aria-label={t('combat.conditions')}>
            {conditions.length === 0 ? (
              <li className="cw-hotbar__condition cw-hotbar__condition--none">
                {t('combat.conditionsNone')}
              </li>
            ) : (
              conditions.map((condition) => {
                const sourceName =
                  condition.sourceSpellId === undefined
                    ? undefined
                    : spellLabel(condition.sourceSpellId)
                return (
                  <li
                    key={condition.id}
                    className="cw-hotbar__condition"
                    data-condition={condition.id}
                    title={conditionDescription(
                      condition.id,
                      condition.rounds,
                      sourceName,
                      t
                    )}
                  >
                    <span className="cw-hotbar__condition-dot" aria-hidden="true" />
                    <span>{conditionLabel(condition.id)}</span>
                    {condition.count > 1 ? (
                      <span className="cw-hotbar__condition-stack">
                        ×{condition.count}
                      </span>
                    ) : null}
                    {condition.rounds !== undefined ? (
                      <span className="cw-hotbar__condition-timer">
                        {t('combat.conditionTimer', { count: condition.rounds })}
                      </span>
                    ) : null}
                  </li>
                )
              })
            )}
          </ul>
        </div>
      </div>

      <div className="cw-hotbar__weapons" aria-label={t('combat.hotbar.weapons')}>
        <div className="cw-hotbar__weapon-row">
          <div
            className="cw-hotbar__weapon"
            data-weapon-id={weaponSlots.main?.id ?? 'empty'}
          >
            <span className="cw-hotbar__weapon-label">{t('combat.hotbar.mainHand')}</span>
            {weaponSlots.main !== null ? (
              <ItemIcon
                itemId={weaponSlots.main.id}
                name={weaponSlots.main.name}
                size="md"
                decorative
              />
            ) : (
              <span className="cw-hotbar__empty-hand" aria-hidden="true">
                —
              </span>
            )}
            <span className="cw-hotbar__weapon-name">
              {weaponSlots.main !== null
                ? itemName(weaponSlots.main)
                : t('combat.hotbar.emptyHand')}
            </span>
            {weaponSlots.twoHanded ? (
              <span className="cw-hotbar__badge">
                {t('combat.hotbar.twoHandedBadge')}
              </span>
            ) : null}
          </div>
          <div
            className="cw-hotbar__weapon"
            data-weapon-id={weaponSlots.off?.id ?? 'empty'}
          >
            <span className="cw-hotbar__weapon-label">{t('combat.hotbar.offHand')}</span>
            {weaponSlots.off !== null ? (
              <ItemIcon
                itemId={weaponSlots.off.id}
                name={weaponSlots.off.name}
                size="md"
                decorative
              />
            ) : (
              <span className="cw-hotbar__empty-hand" aria-hidden="true">
                —
              </span>
            )}
            <span className="cw-hotbar__weapon-name">
              {weaponSlots.off !== null
                ? itemName(weaponSlots.off)
                : t('combat.hotbar.emptyHand')}
            </span>
          </div>
        </div>
        {weaponSlots.conflict ? (
          <p className="cw-hotbar__weapon-warning" role="note">
            {t('combat.hotbar.weaponConflict')}
          </p>
        ) : null}
        <button
          type="button"
          className="btn btn--primary cw-hotbar__quick-attack"
          disabled={!canAttack || busy}
          title={canAttack && !busy ? t('combat.attack') : attackReason}
          onClick={onAttack}
        >
          <span aria-hidden="true">⚔</span> {t('combat.attack')}
        </button>
      </div>

      <div className="cw-hotbar__center">
        <div className="cw-hotbar__tabs" role="tablist" aria-label={t('combat.hotbar.tabsLabel')}>
          {HOTBAR_TABS.map((tabId) => {
            const selected = tab === tabId
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                id={`${tabsId}-${tabId}`}
                className={`cw-hotbar__tab${selected ? ' is-active' : ''}`}
                aria-selected={selected}
                aria-controls={`${tabsId}-panel`}
                data-tab={tabId}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange(tabId)}
              >
                {t(`combat.hotbar.tabs.${tabId}`)}
                <span className="cw-hotbar__tab-count">{tabCounts[tabId]}</span>
              </button>
            )
          })}
        </div>
        <div
          className="cw-hotbar__panel"
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
        >
          {tabPanel}
        </div>
      </div>

      <div className="cw-hotbar__right">
        <div className="cw-hotbar__right-head">
          <span>{t('combat.hotbar.slotsTitle')}</span>
          <button
            type="button"
            className="icon-btn cw-hotbar__lock"
            aria-pressed={locked}
            aria-label={locked ? t('combat.spellBar.unlock') : t('combat.spellBar.lock')}
            title={locked ? t('combat.spellBar.unlock') : t('combat.spellBar.lock')}
            onClick={toggleLock}
          >
            <LockIcon locked={locked} />
          </button>
        </div>
        <div className="cw-hotbar__slot-grid">
          {slotCounters.map((slot) => (
            <span
              key={slot.level}
              className={`cw-hotbar__slot${slot.hasSlots ? '' : ' is-empty'}${
                slot.hasSlots && slot.remaining === 0 ? ' is-used' : ''
              }`}
              data-circle={slot.level}
              aria-label={t('combat.hotbar.slotAria', {
                circle: slot.roman,
                remaining: slot.remaining,
                max: slot.max
              })}
            >
              <b>{slot.roman}</b>
              <span>
                {slot.remaining}/{slot.max}
              </span>
            </span>
          ))}
        </div>

        <ul className="cw-hotbar__economy" aria-label={t('combat.hotbar.economyTitle')}>
          <li className={economy.actionUsed ? 'is-used' : ''}>
            <span>{t('combat.economy.action')}</span>
            <b>
              {economy.actionUsed ? t('combat.economy.used') : t('combat.economy.available')}
            </b>
          </li>
          <li className={economy.bonusActionUsed ? 'is-used' : ''}>
            <span>{t('combat.economy.bonus')}</span>
            <b>
              {economy.bonusActionUsed
                ? t('combat.economy.used')
                : t('combat.economy.available')}
            </b>
          </li>
          <li className={economy.reactionUsed ? 'is-used' : ''}>
            <span>{t('combat.economy.reaction')}</span>
            <b>
              {economy.reactionUsed
                ? t('combat.economy.used')
                : t('combat.economy.availableF')}
            </b>
          </li>
          <li>
            <span>{t('combat.economy.movement')}</span>
            <b>
              {t('combat.economy.movementValue', {
                remaining: economy.movementRemaining,
                speed: economy.speed
              })}
            </b>
          </li>
        </ul>
      </div>

      {selectedEntry !== null ? (
        <div
          className="cw-hotbar__cast"
          data-cast-footer="true"
          role="group"
          aria-label={t('combat.spellBar.footerTitle')}
        >
          <div className="cw-hotbar__cast-head">
            <SpellIconView spell={selectedEntry.spell} size="card" />
            <div className="cw-hotbar__cast-title">
              <strong>{spellName(selectedEntry.spell)}</strong>
              <span>
                {t('combat.spellBar.levelSchool', {
                  level: levelLabel(selectedEntry.spell.level, t),
                  school: localizeSpellSchool(selectedEntry.spell.school)
                })}
              </span>
            </div>
            {selectedEntry.area !== null ? (
              <span className="badge badge--info cw-hotbar__area-badge">
                {areaBadgeLabel(selectedEntry.area)}
              </span>
            ) : null}
            <button
              type="button"
              className="icon-btn cw-hotbar__cast-close"
              aria-label={t('combat.hotbar.clearSelection')}
              title={t('combat.hotbar.clearSelection')}
              onClick={() => {
                setSelectedId('')
                setFeedback(null)
              }}
            >
              ×
            </button>
          </div>

          {selectedEntry.area !== null ? (
            <p className="cw-hotbar__hint">
              {hasMap
                ? t('combat.spellBar.areaHint')
                : t('combat.spellBar.noMapArea', {
                    area: areaBadgeLabel(selectedEntry.area)
                  })}
            </p>
          ) : null}

          <div className="cw-hotbar__cast-fields">
            {selectedEntry.targetMode !== 'none' ? (
              <label className="cw-hotbar__field" htmlFor={targetSelectId}>
                <span>{targetLabel(selectedEntry)}</span>
                <select
                  id={targetSelectId}
                  className="select"
                  value={selectedTarget?.id ?? ''}
                  disabled={isCasting || busy || selectedEntry.targetCandidates.length === 0}
                  onChange={(event) => setTargetId(event.target.value)}
                >
                  {selectedEntry.targetCandidates.length === 0 ? (
                    <option value="">{t('spells.noTargets')}</option>
                  ) : (
                    selectedEntry.targetCandidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name} · {candidate.hp.current}/{candidate.hp.max}{' '}
                        {t('common.hpShort')}
                      </option>
                    ))
                  )}
                </select>
              </label>
            ) : selectedEntry.spell.effect?.target === 'all-enemies' ? (
              <p className="cw-hotbar__notice">
                {t('spells.targetAllEnemies', { count: enemyCount })}
              </p>
            ) : selectedEntry.spell.effect?.target === 'self' ? (
              <p className="cw-hotbar__notice">{t('spells.targetSelf')}</p>
            ) : selectedEntry.spell.effect === undefined ? (
              <p className="cw-hotbar__notice">{t('spells.targetManual')}</p>
            ) : null}

            {selectedEntry.spell.level > 0 ? (
              selectedEntry.slots.length > 0 ? (
                <label className="cw-hotbar__field" htmlFor={slotSelectId}>
                  <span>{t('spells.slotLevel')}</span>
                  <select
                    id={slotSelectId}
                    className="select"
                    value={selectedSlot ?? ''}
                    disabled={isCasting || busy}
                    onChange={(event) => setSlotLevel(Number(event.target.value))}
                  >
                    {selectedEntry.slots.map((slot) => (
                      <option key={slot.level} value={slot.level}>
                        {t('spells.slotOption', {
                          level: slot.level,
                          remaining: slot.remaining,
                          max: slot.max
                        })}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="cw-hotbar__notice cw-hotbar__notice--warning">
                  {t('spells.noSlots', { level: selectedEntry.spell.level })}
                </p>
              )
            ) : (
              <p className="cw-hotbar__notice">{t('spells.cantripNoSlot')}</p>
            )}

            <button
              type="button"
              className="btn btn--primary cw-hotbar__cast-button"
              disabled={busy || isCasting || selectedEntry.blockReason !== null}
              aria-busy={isCasting}
              onClick={() => {
                void handleCast()
              }}
            >
              {isCasting ? t('spells.casting') : t('spells.cast')}
            </button>
          </div>

          <p className="cw-hotbar__reason" aria-live="polite">
            {selectedReason}
          </p>

          {feedback !== null ? (
            <p
              className={`cw-hotbar__feedback cw-hotbar__feedback--${feedback.kind}`}
              role={feedback.kind === 'error' ? 'alert' : 'status'}
            >
              {feedback.kind === 'success' ? `${t('common.success')}: ` : `${t('common.error')}: `}
              {feedback.text}
            </p>
          ) : null}

          {error !== null && feedback === null ? (
            <p className="cw-hotbar__feedback cw-hotbar__feedback--error" role="alert">
              {t('errors.host', { message: error })}
            </p>
          ) : null}
        </div>
      ) : null}

      {hoverEntry !== null && hoverAnchor !== null ? (
        <div
          ref={cardRef}
          id={tooltipId}
          className="cw-hotbar__hovercard"
          role="tooltip"
          style={
            placement === null
              ? { visibility: 'hidden', left: 0, top: 0 }
              : { left: placement.left, top: placement.top }
          }
        >
          <div className="cw-hotbar__hover-head">
            <SpellIconView spell={hoverEntry.spell} size="card" />
            <div>
              <strong>{spellName(hoverEntry.spell)}</strong>
              <span>
                {t('combat.spellBar.levelSchool', {
                  level: levelLabel(hoverEntry.spell.level, t),
                  school: localizeSpellSchool(hoverEntry.spell.school)
                })}
              </span>
            </div>
            {hoverEntry.spell.concentration ? (
              <span className="badge badge--warning">{t('spells.concentration')}</span>
            ) : null}
          </div>

          <dl className="cw-hotbar__facts" aria-label={t('combat.spellBar.factsAria')}>
            <div>
              <dt>{t('spells.range')}</dt>
              <dd>{localizeRange(hoverEntry.spell.range)}</dd>
            </div>
            <div>
              <dt>{t('spells.castingTime')}</dt>
              <dd>{localizeCastingTime(hoverEntry.spell.castingTime)}</dd>
            </div>
            <div>
              <dt>{t('spells.duration')}</dt>
              <dd>{localizeDuration(hoverEntry.spell.duration)}</dd>
            </div>
            <div>
              <dt>{t('spells.components')}</dt>
              <dd>
                {hoverEntry.spell.components.length > 0
                  ? localizeComponents(hoverEntry.spell.components)
                  : '—'}
              </dd>
            </div>
          </dl>

          {hoverEntry.spell.effect !== undefined ? (
            <p className="cw-hotbar__effect">
              <span>{t('spells.effect')}:</span>{' '}
              {describeEffect(hoverEntry.spell.effect, t)}
            </p>
          ) : null}

          {hoverEntry.area !== null ? (
            <p className="cw-hotbar__hover-area">
              <span className="badge badge--info">{areaBadgeLabel(hoverEntry.area)}</span>
            </p>
          ) : null}

          <p className="cw-hotbar__description">
            {briefSpellDescription(spellDescription(hoverEntry.spell))}
          </p>
        </div>
      ) : null}
    </section>
  )
}
