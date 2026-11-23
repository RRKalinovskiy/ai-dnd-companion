import type { Gender } from '@shared/identity'
import type { WorldStatus } from '@shared/world'
import type { HeroCardView } from '@shared/worldManagement'

import type { TranslationKey } from '../../i18n'

/**
 * Pure successor preview and validation model (Phase 7 W3.2).
 *
 * A successor exists only for a dead hero in a non-hardcore world that is
 * either playing its ending or already back in normal play after a retry. The
 * predecessor is never edited: the card summary in the dialog is read-only and
 * the dialog itself can only confirm or cancel.
 *
 * The full transfer is performed by `DeathService.confirmSuccessor`. The
 * renderer does not receive the sheet or personal records, so the summary uses
 * the optional inheritance snapshot from the caller and otherwise states that
 * the category is transferred in full.
 */

export interface SuccessorInheritanceInput {
  readonly xp?: number
  readonly itemCount?: number
  readonly goldCp?: number
  readonly loadout?: string
  readonly companyName?: string | null
  readonly companionCount?: number
  readonly journalCount?: number
  readonly knowledgeCount?: number
  readonly revealedCount?: number
  readonly chatCount?: number
  readonly recapAvailable?: boolean
}

export type SuccessorField = 'name' | 'gender'

export interface SuccessorIssue {
  readonly field: SuccessorField | 'predecessor' | 'world'
  readonly key: TranslationKey
}

export type SuccessorInheritanceRowId =
  | 'level'
  | 'xp'
  | 'items'
  | 'gold'
  | 'loadout'
  | 'company'
  | 'journal'
  | 'knowledge'
  | 'revealed'
  | 'chat'
  | 'recap'

export interface SuccessorInheritanceRow {
  readonly id: SuccessorInheritanceRowId
  readonly labelKey: TranslationKey
  readonly valueKey: TranslationKey
  readonly params?: Readonly<Record<string, string | number>>
  /** True when the row came from concrete numbers rather than a guarantee. */
  readonly known: boolean
}

export interface SuccessorModelOptions {
  readonly name: string
  readonly gender: Gender | ''
  readonly worldStatus: WorldStatus
  readonly hardcore: boolean
  readonly inheritance?: SuccessorInheritanceInput
  readonly busy?: boolean
  /** Set after a successful confirmation; a repeat is then blocked. */
  readonly submitted?: boolean
}

export interface SuccessorModel {
  readonly predecessorId: string
  readonly worldStatus: WorldStatus
  readonly isDead: boolean
  readonly isHardcore: boolean
  readonly worldAllowsSuccessor: boolean
  readonly predecessorReadOnly: boolean
  readonly name: string
  readonly trimmedName: string
  readonly gender: Gender | ''
  readonly issues: readonly SuccessorIssue[]
  readonly fieldErrors: Readonly<Partial<Record<SuccessorField, TranslationKey>>>
  readonly canConfirm: boolean
  readonly disabledReasonKey: TranslationKey | null
  readonly inheritanceRows: readonly SuccessorInheritanceRow[]
}

export function isSuccessorWorldStatus(status: WorldStatus): boolean {
  return status === 'ending' || status === 'active'
}

export function validateSuccessorName(name: string): TranslationKey | null {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    return 'successor.error.nameRequired'
  }
  if (trimmed.length > 200) {
    return 'successor.error.nameTooLong'
  }
  return null
}

export function validateSuccessorGender(gender: Gender | ''): TranslationKey | null {
  return gender === 'male' || gender === 'female'
    ? null
    : 'successor.error.genderRequired'
}

/** Splits a copper total into display coins; never negative. */
export function splitGold(goldCp: number): {
  gp: number
  sp: number
  cp: number
} {
  const total = Number.isFinite(goldCp) ? Math.max(0, Math.floor(goldCp)) : 0
  return {
    gp: Math.floor(total / 100),
    sp: Math.floor((total % 100) / 10),
    cp: total % 10
  }
}

function countRow(
  id: SuccessorInheritanceRowId,
  labelKey: TranslationKey,
  count: number | undefined
): SuccessorInheritanceRow {
  if (count === undefined || !Number.isFinite(count)) {
    return {
      id,
      labelKey,
      valueKey: 'successor.inheritance.included',
      known: false
    }
  }
  return {
    id,
    labelKey,
    valueKey: 'successor.inheritance.count',
    params: { count: Math.max(0, Math.floor(count)) },
    known: true
  }
}

/**
 * Fixed, ordered inheritance summary. Known counts are rendered as numbers;
 * anything the renderer cannot see is explicitly described as fully included,
 * which is the actual main-side guarantee of the full-transfer service.
 */
