import { useEffect, useMemo } from 'react'
import type { Companion, DiceRollResult, GameSnapshot, JournalEntry } from '@shared/contracts'
import type { DirectorConfirmDecision, DirectorProposalView } from '@shared/ai'
import {
  sortDiceHistoryNewestFirst,
  useGameStore,
  type ChatMessage,
  type GameStore
} from '../store/gameStore'

const EMPTY_JOURNAL: readonly JournalEntry[] = []
const EMPTY_CHAT: readonly ChatMessage[] = []
const EMPTY_COMPANIONS: readonly Companion[] = []

/**
 * Loads the snapshot once for whichever panel mounts first. A failed load is
 * not retried automatically so the UI does not spin; `clearError` re-arms it.
 */
function useEnsureGameLoaded(): void {
  const hasSnapshot = useGameStore((state) => state.snapshot !== null)
  const loading = useGameStore((state) => state.loading)
  const error = useGameStore((state) => state.error)
  const load = useGameStore((state) => state.load)

  useEffect(() => {
    if (!hasSnapshot && !loading && error === null) {
      void load()
    }
  }, [hasSnapshot, loading, error, load])
}

export interface UseGameResult {
  snapshot: GameSnapshot | null
  loading: boolean
  error: string | null
  reload: GameStore['load']
  load: GameStore['load']
  dispatch: GameStore['dispatch']
  castSpell: GameStore['castSpell']
  addJournal: GameStore['addJournal']
  toggleImportant: GameStore['toggleImportant']
  deleteJournal: GameStore['deleteJournal']
  createCharacter: GameStore['createCharacter']
  rollDice: GameStore['rollDice']
  narrate: GameStore['narrate']
  clearError: GameStore['clearError']
}

/**
 * Top-level game state hook. Components that only need one slice should use
 * the narrower hooks below; every hook here makes sure the snapshot is loaded.
 */
export function useGame(): UseGameResult {
  useEnsureGameLoaded()
  const snapshot = useGameStore((state) => state.snapshot)
  const loading = useGameStore((state) => state.loading)
  const error = useGameStore((state) => state.error)
  const load = useGameStore((state) => state.load)
  const dispatch = useGameStore((state) => state.dispatch)
  const castSpell = useGameStore((state) => state.castSpell)
  const addJournal = useGameStore((state) => state.addJournal)
  const toggleImportant = useGameStore((state) => state.toggleImportant)
  const deleteJournal = useGameStore((state) => state.deleteJournal)
  const createCharacter = useGameStore((state) => state.createCharacter)
  const rollDice = useGameStore((state) => state.rollDice)
  const narrate = useGameStore((state) => state.narrate)
  const clearError = useGameStore((state) => state.clearError)

  return {
    snapshot,
    loading,
    error,
    reload: load,
    load,
    dispatch,
    castSpell,
    addJournal,
    toggleImportant,
    deleteJournal,
    createCharacter,
    rollDice,
    narrate,
    clearError
  }
}

export interface UseDiceResult {
  lastRoll: DiceRollResult | null
  history: readonly DiceRollResult[]
  isRolling: boolean
  error: string | null
  rollDice: GameStore['rollDice']
}

export function useDice(): UseDiceResult {
  useEnsureGameLoaded()
  const lastRoll = useGameStore((state) => state.lastRoll)
  const rawHistory = useGameStore((state) => state.snapshot?.diceHistory)
  const isRolling = useGameStore((state) => state.isRolling)
  const error = useGameStore((state) => state.error)
  const rollDice = useGameStore((state) => state.rollDice)

  const history = useMemo(
    () => (rawHistory ? sortDiceHistoryNewestFirst(rawHistory) : []),
    [rawHistory]
  )

  return { lastRoll, history, isRolling, error, rollDice }
}

export interface UseJournalResult {
  entries: readonly JournalEntry[]
  loading: boolean
  error: string | null
  addJournal: GameStore['addJournal']
  toggleImportant: GameStore['toggleImportant']
  deleteJournal: GameStore['deleteJournal']
  clearError: GameStore['clearError']
}

export function useJournal(): UseJournalResult {
  useEnsureGameLoaded()
  const entries = useGameStore((state) => state.snapshot?.journal) ?? EMPTY_JOURNAL
  const loading = useGameStore((state) => state.loading)
  const error = useGameStore((state) => state.error)
  const addJournal = useGameStore((state) => state.addJournal)
  const toggleImportant = useGameStore((state) => state.toggleImportant)
  const deleteJournal = useGameStore((state) => state.deleteJournal)
  const clearError = useGameStore((state) => state.clearError)

  return {
    entries,
    loading,
    error,
    addJournal,
    toggleImportant,
    deleteJournal,
    clearError
  }
}

export interface UseChatResult {
  messages: readonly ChatMessage[]
  isNarrating: boolean
  lastNarration: string | null
  error: string | null
  usage: GameStore['usage']
  proposal: DirectorProposalView | null
  isResolvingProposal: boolean
  proposalError: string | null
  narrate: GameStore['narrate']
  resolveProposal(decision: DirectorConfirmDecision): Promise<void>
  clearError: GameStore['clearError']
}

export function useChat(): UseChatResult {
  useEnsureGameLoaded()
  const messages = useGameStore((state) => state.chat) ?? EMPTY_CHAT
  const isNarrating = useGameStore((state) => state.isNarrating)
  const lastNarration = useGameStore((state) => state.lastNarration)
  const error = useGameStore((state) => state.error)
  const usage = useGameStore((state) => state.usage)
  const proposal = useGameStore((state) => state.proposal)
  const isResolvingProposal = useGameStore((state) => state.isResolvingProposal)
  const proposalError = useGameStore((state) => state.proposalError)
  const narrate = useGameStore((state) => state.narrate)
  const resolveProposal = useGameStore((state) => state.resolveProposal)
  const clearError = useGameStore((state) => state.clearError)

  return {
    messages,
    isNarrating,
    lastNarration,
    error,
    usage,
    proposal,
    isResolvingProposal,
    proposalError,
    narrate,
    resolveProposal,
    clearError
  }
}

export interface UseCompanionsResult {
  companions: readonly Companion[]
  loading: boolean
  error: string | null
  clearError: GameStore['clearError']
}

export function useCompanions(): UseCompanionsResult {
  useEnsureGameLoaded()
  const companions = useGameStore((state) => state.snapshot?.companions) ?? EMPTY_COMPANIONS
  const loading = useGameStore((state) => state.loading)
  const error = useGameStore((state) => state.error)
  const clearError = useGameStore((state) => state.clearError)

  return { companions, loading, error, clearError }
}
