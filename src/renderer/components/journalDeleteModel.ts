/**
 * Pure two-step confirmation state for journal deletion.
 *
 * The first activation only arms one entry; the store is asked to delete only
 * after the second, explicit confirmation. Keeping this out of the component
 * makes the keyboard-accessible confirm flow testable without a DOM.
 */
export interface JournalDeleteConfirmState {
  readonly entryId: string | null
}

export const JOURNAL_DELETE_IDLE: JournalDeleteConfirmState = { entryId: null }

export function beginJournalDelete(entryId: string): JournalDeleteConfirmState {
  return { entryId }
}

export function cancelJournalDelete(): JournalDeleteConfirmState {
  return JOURNAL_DELETE_IDLE
}

export function isJournalDeleteConfirming(
  state: JournalDeleteConfirmState,
  entryId: string
): boolean {
  return state.entryId === entryId
}
