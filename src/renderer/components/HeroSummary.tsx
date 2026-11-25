import type { ReactElement } from 'react'
import type {
  Ability,
  CharacterSheet as CharacterSheetData,
  Combatant,
  Skill
} from '@shared/contracts'
import {
  levelForExperience,
  MAX_LEVEL,
  progressPercent,
  xpThresholdForLevel,
  xpToNextLevel
} from '@core/experience'
import { useI18n } from '../../i18n'
import type { Locale, TranslationParams } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'
import { localizeSpellSchool } from '../../i18n/spellMetaRu'
import './HeroSummary.css'

export interface HeroSummaryProps {
  sheet: CharacterSheetData
  /** Live combatant state; HP, AC, conditions and concentration follow combat. */
  combatant?: Combatant | null
  onOpenNotes: () => void
  onOpenSpells: () => void
  onOpenEquipment: () => void
  onOpenSheet: () => void
  onHide: () => void
}

const ABILITY_ORDER: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha']

type Translate = (key: string, params?: TranslationParams) => string

const ABILITY_NAME_KEYS: Record<Ability, string> = {
  str: 'stats.strength',
  dex: 'stats.dexterity',
  con: 'stats.constitution',
  int: 'stats.intelligence',
  wis: 'stats.wisdom',
  cha: 'stats.charisma'
}

const SPECIES_LABEL_KEYS: Record<string, string> = {
  'Wood Elf': 'builder.species.woodElf',
  'Hill Dwarf': 'builder.species.hillDwarf',
  Human: 'builder.species.human',
  Elf: 'builder.species.elf',
  Dwarf: 'builder.species.dwarf',
  Halfling: 'builder.species.halfling',
  'Half-Elf': 'builder.species.halfElf',
  'Half-Orc': 'builder.species.halfOrc',
  Tiefling: 'builder.species.tiefling',
  Dragonborn: 'builder.species.dragonborn',
  Gnome: 'builder.species.gnome'
}

const SKILL_LABEL_KEYS: Record<Skill, string> = {
  acrobatics: 'builder.skill.acrobatics',
  'animal-handling': 'builder.skill.animalHandling',
  arcana: 'builder.skill.arcana',
  athletics: 'builder.skill.athletics',
  deception: 'builder.skill.deception',
  history: 'builder.skill.history',
  insight: 'builder.skill.insight',
  intimidation: 'builder.skill.intimidation',
  investigation: 'builder.skill.investigation',
  medicine: 'builder.skill.medicine',
  nature: 'builder.skill.nature',
  perception: 'builder.skill.perception',
  performance: 'builder.skill.performance',
  persuasion: 'builder.skill.persuasion',
  religion: 'builder.skill.religion',
  'sleight-of-hand': 'builder.skill.sleightOfHand',
  stealth: 'builder.skill.stealth',
  survival: 'builder.skill.survival'
}

const RESOURCE_KEYS: Record<string, string> = {
  'bardic-inspiration': 'sheet.resource.bardicInspiration',
  'superiority-dice': 'sheet.resource.superiorityDice',
  'action-surge': 'sheet.resource.actionSurge',
  'second-wind': 'sheet.resource.secondWind',
  'channel-divinity': 'sheet.resource.channelDivinity',
  'hit-dice': 'sheet.resource.hitDice'
}

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function classLabel(entry: CharacterSheetData['classes'][number]): string {
  const base = localizedName('class', entry.classId, titleCaseId(entry.classId))
  const subclass =
    entry.subclassId === undefined
      ? null
      : localizedName('subclass', entry.subclassId, titleCaseId(entry.subclassId))
  return subclass === null ? `${base} ${entry.level}` : `${base} ${entry.level} · ${subclass}`
}

function pluralSuffix(count: number): 'one' | 'few' | 'many' {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return 'one'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few'
  return 'many'
}

