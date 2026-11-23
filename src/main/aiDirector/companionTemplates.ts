import type { Companion } from '@shared/contracts'
import { npcs } from '@content/npcs'
import { lifeCleric, thiefRogue } from '@content/companions'

/**
 * Main-owned companion template registry (Phase 7 W5.2).
 *
 * The model may only name one of these `templateId` values. Every other field
 * — name, role, sheet link and profile — is authored here and copied by main.
 * `sheetId` points at the authored `CharacterSheet` in `@content/companions`;
 * the sheet itself never travels through the AI envelope.
 */

export interface CompanionTemplate {
  /** Stable authored id exposed to the AI allowlist. */
  templateId: string
  /** Main-owned display name; never accepted from the model. */
  name: string
  /** Main-owned role used by the card and the company UI. */
  role: string
  /** Authored sheet id in `@content/companions.ts`. */
  sheetId: string
  /** Authored profile copied into the durable companion record. */
  profile: Record<string, unknown>
}

const AUTHORED_ROLES: Readonly<Record<string, string>> = {
  'comp-dorna': 'жрица',
  'comp-kai': 'вор'
}

function templateOf(companion: Companion): CompanionTemplate {
  const sheetId = companion.sheet.id
  return {
    templateId: sheetId,
    name: companion.sheet.name,
    role: AUTHORED_ROLES[sheetId] ?? 'спутник',
    sheetId,
    profile: { ...companion.profile } as Record<string, unknown>
  }
}

export const companionTemplates: readonly CompanionTemplate[] = [
  templateOf(lifeCleric),
  templateOf(thiefRogue)
]

/** Public-card fields only; the profile and sheet stay in main. */
export function directorCompanionTemplateAllowlist(): Array<{
  id: string
  name: string
  role: string
}> {
  return companionTemplates.map((template) => ({
    id: template.templateId,
    name: template.name,
    role: template.role
  }))
}

/** Authored NPC cards that `companion.add.npcId` may reference. */
export const directorNpcIds: readonly string[] = npcs.map((npc) => npc.id)

export function findCompanionTemplate(
  templateId: string
): CompanionTemplate | undefined {
  return companionTemplates.find((template) => template.templateId === templateId)
}

/**
 * Main-owned `CompanyService` input. The model never supplies any of these
 * values: only `templateId`, optional `npcId` and a reason reach this point.
 */
export interface CompanionAddRecordInput {
  templateId: string
  name: string
  source: 'ai'
  status: 'active'
  profile: Record<string, unknown>
}

export function buildCompanionAddInput(
  template: CompanionTemplate
): CompanionAddRecordInput {
  return {
    templateId: template.templateId,
    name: template.name,
    source: 'ai',
    status: 'active',
    profile: { ...template.profile }
  }
}
