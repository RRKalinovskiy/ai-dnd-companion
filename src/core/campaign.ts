import {
  CampaignStateSchema,
  type CampaignMilestone,
  type CampaignStage,
  type CampaignState
} from '@shared/world'

/**
 * Pure campaign-state transitions (freeze §3.2).
 *
 * The only revision is `GameSnapshot.revision`; this module never invents a
 * second one. It also never touches AI, combat, storage, the clock or the
 * renderer. Callers pass `completedAt` when they want a timestamp recorded.
 */

export const CAMPAIGN_STAGE_ORDER = [
  'prologue',
  'act-1',
  'act-2',
  'act-3',
  'finale',
  'ended'
] as const satisfies readonly CampaignStage[]

export type CampaignTransitionErrorCode =
  | 'invalid-state'
  | 'campaign-not-active'
  | 'stage-terminal'
  | 'stage-skipped'
  | 'stage-backwards'
  | 'unknown-milestone'
  | 'milestone-terminal'

export class CampaignTransitionError extends Error {
  readonly code: CampaignTransitionErrorCode

  constructor(code: CampaignTransitionErrorCode, message: string) {
    super(message)
    this.name = 'CampaignTransitionError'
    this.code = code
  }
}

function firstIssue(error: { issues: Array<{ path: Array<string | number>; message: string }> }): string {
  const issue = error.issues[0]
  if (issue === undefined) {
    return '<root>'
  }
  return issue.path.length > 0 ? issue.path.join('.') : '<root>'
}

function parseState(state: CampaignState): CampaignState {
  const parsed = CampaignStateSchema.safeParse(state)
  if (!parsed.success) {
    throw new CampaignTransitionError(
      'invalid-state',
      `Campaign state is invalid at ${firstIssue(parsed.error)}.`
    )
  }
  return parsed.data
}

export function campaignStageIndex(stage: CampaignStage): number {
  return CAMPAIGN_STAGE_ORDER.indexOf(stage)
}

export function nextCampaignStage(stage: CampaignStage): CampaignStage | null {
  const index = campaignStageIndex(stage)
  return index >= 0 && index < CAMPAIGN_STAGE_ORDER.length - 1
    ? (CAMPAIGN_STAGE_ORDER[index + 1] ?? null)
    : null
}

function assertCampaignMutable(state: CampaignState): void {
  if (state.status !== 'setup' && state.status !== 'active') {
    throw new CampaignTransitionError(
      'campaign-not-active',
      'Campaign stage and milestones can only change while status is setup or active.'
    )
  }
}

/**
 * Advances exactly one stage. Skipping acts, moving backwards and leaving the
 * terminal `ended` stage are rejected instead of silently normalised.
 */
export function advanceCampaignStage(
  state: CampaignState,
  target?: CampaignStage
): CampaignState {
  const current = parseState(state)
  assertCampaignMutable(current)

  if (current.stage === 'ended') {
    throw new CampaignTransitionError('stage-terminal', 'Campaign stage is already ended.')
  }

  const next = nextCampaignStage(current.stage)
  if (next === null) {
    throw new CampaignTransitionError('stage-terminal', 'Campaign has no further stage.')
  }

  const destination = target ?? next
  const currentIndex = campaignStageIndex(current.stage)
  const destinationIndex = campaignStageIndex(destination)

  if (destinationIndex < 0) {
    throw new CampaignTransitionError('stage-skipped', 'Unknown campaign stage.')
  }
  if (destinationIndex <= currentIndex) {
    throw new CampaignTransitionError(
      'stage-backwards',
      'Campaign stage can only move forward.'
    )
  }
  if (destinationIndex !== currentIndex + 1) {
    throw new CampaignTransitionError('stage-skipped', 'Campaign acts cannot be skipped.')
  }

  return { ...current, stage: destination }
}

/**
 * Completes, fails or skips a milestone. Only a `pending` milestone can move;
 * repeating the same terminal status is idempotent, going back or switching
 * between terminal statuses is rejected.
 */
export function setCampaignMilestoneStatus(
  state: CampaignState,
  milestoneId: string,
  status: Exclude<CampaignMilestone['status'], 'pending'>,
  completedAt?: string
): CampaignState {
  const current = parseState(state)
  assertCampaignMutable(current)

  const milestone = current.milestones.find((candidate) => candidate.id === milestoneId)
  if (milestone === undefined) {
    throw new CampaignTransitionError(
      'unknown-milestone',
      `Campaign milestone "${milestoneId}" does not exist.`
    )
  }

  if (milestone.status === status) {
    return current
  }
  if (milestone.status !== 'pending') {
    throw new CampaignTransitionError(
      'milestone-terminal',
      `Campaign milestone "${milestoneId}" is already ${milestone.status}.`
    )
  }

  const updated: CampaignMilestone = { ...milestone, status }
  delete updated.completedAt
  if (completedAt !== undefined) {
    updated.completedAt = completedAt
  }

  return {
    ...current,
    milestones: current.milestones.map((candidate) =>
      candidate.id === milestoneId ? updated : candidate
    )
  }
}

/** Marks a milestone `done`; the storage/main layer supplies `completedAt`. */
export function completeCampaignMilestone(
  state: CampaignState,
  milestoneId: string,
  completedAt?: string
): CampaignState {
  return setCampaignMilestoneStatus(state, milestoneId, 'done', completedAt)
}

/** Strict campaign-state parse used by services and tests. */
export function validateCampaignState(value: unknown): CampaignState {
  const parsed = CampaignStateSchema.safeParse(value)
  if (!parsed.success) {
    throw new CampaignTransitionError(
      'invalid-state',
      `Campaign state is invalid at ${firstIssue(parsed.error)}.`
    )
  }
  return parsed.data
}
