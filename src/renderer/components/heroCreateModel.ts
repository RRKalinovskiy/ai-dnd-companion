import type { CharacterBuildInput } from '@shared/contracts'
import type { HeroGenderInput } from '@shared/identity'
import type {
  HeroClassLevel,
  HeroCreateInput,
  WorldId,
  WorldStatus
} from '@shared/world'

import type { TranslationKey } from '../../i18n'

/**
 * Pure form model for hero creation (Phase 7 W3.2).
 *
 * The builder already validates the character rules (abilities, skills,
 * equipment, spells); this model owns the world/hero handoff: a creatable
 * world, a name, a mandatory gender and a class. It does not mutate the build,
 * never invents a sheet, and maps the builder result to the strict
 * `HeroCreateInput` that main accepts.
 */

export type HeroCreateField =
  | 'world'
  | 'slot'
  | 'name'
  | 'gender'
  | 'species'
  | 'background'
  | 'class'
  | 'level'

export interface HeroCreateIssue {
  readonly field: HeroCreateField
  readonly key: TranslationKey
}

export interface HeroCreateSummary {
  readonly name: string
  readonly gender: HeroGenderInput | null
  readonly species: string
  readonly background: string
  readonly classLine: string
  readonly level: number
}

export interface HeroCreateModel {
  readonly worldId: WorldId | null
  readonly worldStatus: WorldStatus | null
  readonly worldSelectable: boolean
  readonly canCreate: boolean
  readonly issues: readonly HeroCreateIssue[]
  readonly fieldErrors: Readonly<Partial<Record<HeroCreateField, TranslationKey>>>
  readonly disabledReasonKey: TranslationKey | null
  readonly summary: HeroCreateSummary
}

export interface HeroCreateModelOptions {
  readonly worldStatus?: WorldStatus | null
  readonly busy?: boolean
  /** A parent-owned slot may disable creation without changing the build. */
  readonly slotAvailable?: boolean
}

/** `setup` and `active` are writable; ending/ended/archived/deleted are not. */
export function isHeroCreateWorldStatus(status: WorldStatus | null | undefined): boolean {
  return status === 'setup' || status === 'active'
}

function isConcreteGender(value: unknown): value is HeroGenderInput {
  return value === 'male' || value === 'female'
}

function classLine(build: CharacterBuildInput | null): string {
  if (build === null || build.classes.length === 0) {
    return ''
  }
  return build.classes
    .map((entry) => {
      const label = entry.classId
        .split('-')
        .filter((part) => part.length > 0)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ')
      const name = label.length > 0 ? label : entry.classId
      return `${name} ${entry.level}`
    })
    .join(' · ')
}

/**
 * Validates the builder projection. A missing build is valid to call (the
 * screen is still empty), but every field is reported so the UI can disable
 * submission consistently.
 */
export function validateHeroCreateBuild(
  build: CharacterBuildInput | null
): HeroCreateIssue[] {
  const issues: HeroCreateIssue[] = []

  const name = build?.name.trim() ?? ''
  if (name.length === 0) {
    issues.push({ field: 'name', key: 'heroCreate.error.nameRequired' })
  } else if (name.length > 200) {
    issues.push({ field: 'name', key: 'heroCreate.error.nameTooLong' })
  }

  if (!isConcreteGender(build?.gender)) {
    issues.push({ field: 'gender', key: 'heroCreate.error.genderRequired' })
  }

  const species = build?.species.trim() ?? ''
  if (species.length === 0) {
    issues.push({ field: 'species', key: 'heroCreate.error.speciesRequired' })
  }

  const background = build?.background.trim() ?? ''
  if (background.length === 0) {
    issues.push({ field: 'background', key: 'heroCreate.error.backgroundRequired' })
  }

  const classes = build?.classes ?? []
  if (classes.length === 0) {
    issues.push({ field: 'class', key: 'heroCreate.error.classRequired' })
  } else {
    const seen = new Set<string>()
    for (const entry of classes) {
      const classId = entry.classId.trim()
      if (classId.length === 0) {
        issues.push({ field: 'class', key: 'heroCreate.error.classRequired' })
        break
      }
      if (seen.has(classId)) {
        issues.push({ field: 'class', key: 'heroCreate.error.classDuplicate' })
        break
      }
      seen.add(classId)
      if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > 20) {
        issues.push({ field: 'level', key: 'heroCreate.error.levelRange' })
        break
      }
    }
  }

  return issues
}

/** Maps the validated builder result to the strict main-owned create input. */
export function toHeroCreateInput(build: CharacterBuildInput): HeroCreateInput {
  const classes: HeroClassLevel[] = build.classes.map((entry) => ({
    classId: entry.classId.trim(),
    level: entry.level,
    ...(entry.subclassId === undefined || entry.subclassId.trim().length === 0
      ? {}
      : { subclassId: entry.subclassId.trim() })
  }))

  return {
    name: build.name.trim(),
    gender: build.gender,
    species: build.species.trim(),
    background: build.background.trim(),
    classes,
    bio: ''
  }
}

function firstIssueKeys(
  issues: readonly HeroCreateIssue[]
): Partial<Record<HeroCreateField, TranslationKey>> {
  const fieldErrors: Partial<Record<HeroCreateField, TranslationKey>> = {}
  for (const issue of issues) {
    if (fieldErrors[issue.field] === undefined) {
      fieldErrors[issue.field] = issue.key
    }
  }
  return fieldErrors
}

/**
 * Builds the submit state. A missing/foreign world, an unwritable world status,
 * a disabled slot or a busy host disables creation; the first reason is exposed
 * as a translation key so the component never hardcodes Russian UI text.
 */
export function buildHeroCreateModel(
  worldId: WorldId | null,
  build: CharacterBuildInput | null,
  options: HeroCreateModelOptions = {}
): HeroCreateModel {
  const worldStatus = options.worldStatus ?? null
  const worldSelectable = worldId !== null && isHeroCreateWorldStatus(worldStatus)
  const slotAvailable = options.slotAvailable !== false
  const busy = options.busy === true

  const issues: HeroCreateIssue[] = []
  if (!worldSelectable) {
    issues.push({ field: 'world', key: 'heroCreate.error.worldUnavailable' })
  }
  if (!slotAvailable) {
    issues.push({ field: 'slot', key: 'heroCreate.error.slotUnavailable' })
  }
  issues.push(...validateHeroCreateBuild(build))

  const canCreate = issues.length === 0 && !busy
  const disabledReasonKey = !canCreate
    ? issues[0]?.key ?? 'heroCreate.creating'
    : null

  const summary: HeroCreateSummary = {
    name: build?.name.trim() ?? '',
    gender: isConcreteGender(build?.gender) ? (build?.gender ?? null) : null,
    species: build?.species.trim() ?? '',
    background: build?.background.trim() ?? '',
    classLine: classLine(build),
    level: build?.classes[0]?.level ?? 0
  }

  return {
    worldId,
    worldStatus,
    worldSelectable,
    canCreate,
    issues,
    fieldErrors: firstIssueKeys(issues),
    disabledReasonKey,
    summary
  }
}