export function buildSuccessorInheritanceRows(
  predecessor: HeroCardView,
  inheritance: SuccessorInheritanceInput = {}
): SuccessorInheritanceRow[] {
  const gold = splitGold(inheritance.goldCp ?? 0)
  const companyName = inheritance.companyName ?? predecessor.company?.name ?? null
  const companionCount =
    inheritance.companionCount ?? predecessor.company?.activeCompanionCount ?? 0
  const capacity = predecessor.company?.capacity ?? 0

  const rows: SuccessorInheritanceRow[] = [
    {
      id: 'level',
      labelKey: 'successor.inheritance.level',
      valueKey: 'successor.inheritance.count',
      params: { count: predecessor.level },
      known: true
    },
    countRow('xp', 'successor.inheritance.xp', inheritance.xp),
    countRow('items', 'successor.inheritance.items', inheritance.itemCount),
    inheritance.goldCp === undefined
      ? {
          id: 'gold',
          labelKey: 'successor.inheritance.gold',
          valueKey: 'successor.inheritance.included',
          known: false
        }
      : {
          id: 'gold',
          labelKey: 'successor.inheritance.gold',
          valueKey: 'successor.inheritance.goldValue',
          params: gold,
          known: true
        },
    inheritance.loadout === undefined || inheritance.loadout.trim().length === 0
      ? {
          id: 'loadout',
          labelKey: 'successor.inheritance.loadout',
          valueKey: 'successor.inheritance.included',
          known: false
        }
      : {
          id: 'loadout',
          labelKey: 'successor.inheritance.loadout',
          valueKey: 'successor.inheritance.loadoutValue',
          params: { loadout: inheritance.loadout.trim() },
          known: true
        },
    companyName === null || companyName.trim().length === 0
      ? {
          id: 'company',
          labelKey: 'successor.inheritance.company',
          valueKey: 'successor.inheritance.companyNone',
          known: false
        }
      : {
          id: 'company',
          labelKey: 'successor.inheritance.company',
          valueKey: 'successor.inheritance.companyValue',
          params: {
            name: companyName.trim(),
            companions: companionCount,
            capacity
          },
          known: true
        },
    countRow('journal', 'successor.inheritance.journal', inheritance.journalCount),
    countRow(
      'knowledge',
      'successor.inheritance.knowledge',
      inheritance.knowledgeCount
    ),
    countRow(
      'revealed',
      'successor.inheritance.revealed',
      inheritance.revealedCount
    ),
    inheritance.chatCount === undefined
      ? {
          id: 'chat',
          labelKey: 'successor.inheritance.chat',
          valueKey: 'successor.inheritance.included',
          known: false
        }
      : {
          id: 'chat',
          labelKey: 'successor.inheritance.chat',
          valueKey:
            inheritance.chatCount > 0
              ? 'successor.inheritance.chatValue'
              : 'successor.inheritance.chatEmpty',
          params: { count: Math.max(0, Math.floor(inheritance.chatCount)) },
          known: true
        },
    inheritance.recapAvailable === undefined
      ? {
          id: 'recap',
          labelKey: 'successor.inheritance.recap',
          valueKey: 'successor.inheritance.included',
          known: false
        }
      : {
          id: 'recap',
          labelKey: 'successor.inheritance.recap',
          valueKey: inheritance.recapAvailable
            ? 'successor.inheritance.recapValue'
            : 'successor.inheritance.recapNone',
          known: true
        }
  ]

  return rows
}

/**
 * Builds the confirm state. The dialog is available only for a dead hero in a
 * non-hardcore ending/active world; a repeat after success is blocked, while a
 * failed attempt keeps the typed name and a retry enabled.
 */
export function buildSuccessorModel(
  predecessor: HeroCardView,
  options: SuccessorModelOptions
): SuccessorModel {
  const isDead = predecessor.status === 'dead'
  const isHardcore = options.hardcore
  const worldAllowsSuccessor = isSuccessorWorldStatus(options.worldStatus)
  const nameIssue = validateSuccessorName(options.name)
  const genderIssue = validateSuccessorGender(options.gender)

  const issues: SuccessorIssue[] = []
  if (!isDead) {
    issues.push({ field: 'predecessor', key: 'successor.error.notDead' })
  }
  if (isHardcore) {
    issues.push({ field: 'world', key: 'successor.hardcore' })
  }
  if (!worldAllowsSuccessor) {
    issues.push({ field: 'world', key: 'successor.error.worldUnavailable' })
  }
  if (nameIssue !== null) {
    issues.push({ field: 'name', key: nameIssue })
  }
  if (genderIssue !== null) {
    issues.push({ field: 'gender', key: genderIssue })
  }

  const fieldErrors: Partial<Record<SuccessorField, TranslationKey>> = {}
  for (const issue of issues) {
    if (issue.field === 'name' || issue.field === 'gender') {
      if (fieldErrors[issue.field] === undefined) {
        fieldErrors[issue.field] = issue.key
      }
    }
  }

  const submitted = options.submitted === true
  const busy = options.busy === true
  const canConfirm = issues.length === 0 && !busy && !submitted
  const disabledReasonKey = !canConfirm
    ? issues[0]?.key ??
      (submitted ? 'successor.error.alreadyConfirmed' : 'successor.confirming')
    : null

  return {
    predecessorId: predecessor.id,
    worldStatus: options.worldStatus,
    isDead,
    isHardcore,
    worldAllowsSuccessor,
    predecessorReadOnly: predecessor.status === 'dead' || predecessor.status === 'archived',
    name: options.name,
    trimmedName: options.name.trim(),
    gender: options.gender,
    issues,
    fieldErrors,
    canConfirm,
    disabledReasonKey,
    inheritanceRows: buildSuccessorInheritanceRows(
      predecessor,
      options.inheritance ?? {}
    )
  }
}
