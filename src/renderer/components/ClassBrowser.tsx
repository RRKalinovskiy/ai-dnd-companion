import { useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react'
import type {
  Ability,
  ClassDefinition,
  ClassFeature,
  ContentPack,
  SpellcastingProgression,
  SubclassDefinition
} from '@shared/contracts'
// Group 1 owns src/content/srd/index.ts. Until that file lands, this import is
// the API agreed in docs/phase-3.md and `tsc` reports the missing module.
import { srd2014Pack } from '@content/srd'
import { useI18n } from '../../i18n'
import type { Locale, TranslationParams } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'
import './ClassBrowser.css'

export interface ClassBrowserProps {
  /** Pack to browse. Defaults to the bundled SRD 5.1 content pack. */
  pack?: ContentPack
  /** Class opened on first render. Falls back to the first class in the pack. */
  initialClassId?: string
  /** Heading level for the panel title. */
  headingLevel?: 2 | 3 | 4
  className?: string
  id?: string
}

interface FeatureGroup {
  level: number
  features: ClassFeature[]
}

interface SearchableClass {
  classDef: ClassDefinition
  text: string
}

interface SubclassSection {
  subclass: SubclassDefinition
  index: number
  matchesName: boolean
  groups: FeatureGroup[]
}

interface FeatureLevelProps {
  group: FeatureGroup
  initialOpen: boolean
}

interface FeatureLevelsProps {
  groups: FeatureGroup[]
  /** Name of the selected class or subclass, used to keep details keys stable. */
  levelKey: string
  /** Changes when the search query changes so levels reopen around matches. */
  revision: string
  forceOpen: boolean
}

type HeadingTagName = 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
type Translate = (key: string, params?: TranslationParams) => string

const ABILITY_SHORT_KEYS: Record<Ability, string> = {
  str: 'stats.str',
  dex: 'stats.dex',
  con: 'stats.con',
  int: 'stats.int',
  wis: 'stats.wis',
  cha: 'stats.cha'
}

const ABILITY_FULL_KEYS: Record<Ability, string> = {
  str: 'stats.strength',
  dex: 'stats.dexterity',
  con: 'stats.constitution',
  int: 'stats.intelligence',
  wis: 'stats.wisdom',
  cha: 'stats.charisma'
}

const ACTION_KEYS: Record<ClassFeature['action'], string> = {
  action: 'builder.action.action',
  bonus: 'builder.action.bonus',
  reaction: 'builder.action.reaction',
  passive: 'builder.action.passive',
  free: 'builder.action.free'
}

const AUTOMATION_KEYS: Record<ClassFeature['automation'], string> = {
  full: 'builder.automation.full',
  guided: 'builder.automation.guided',
  reference: 'builder.automation.reference'
}

const AUTOMATION_BADGES: Record<ClassFeature['automation'], string> = {
  full: 'badge badge--success',
  guided: 'badge badge--warning',
  reference: 'badge'
}

const SPELLCASTING_KEYS: Record<SpellcastingProgression, string> = {
  full: 'builder.progression.full',
  half: 'builder.progression.half',
  pact: 'builder.progression.pact',
  none: 'builder.progression.none'
}

function headingTag(level: number): HeadingTagName {
  return `h${Math.min(6, Math.max(2, level))}` as HeadingTagName
}

function classLabel(classDef: ClassDefinition): string {
  return localizedName('class', classDef.id, classDef.name)
}

function subclassLabel(subclass: SubclassDefinition): string {
  return localizedName('subclass', subclass.id, subclass.name)
}

function featureLabel(feature: ClassFeature): string {
  return localizedName('feature', feature.id, feature.name)
}

/** Latin-only SRD text is untranslated; show the original with an EN marker. */
function isEnglishText(text: string): boolean {
  return /[A-Za-z]/.test(text) && !/[\u0400-\u04FF]/.test(text)
}

function EnBadge(): ReactElement {
  const { t } = useI18n()
  return (
    <span
      className="badge badge--info class-browser__en-badge"
      lang="en"
      title={t('sheet.enBadgeTitle')}
    >
      EN
    </span>
  )
}

function pluralSuffix(count: number, locale: Locale): 'one' | 'few' | 'many' {
  if (locale === 'en') return count === 1 ? 'one' : 'many'
  const absolute = Math.abs(count)
  const mod100 = absolute % 100
  const mod10 = absolute % 10
  if (mod10 === 1 && mod100 !== 11) return 'one'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few'
  return 'many'
}

function countLabel(
  count: number,
  baseKey: string,
  locale: Locale,
  t: Translate
): string {
  return t(`${baseKey}.${pluralSuffix(count, locale)}`, { count })
}

function joinMeta(parts: Array<string | null>): string {
  return parts.filter((part): part is string => part !== null && part.length > 0).join(' · ')
}

function formatSubclassList(names: readonly string[], t: Translate): string {
  if (names.length === 0) return t('classes.noSubclass')
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

function classIdentityText(classDef: ClassDefinition): string {
  return [classDef.name, classDef.id, classLabel(classDef)].join('\n').toLowerCase()
}

function subclassIdentityText(subclass: SubclassDefinition): string {
  return [subclass.name, subclassLabel(subclass), subclass.id].join('\n').toLowerCase()
}

function featureSearchText(feature: ClassFeature): string {
  return `${feature.name}\n${featureLabel(feature)}\n${feature.description}`.toLowerCase()
}

/**
 * SRD descriptions arrive with lightweight markdown. The sheet renders raw
 * text, but headings and bold markers read poorly in a compact card, so strip
 * the presentation markers and keep the paragraph/line structure.
 */
function formatFeatureDescription(description: string): string {
  return description
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/^[ \t]*\*[ \t]+/gm, '• ')
}

function buildClassSearchText(classDef: ClassDefinition): string {
  const parts: string[] = [classDef.name, classDef.id, classLabel(classDef)]
  for (const feature of classDef.features) {
    parts.push(feature.name, featureLabel(feature), feature.description)
  }
  for (const subclass of classDef.subclasses) {
    parts.push(subclass.name, subclassLabel(subclass), subclass.id)
    for (const feature of subclass.features) {
      parts.push(feature.name, featureLabel(feature), feature.description)
    }
  }
  return parts.join('\n').toLowerCase()
}

function groupFeaturesByLevel(features: readonly ClassFeature[]): FeatureGroup[] {
  const byLevel = new Map<number, ClassFeature[]>()
  for (const feature of features) {
    const bucket = byLevel.get(feature.level)
    if (bucket === undefined) {
      byLevel.set(feature.level, [feature])
    } else {
      bucket.push(feature)
    }
  }
  return [...byLevel.entries()]
    .sort(([left], [right]) => left - right)
    .map(([level, entries]) => ({
      level,
      features: [...entries].sort((left, right) =>
        featureLabel(left).localeCompare(featureLabel(right), 'ru')
      )
    }))
}

function selectFeatures(
  features: readonly ClassFeature[],
  shouldFilter: boolean,
  query: string
): ClassFeature[] {
  if (!shouldFilter) return [...features]
  return features.filter((feature) => featureSearchText(feature).includes(query))
}

function FeatureLevel({ group, initialOpen }: FeatureLevelProps): ReactElement {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(initialOpen)

  return (
    <details
      className="class-browser__level"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="class-browser__level-title">
          {t('classes.level', { level: group.level })}
        </span>
        <span className="class-browser__level-count">
          {countLabel(group.features.length, 'classes.featureCount', locale, t)}
        </span>
        <span className="class-browser__level-preview">
          {group.features.map((feature) => featureLabel(feature)).join(' · ')}
        </span>
      </summary>
      <div className="class-browser__level-body">
        {group.features.map((feature) => {
          const description =
            feature.description.length > 0
              ? localizedDescription(
                  'feature',
                  feature.id,
                  feature.description,
                  locale
                )
              : ''
          return (
            <article className="class-browser__feature" key={feature.id}>
              <div className="class-browser__feature-head">
                <span className="class-browser__feature-name">{featureLabel(feature)}</span>
                <span className="class-browser__feature-badges">
                  <span
                    className={AUTOMATION_BADGES[feature.automation]}
                    title={t('sheet.automationTitle', {
                      mode: t(AUTOMATION_KEYS[feature.automation])
                    })}
                  >
                    {t(AUTOMATION_KEYS[feature.automation])}
                  </span>
                  <span className="badge">{t(ACTION_KEYS[feature.action])}</span>
                </span>
              </div>
              {description.length > 0 ? (
                <p className="class-browser__feature-desc">
                  {isEnglishText(description) ? <EnBadge /> : null}
                  {formatFeatureDescription(description)}
                </p>
              ) : null}
            </article>
          )
        })}
      </div>
    </details>
  )
}

function FeatureLevels({
  groups,
  levelKey,
  revision,
  forceOpen
}: FeatureLevelsProps): ReactElement {
  const { t } = useI18n()

  if (groups.length === 0) {
    return <p className="class-browser__empty-line">{t('classes.noFeatures')}</p>
  }

  return (
    <div className="class-browser__levels">
      {groups.map((group, index) => (
        <FeatureLevel
          key={`${levelKey}-${group.level}-${revision}`}
          group={group}
          initialOpen={index === 0 || forceOpen}
        />
      ))}
    </div>
  )
}

export default function ClassBrowser({
  pack = srd2014Pack,
  initialClassId,
  headingLevel = 2,
  className,
  id
}: ClassBrowserProps): ReactElement {
  const { t, locale } = useI18n()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const searchId = `${baseId}-search`
  const searchHintId = `${baseId}-search-hint`
  const detailId = `${baseId}-detail`
  const detailTitleId = `${detailId}-title`
  const classFeaturesTitleId = `${detailId}-class-features`
  const subclassesTitleId = `${detailId}-subclasses`

  const searchRef = useRef<HTMLInputElement | null>(null)
  const detailRef = useRef<HTMLDivElement | null>(null)
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([])

  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>(initialClassId ?? '')

  const normalizedQuery = query.trim().toLowerCase()
  const isSearching = normalizedQuery.length > 0

  const searchableClasses = useMemo<SearchableClass[]>(
    () =>
      pack.classes.map((classDef) => ({
        classDef,
        text: buildClassSearchText(classDef)
      })),
    [pack]
  )

  const catalogStats = useMemo(() => {
    let subclasses = 0
    let features = 0
    for (const classDef of pack.classes) {
      subclasses += classDef.subclasses.length
      features += classDef.features.length
      for (const subclass of classDef.subclasses) {
        features += subclass.features.length
      }
    }
    return { subclasses, features }
  }, [pack])

  const matchedClasses = isSearching
    ? searchableClasses.filter((entry) => entry.text.includes(normalizedQuery))
    : searchableClasses

  const selected =
    matchedClasses.find((entry) => entry.classDef.id === selectedId)?.classDef ??
    matchedClasses[0]?.classDef ??
    null

  const selectedMeta =
    selected === null
      ? ''
      : joinMeta([
          classLabel(selected) === selected.name ? null : selected.name,
          selected.source,
          selected.license
        ])

  const selectedIdentity = selected === null ? '' : classIdentityText(selected)
  const classSelfMatches = isSearching && selectedIdentity.includes(normalizedQuery)

  const classFeatureGroups: FeatureGroup[] =
    selected === null
      ? []
      : groupFeaturesByLevel(
          selectFeatures(
            selected.features,
            isSearching && !classSelfMatches,
            normalizedQuery
          )
        )

  const visibleClassFeatureCount = classFeatureGroups.reduce(
    (total, group) => total + group.features.length,
    0
  )

  const subclassSections: SubclassSection[] =
    selected === null
      ? []
      : selected.subclasses
          .map((subclass, index) => {
            const matchesName =
              isSearching && subclassIdentityText(subclass).includes(normalizedQuery)
            const shouldFilter = isSearching && !classSelfMatches && !matchesName
            return {
              subclass,
              index,
              matchesName,
              groups: groupFeaturesByLevel(
                selectFeatures(subclass.features, shouldFilter, normalizedQuery)
              )
            }
          })
          .filter(
            (section) =>
              !isSearching ||
              classSelfMatches ||
              section.matchesName ||
              section.groups.length > 0
          )

  const selectClass = (classId: string): void => {
    setSelectedId(classId)
    if (detailRef.current !== null) {
      detailRef.current.scrollTop = 0
    }
  }

  const resetSearch = (): void => {
    setQuery('')
    if (detailRef.current !== null) {
      detailRef.current.scrollTop = 0
    }
    searchRef.current?.focus()
  }

  const handleQueryChange = (value: string): void => {
    setQuery(value)
    if (detailRef.current !== null) {
      detailRef.current.scrollTop = 0
    }

    const normalized = value.trim().toLowerCase()
    if (normalized.length === 0) return
    const matches = searchableClasses.filter((entry) => entry.text.includes(normalized))
    if (matches.length === 0) return
    setSelectedId((current) => {
      if (matches.some((entry) => entry.classDef.id === current)) return current
      return matches[0]?.classDef.id ?? current
    })
  }

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape' && query.length > 0) {
      event.preventDefault()
      resetSearch()
    }
  }

  const handleCardKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number
  ): void => {
    const lastIndex = matchedClasses.length - 1
    let nextIndex = index
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        nextIndex = Math.min(index + 1, lastIndex)
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        nextIndex = Math.max(index - 1, 0)
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = lastIndex
        break
      default:
        return
    }
    if (nextIndex === index) return
    event.preventDefault()
    const nextEntry = matchedClasses[nextIndex]
    if (nextEntry === undefined) return
    selectClass(nextEntry.classDef.id)
    cardRefs.current[nextIndex]?.focus()
  }

  const HeadingTag = headingTag(headingLevel)
  const DetailHeadingTag = headingTag(headingLevel + 1)
  const SectionHeadingTag = headingTag(headingLevel + 2)
  const SubclassHeadingTag = headingTag(headingLevel + 3)

  return (
    <section
      className={className === undefined ? 'class-browser' : `class-browser ${className}`}
      id={id}
      aria-labelledby={titleId}
    >
      <header className="class-browser__header">
        <div className="class-browser__heading">
          <p className="panel__eyebrow">{t('classes.eyebrow')}</p>
          <HeadingTag className="class-browser__title" id={titleId}>
            {t('classes.title')}
          </HeadingTag>
          <p className="class-browser__subtitle">
            {t('classes.subtitle', { pack: pack.name })}
          </p>
          <div className="class-browser__stats">
            <span className="class-browser__stat">
              {countLabel(pack.classes.length, 'classes.classCount', locale, t)}
            </span>
            <span className="class-browser__stat">
              {countLabel(catalogStats.subclasses, 'classes.subclassCount', locale, t)}
            </span>
            <span className="class-browser__stat">
              {countLabel(catalogStats.features, 'classes.featureCount', locale, t)}
            </span>
          </div>
        </div>
      </header>

      <div className="class-browser__search">
        <div className="class-browser__search-field">
          <label className="class-browser__search-label" htmlFor={searchId}>
            {t('classes.search')}
          </label>
          <input
            ref={searchRef}
            id={searchId}
            className="class-browser__search-input"
            type="search"
            value={query}
            autoComplete="off"
            spellCheck={false}
            placeholder={t('classes.searchPlaceholder')}
            aria-describedby={searchHintId}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
        </div>
        {query.length > 0 ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm class-browser__clear"
            onClick={resetSearch}
          >
            {t('classes.clear')}
          </button>
        ) : null}
        <p className="class-browser__result" role="status" aria-live="polite">
          {isSearching
            ? t('classes.found', { count: matchedClasses.length })
            : countLabel(matchedClasses.length, 'classes.packCount', locale, t)}
        </p>
        <p id={searchHintId} className="sr-only">
          {t('classes.searchHint')}
        </p>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {selected === null
          ? ''
          : t('classes.openedClass', {
              name: classLabel(selected),
              features: countLabel(
                selected.features.length,
                'classes.featureCount',
                locale,
                t
              ),
              subclasses: countLabel(
                selected.subclasses.length,
                'classes.subclassCount',
                locale,
                t
              )
            })}
      </p>

      <div className="class-browser__body">
        {matchedClasses.length === 0 ? (
          <div className="class-browser__empty class-browser__empty--wide">
            <strong>
              {pack.classes.length === 0 ? t('classes.noClasses') : t('classes.nothingFound')}
            </strong>
            <p>
              {pack.classes.length === 0
                ? t('classes.emptyPack')
                : t('classes.noMatches', { query: query.trim() })}
            </p>
            {isSearching ? (
              <button type="button" className="btn btn--sm" onClick={resetSearch}>
                {t('classes.resetSearch')}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="class-browser__catalog">
              <ul className="class-browser__grid" aria-label={t('classes.list')}>
                {matchedClasses.map(({ classDef }, index) => {
                  const isSelected = selected !== null && selected.id === classDef.id
                  const displayName = classLabel(classDef)
                  const savingThrowShorts =
                    classDef.savingThrows
                      .map((ability) => t(ABILITY_SHORT_KEYS[ability]))
                      .join(' · ') || t('common.none')
                  const savingThrowFull =
                    classDef.savingThrows
                      .map((ability) => t(ABILITY_FULL_KEYS[ability]))
                      .join(', ') || t('common.none')
                  const subclassNames = classDef.subclasses.map((subclass) =>
                    subclassLabel(subclass)
                  )
                  const featureCount = classDef.features.length
                  const subclassCount = classDef.subclasses.length
                  const featureCountLabel = countLabel(
                    featureCount,
                    'classes.featureCount',
                    locale,
                    t
                  )
                  const subclassCountLabel = countLabel(
                    subclassCount,
                    'classes.subclassCount',
                    locale,
                    t
                  )

                  return (
                    <li key={classDef.id}>
                      <button
                        ref={(element) => {
                          cardRefs.current[index] = element
                        }}
                        type="button"
                        className="class-browser__card"
                        aria-pressed={isSelected}
                        aria-controls={detailId}
                        aria-label={t('classes.cardAria', {
                          name: displayName,
                          die: classDef.hitDie,
                          saves: savingThrowFull,
                          features: featureCountLabel,
                          subclasses: subclassCountLabel,
                          list:
                            subclassNames.length > 0
                              ? `: ${formatSubclassList(subclassNames, t)}`
                              : ''
                        })}
                        onClick={() => selectClass(classDef.id)}
                        onKeyDown={(event) => handleCardKeyDown(event, index)}
                      >
                        <span className="class-browser__card-top">
                          <span className="class-browser__card-name">{displayName}</span>
                          <span
                            className="class-browser__card-die"
                            title={t('classes.hitDieTitle', {
                              label: t('classes.hitDie'),
                              die: classDef.hitDie
                            })}
                          >
                            d{classDef.hitDie}
                          </span>
                        </span>
                        <span
                          className="class-browser__card-saves"
                          title={t('classes.savesTitle', {
                            label: t('classes.saves'),
                            saves: savingThrowFull
                          })}
                        >
                          {t('classes.saves')}: {savingThrowShorts}
                        </span>
                        <span
                          className="class-browser__card-subclass"
                          title={
                            subclassNames.length > 0
                              ? t('classes.subclassesTitle', {
                                  label: t('classes.subclasses'),
                                  list: subclassNames.join(', ')
                                })
                              : t('classes.noSubclasses')
                          }
                        >
                          {subclassNames.length > 0
                            ? `${t('builder.subclass')}: ${formatSubclassList(subclassNames, t)}`
                            : t('classes.noSubclass')}
                        </span>
                        <span className="class-browser__card-foot">
                          <span>
                            {featureCountLabel} · {subclassCountLabel}
                          </span>
                          {isSelected ? (
                            <span className="badge class-browser__card-open">
                              {t('classes.open')}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>

            <div
              ref={detailRef}
              className="class-browser__detail"
              id={detailId}
              role="region"
              aria-labelledby={detailTitleId}
            >
              {selected !== null ? (
                <>
                  <div className="class-browser__detail-head">
                    <div className="class-browser__detail-heading">
                      <p className="panel__eyebrow">{t('builder.class')}</p>
                      <DetailHeadingTag className="class-browser__detail-title" id={detailTitleId}>
                        {classLabel(selected)}
                      </DetailHeadingTag>
                      {selectedMeta.length > 0 ? (
                        <p className="class-browser__detail-meta">{selectedMeta}</p>
                      ) : null}
                    </div>
                    <span
                      className="class-browser__hitdie"
                      title={t('classes.hitDieTitle', {
                        label: t('classes.hitDie'),
                        die: selected.hitDie
                      })}
                    >
                      <span className="class-browser__hitdie-label">{t('classes.hitDie')}</span>
                      <span className="class-browser__hitdie-value">d{selected.hitDie}</span>
                    </span>
                  </div>

                  <div className="class-browser__facts">
                    <span
                      className="chip"
                      title={t('classes.savesTitle', {
                        label: t('classes.saves'),
                        saves:
                          selected.savingThrows
                            .map((ability) => t(ABILITY_FULL_KEYS[ability]))
                            .join(', ') || t('common.none')
                      })}
                    >
                      {t('classes.saves')}:{' '}
                      {selected.savingThrows
                        .map((ability) => t(ABILITY_SHORT_KEYS[ability]))
                        .join(' · ') || t('common.none')}
                    </span>
                    <span className="chip">
                      {selected.skillChoices.count > 0
                        ? `${t('classes.skills')}: ${selected.skillChoices.count}${
                            selected.skillChoices.options.length > 0
                              ? ` ${t('common.from')} ${selected.skillChoices.options.length}`
                              : ''
                          }`
                        : `${t('classes.skills')}: —`}
                    </span>
                    <span
                      className="chip"
                      title={
                        selected.spellcasting === undefined ||
                        selected.spellcasting.progression === 'none'
                          ? t('classes.noSpellcasting')
                          : t('classes.spellcastingAbility', {
                              ability: t(ABILITY_FULL_KEYS[selected.spellcasting.ability])
                            })
                      }
                    >
                      {selected.spellcasting === undefined ||
                      selected.spellcasting.progression === 'none'
                        ? t('classes.spellcastingNone')
                        : `${t('common.spells')}: ${t(
                            ABILITY_SHORT_KEYS[selected.spellcasting.ability]
                          )} · ${t(SPELLCASTING_KEYS[selected.spellcasting.progression])}`}
                    </span>
                  </div>

                  {classFeatureGroups.length > 0 || !isSearching ? (
                    <section
                      className="class-browser__section"
                      aria-labelledby={classFeaturesTitleId}
                    >
                      <SectionHeadingTag
                        className="class-browser__section-title"
                        id={classFeaturesTitleId}
                      >
                        {t('classes.classFeatures')}{' '}
                        <span className="class-browser__section-count">
                          {countLabel(
                            selected.features.length,
                            'classes.featureCount',
                            locale,
                            t
                          )}
                        </span>
                      </SectionHeadingTag>
                      {isSearching && !classSelfMatches ? (
                        <p className="class-browser__filter-note">
                          {t('classes.filterNote', {
                            visible: visibleClassFeatureCount,
                            total: selected.features.length
                          })}
                        </p>
                      ) : null}
                      <FeatureLevels
                        groups={classFeatureGroups}
                        levelKey={`${selected.id}-class`}
                        revision={normalizedQuery}
                        forceOpen={isSearching && !classSelfMatches}
                      />
                    </section>
                  ) : null}

                  {selected.subclasses.length === 0 ? (
                    <section
                      className="class-browser__section"
                      aria-labelledby={subclassesTitleId}
                    >
                      <SectionHeadingTag
                        className="class-browser__section-title"
                        id={subclassesTitleId}
                      >
                        {t('classes.subclasses')}
                      </SectionHeadingTag>
                      <p className="class-browser__empty-line">
                        {t('classes.noSubclasses')}
                      </p>
                    </section>
                  ) : !isSearching || classSelfMatches || subclassSections.length > 0 ? (
                    <section
                      className="class-browser__section"
                      aria-labelledby={subclassesTitleId}
                    >
                      <SectionHeadingTag
                        className="class-browser__section-title"
                        id={subclassesTitleId}
                      >
                        {t('classes.subclasses')}{' '}
                        <span className="class-browser__section-count">
                          {countLabel(
                            selected.subclasses.length,
                            'classes.subclassCount',
                            locale,
                            t
                          )}
                        </span>
                      </SectionHeadingTag>

                      {subclassSections.map(({ subclass, index, matchesName, groups }) => {
                        const subclassTitleId = `${detailId}-subclass-${index}`
                        const shownFeatureCount = groups.reduce(
                          (total, group) => total + group.features.length,
                          0
                        )
                        const isFiltered =
                          isSearching && !classSelfMatches && !matchesName
                        const countText = isFiltered
                          ? t('classes.shownOf', {
                              shown: shownFeatureCount,
                              total: subclass.features.length
                            })
                          : `${subclass.features.length}`
                        const subclassMeta = joinMeta([
                          subclass.source,
                          subclass.license,
                          `${countText} ${countLabel(
                            subclass.features.length,
                            'classes.featureCount',
                            locale,
                            t
                          )}`
                        ])

                        return (
                          <section
                            className="class-browser__subclass"
                            key={subclass.id}
                            aria-labelledby={subclassTitleId}
                          >
                            <SubclassHeadingTag
                              className="class-browser__subclass-title"
                              id={subclassTitleId}
                            >
                              {subclassLabel(subclass)}
                            </SubclassHeadingTag>
                            <p className="class-browser__subclass-meta">{subclassMeta}</p>
                            <FeatureLevels
                              groups={groups}
                              levelKey={`${selected.id}-${subclass.id}`}
                              revision={normalizedQuery}
                              forceOpen={isSearching && !classSelfMatches}
                            />
                          </section>
                        )
                      })}
                    </section>
                  ) : null}
                </>
              ) : null}
            </div>
          </>
        )}
      </div>

      <footer className="class-browser__license">
        <p>
          <strong>{pack.name}</strong> · {pack.source} · {pack.license}
        </p>
        <p>{pack.attribution}</p>
      </footer>
    </section>
  )
}