function skillCountLabel(count: number, locale: Locale, t: Translate): string {
  const suffix = locale === 'en' ? (count === 1 ? 'one' : 'many') : pluralSuffix(count)
  return t(`summary.skillCount.${suffix}`, { count })
}

function conditionLabel(condition: string): string {
  return localizedName('condition', condition, titleCaseId(condition))
}

function resourceLabel(resourceId: string, t: Translate): string {
  const key = RESOURCE_KEYS[resourceId]
  return key === undefined ? titleCaseId(resourceId) : t(key)
}

function hpFillClass(percent: number): string {
  if (percent <= 25) return 'meter__fill meter__fill--danger'
  if (percent <= 50) return 'meter__fill meter__fill--warning'
  return 'meter__fill'
}

function levelLabel(level: number, t: Translate): string {
  return level === 0 ? t('spells.cantrip') : t('spells.level', { level })
}

export function HeroSummary({
  sheet,
  combatant,
  onOpenNotes,
  onOpenSpells,
  onOpenEquipment,
  onOpenSheet,
  onHide
}: HeroSummaryProps): ReactElement {
  const { t, locale, formatNumber } = useI18n()
  const level = sheet.classes.reduce((sum, entry) => sum + entry.level, 0)
  const speciesKey = SPECIES_LABEL_KEYS[sheet.species]
  const species = speciesKey === undefined ? sheet.species : t(speciesKey)
  const classLine = sheet.classes.map(classLabel).join(' / ')
  const genderText =
    sheet.gender === undefined
      ? t('gender.unspecified')
      : sheet.gender === 'male'
        ? t('gender.male')
        : t('gender.female')
  const hp = combatant?.hp ?? sheet.hp
  const ac = combatant?.ac ?? sheet.ac
  const conditions = combatant?.conditions ?? sheet.conditions
  const conditionTimers = combatant?.conditionTimers ?? {}
  const hpMax = Math.max(1, hp.max)
  const hpPercent = Math.max(0, Math.min(100, Math.round((hp.current / hpMax) * 100)))

  const experience = Math.max(0, Math.floor(sheet.experience ?? 0))
  const xpLevel = levelForExperience(experience)
  const atMaxLevel = xpLevel >= MAX_LEVEL
  const nextLevelThreshold = atMaxLevel
    ? experience
    : xpThresholdForLevel(xpLevel + 1)
  const xpPercent = progressPercent(experience)
  const xpRemaining = xpToNextLevel(experience)

  const rawConcentrationId = combatant?.concentrationSpellId
  const concentrationId =
    rawConcentrationId !== undefined && rawConcentrationId.length > 0
      ? rawConcentrationId
      : null
  const concentrationSpell =
    concentrationId === null
      ? null
      : (sheet.spells.find((spell) => spell.id === concentrationId) ?? null)
  const concentrationName =
    concentrationSpell === null
      ? concentrationId === null
        ? null
        : localizedName('spell', concentrationId, titleCaseId(concentrationId))
      : localizedName('spell', concentrationSpell.id, concentrationSpell.name)

  const preparedSet =
    sheet.preparedSpellIds === undefined ? null : new Set(sheet.preparedSpellIds)
  const visibleSpells = (
    preparedSet === null
      ? [...sheet.spells]
      : sheet.spells.filter((spell) => preparedSet.has(spell.id))
  ).sort((left, right) => {
    if (left.level !== right.level) return left.level - right.level
    return localizedName('spell', left.id, left.name).localeCompare(
      localizedName('spell', right.id, right.name),
      'ru'
    )
  })
  const unpreparedCount =
    preparedSet === null
      ? 0
      : sheet.spells.filter((spell) => !preparedSet.has(spell.id)).length

  const slotEntries = Object.entries(sheet.spellSlots).sort(
    ([left], [right]) => Number(left) - Number(right)
  )
  const resourceEntries = Object.entries(sheet.resources)
  const slotSummary = slotEntries.reduce(
    (total, [, resource]) => total + Math.max(0, resource.max - resource.used),
    0
  )
  const slotTotal = slotEntries.reduce((total, [, resource]) => total + resource.max, 0)

  const trainedSkills = (Object.keys(SKILL_LABEL_KEYS) as Skill[])
    .map((skill) => ({
      skill,
      proficiency: sheet.skillProficiencies[skill] ?? 'none'
    }))
    .filter((entry) => entry.proficiency !== 'none')
    .sort((left, right) =>
      SKILL_LABEL_KEYS[left.skill].localeCompare(SKILL_LABEL_KEYS[right.skill], 'ru')
    )

  const spellMeta =
    sheet.spells.length === 0
      ? t('summary.noSpells')
      : t('summary.spellsCount', {
          visible: visibleSpells.length,
          total: sheet.spells.length
        })
  const slotMeta =
    slotEntries.length === 0
      ? null
      : t('summary.slotsCount', { remaining: slotSummary, total: slotTotal })

  return (
    <section className="panel hero-summary" aria-labelledby="hero-summary-title">
      <header className="hero-summary__header">
        <div className="hero-summary__identity">
          <p className="panel__eyebrow">{t('summary.eyebrow')}</p>
          <h2 className="hero-summary__name" id="hero-summary-title">
            {sheet.name}
          </h2>
          <p className="hero-summary__meta">
            {species} · {classLine || t('sheet.noClass')}
          </p>
          <p className="hero-summary__meta">
            {t('gender.label')}: {genderText}
          </p>
        </div>
        <div className="hero-summary__header-side">
          <span className="hero-summary__level" title={t('sheet.totalLevels', { level })}>
            {level > 0 ? level : '—'}
            <small>{t('sheet.levelShort')}</small>
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--sm hero-summary__hide"
            aria-label={t('summary.hidePanel')}
            title={t('summary.hidePanel')}
            onClick={onHide}
          >
            {t('action.hide')}
          </button>
        </div>
      </header>

      <div className="hero-summary__body">
        <div className="hero-summary__hp">
          <div className="hero-summary__hp-line">
            <span className="hero-summary__label">{t('sheet.hp')}</span>
            <span className="hero-summary__hp-value">
              <strong>{hp.current}</strong>
              <span> / {hp.max}</span>
              {hp.temp > 0 ? (
                <span className="hero-summary__temp">
                  {t('summary.tempHp', { temp: hp.temp })}
                </span>
              ) : null}
            </span>
          </div>
          <div
            className="meter hero-summary__hp-meter"
            role="progressbar"
            aria-label={t('summary.currentHp')}
            aria-valuemin={0}
            aria-valuemax={hpMax}
            aria-valuenow={hp.current}
          >
            <span className={hpFillClass(hpPercent)} style={{ width: `${hpPercent}%` }} />
          </div>
        </div>

        <div className="hero-summary__xp">
          <div className="hero-summary__xp-line">
            <span className="hero-summary__label">{t('summary.experience')}</span>
            <span className="hero-summary__xp-value">
              {atMaxLevel ? (
                <strong>{t('summary.xpMax')}</strong>
              ) : (
                <>
                  <strong>{formatNumber(experience)}</strong>
                  <span> / {formatNumber(nextLevelThreshold)}</span>
                </>
              )}
            </span>
          </div>
          <div
            className="meter hero-summary__xp-meter"
            role="progressbar"
            aria-label={t('summary.xpAria', {
              current: formatNumber(experience),
              next: formatNumber(nextLevelThreshold)
            })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={xpPercent}
          >
            <span
              className="meter__fill meter__fill--accent"
              style={{ width: `${xpPercent}%` }}
            />
          </div>
          <p className="hero-summary__xp-meta">
            {atMaxLevel
              ? t('summary.xpMaxHint')
              : `${t('summary.xpPercent', { percent: xpPercent })} · ${t(
                  'summary.xpToNext',
                  { level: xpLevel + 1, xp: formatNumber(xpRemaining) }
                )}`}
          </p>
        </div>

        <dl className="hero-summary__vitals" aria-label={t('summary.vitals')}>
          <div className="hero-summary__vital">
            <dt>{t('sheet.ac')}</dt>
            <dd>{ac}</dd>
          </div>
          <div className="hero-summary__vital">
            <dt>{t('sheet.speed')}</dt>
            <dd>{sheet.speed}</dd>
          </div>
          <div className="hero-summary__vital">
            <dt>{t('sheet.initiative')}</dt>
            <dd>{formatSigned(sheet.initiativeBonus)}</dd>
          </div>
        </dl>

        <div className="hero-summary__actions" aria-label={t('summary.quickActions')}>
          <button type="button" className="btn btn--sm" onClick={onOpenNotes}>
            {t('action.notes')}
          </button>
          <button type="button" className="btn btn--sm" onClick={onOpenSpells}>
            {t('action.spells')}
          </button>
          <button type="button" className="btn btn--sm" onClick={onOpenEquipment}>
            {t('action.equipment')}
          </button>
        </div>

        <button
          type="button"
          className="hero-summary__sheet-link"
          onClick={onOpenSheet}
        >
          <span>{t('summary.fullSheet')}</span>
          <span aria-hidden="true">→</span>
        </button>

        <div className="hero-summary__status">
          <span className="hero-summary__label">{t('summary.status')}</span>
          <div className="hero-summary__chips">
            {conditions.length > 0 ? (
              conditions.map((condition) => {
                const rounds = conditionTimers[condition]
                return (
                  <span
                    className="chip chip--warning"
                    key={condition}
                    title={
                      rounds !== undefined
                        ? `${conditionLabel(condition)} · ${t('sheet.conditionRounds', {
                            count: rounds
                          })}`
                        : conditionLabel(condition)
                    }
                  >
                    {conditionLabel(condition)}
                    {rounds !== undefined ? (
                      <span className="badge">{t('sheet.roundsShort', { count: rounds })}</span>
                    ) : null}
                  </span>
                )
              })
            ) : (
              <span className="chip">{t('summary.noConditions')}</span>
            )}
          </div>
        </div>

        {concentrationName !== null ? (
          <div className="hero-summary__concentration">
            <div className="hero-summary__concentration-head">
              <span className="badge badge--warning">{t('sheet.concentration')}</span>
              <button
                type="button"
                className="hero-summary__text-button"
                onClick={onOpenSpells}
              >
                {t('action.open')}
              </button>
            </div>
            <p className="hero-summary__concentration-name">{concentrationName}</p>
            {concentrationSpell !== null ? (
              <p className="hero-summary__concentration-meta">
                {levelLabel(concentrationSpell.level, t)} ·{' '}
                {localizeSpellSchool(concentrationSpell.school)}
              </p>
            ) : null}
          </div>
        ) : null}

        <details className="hero-summary__fold">
          <summary className="hero-summary__fold-summary">
            <span>{t('summary.spellsAndResources')}</span>
            <span className="hero-summary__fold-meta">
              {spellMeta}
              {slotMeta !== null ? ` · ${slotMeta}` : ''}
            </span>
          </summary>
          <div className="hero-summary__fold-body">
            {sheet.spells.length === 0 ? (
              <p className="field__hint">{t('summary.noSpellsHint')}</p>
            ) : visibleSpells.length === 0 ? (
              <p className="field__hint">
                {unpreparedCount > 0
                  ? t('summary.nonePreparedInSheet', { count: unpreparedCount })
                  : t('summary.nonePrepared')}
              </p>
            ) : (
              <>
                <p className="field__hint">
                  {t('summary.preparedOf', {
                    prepared: visibleSpells.length,
                    total: sheet.spells.length
                  })}
                  {unpreparedCount > 0
                    ? ` ${t('summary.unpreparedInSheet', { count: unpreparedCount })}`
                    : ''}
                </p>
                <ul
                  className="hero-summary__spell-list"
                  aria-label={t('summary.preparedSpells')}
                >
                  {visibleSpells.slice(0, 6).map((spell) => (
                    <li className="hero-summary__spell" key={spell.id}>
                      <span className="hero-summary__spell-name">
                        {localizedName('spell', spell.id, spell.name)}
                      </span>
                      <span className="hero-summary__spell-level">
                        {levelLabel(spell.level, t)}
                      </span>
                    </li>
                  ))}
                </ul>
                {visibleSpells.length > 6 ? (
                  <p className="field__hint">
                    {t('summary.moreSpells', { count: visibleSpells.length - 6 })}
                  </p>
                ) : null}
              </>
            )}

            {slotEntries.length > 0 ? (
              <div className="hero-summary__resource-block">
                <span className="hero-summary__label">{t('summary.slots')}</span>
                <div className="hero-summary__slot-list">
                  {slotEntries.map(([slotLevel, resource]) => {
                    const remaining = Math.max(0, resource.max - resource.used)
                    return (
                      <span className="hero-summary__slot" key={slotLevel}>
                        {t('spells.level', { level: slotLevel })}{' '}
                        <strong>{remaining}</strong>/{resource.max}
                      </span>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {resourceEntries.length > 0 ? (
              <div className="hero-summary__resource-block">
                <span className="hero-summary__label">{t('sheet.resources')}</span>
                <div className="hero-summary__resource-list">
                  {resourceEntries.map(([resourceId, resource]) => {
                    const remaining = Math.max(0, resource.max - resource.used)
                    return (
                      <span className="hero-summary__resource" key={resourceId}>
                        <span className="hero-summary__resource-name">
                          {resourceLabel(resourceId, t)}
                        </span>
                        <strong>
                          {remaining}/{resource.max}
                        </strong>
                      </span>
                    )
                  })}
                </div>
              </div>
            ) : null}

            <button
              type="button"
              className="btn btn--sm hero-summary__fold-action"
              onClick={onOpenSpells}
            >
              {t('summary.openSpells')}
            </button>
          </div>
        </details>

        <details className="hero-summary__fold">
          <summary className="hero-summary__fold-summary">
            <span>{t('sheet.abilitiesAndSkills')}</span>
            <span className="hero-summary__fold-meta">
              {skillCountLabel(trainedSkills.length, locale, t)}
            </span>
          </summary>
          <div className="hero-summary__fold-body">
            <div className="hero-summary__abilities" aria-label={t('stats.abilities')}>
              {ABILITY_ORDER.map((ability) => (
                <div
                  className="hero-summary__ability"
                  key={ability}
                  title={t(ABILITY_NAME_KEYS[ability])}
                >
                  <span className="hero-summary__ability-label">{t(`stats.${ability}`)}</span>
                  <span className="hero-summary__ability-score">{sheet.abilities[ability]}</span>
                  <span className="hero-summary__ability-mod">
                    {formatSigned(abilityModifier(sheet.abilities[ability]))}
                  </span>
                </div>
              ))}
            </div>

            {trainedSkills.length > 0 ? (
              <div className="hero-summary__skills" aria-label={t('summary.trainedSkills')}>
                {trainedSkills.map((entry) => (
                  <span className="hero-summary__skill" key={entry.skill}>
                    {t(SKILL_LABEL_KEYS[entry.skill])}
                    <span className="badge">
                      {entry.proficiency === 'expertise'
                        ? t('summary.proficiencyExpertise')
                        : t('summary.proficiencyProficient')}
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="field__hint">{t('summary.noTrainedSkills')}</p>
            )}
          </div>
        </details>
      </div>
    </section>
  )
}

export default HeroSummary
