import { create } from 'zustand'
import type {
  AiUsage,
  CharacterBuildInput,
  DiceRollRequest,
  DiceRollResult,
  GameIntent,
  GameSnapshot,
  JournalEntryInput
} from '@shared/contracts'
import type {
  DirectorConfirmDecision,
  DirectorProposalView,
  DirectorTurnResponse
} from '@shared/ai'
import type { DndApi } from '@shared/ipc'
import type { ChatAppendRequest } from '@shared/chat'
import type { ChatMessage as HostChatMessage, ChatRole } from '@shared/world'
import { createMockApi } from '../mock/mockApi'
import { translateActive } from '../../i18n'

/**
 * UI-side chat transcript. Messages are optimistic: they appear locally first
 * and are then persisted through `window.dnd.chat` with the same stable id.
 * `seq` is present only for messages the host has stored.
 */
export type { ChatRole }

export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
  createdAt: string
  addressed: string[]
  suggestions: string[]
  /** Host sequence; absent for local-only notices and in-flight messages. */
  seq?: number
}

export interface GameStoreState {
  snapshot: GameSnapshot | null
  loading: boolean
  error: string | null
  chat: ChatMessage[]
  lastNarration: string | null
  isNarrating: boolean
  lastRoll: DiceRollResult | null
  isRolling: boolean
  usage: AiUsage
  /** Pending combat/trade card proposed by the AI director. */
  proposal: DirectorProposalView | null
  isResolvingProposal: boolean
  proposalError: string | null
}

export interface GameStoreActions {
  load(): Promise<void>
  dispatch(intent: GameIntent): Promise<GameSnapshot | null>
  castSpell(
    actorId: string,
    spellId: string,
    targetIds: string[],
    slotLevel?: number
  ): Promise<boolean>
  addJournal(input: JournalEntryInput): Promise<boolean>
  toggleImportant(id: string): Promise<boolean>
  deleteJournal(id: string): Promise<boolean>
  createCharacter(build: CharacterBuildInput): Promise<boolean>
  rollDice(request: DiceRollRequest): Promise<DiceRollResult | null>
  narrate(playerIntent: string): Promise<void>
  /** Replaces the transcript with the active world's latest history. */
  reloadChat(): Promise<void>
  /** Appends locally, then persists with the same stable id. */
  appendChat(
    role: ChatRole,
    text: string,
    options?: ChatAppendOptions
  ): Promise<ChatMessage | null>
  resolveProposal(decision: DirectorConfirmDecision): Promise<void>
  clearError(): void
}

export interface ChatAppendOptions {
  /** Caller-owned idempotency key; a fresh id is generated when omitted. */
  id?: string
  createdAt?: string
  addressed?: readonly string[] | null
  suggestions?: readonly string[] | null
}

export type GameStore = GameStoreState & GameStoreActions

/** Newest first. ISO timestamps compare lexicographically. */
export function sortDiceHistoryNewestFirst(
  history: readonly DiceRollResult[]
): DiceRollResult[] {
  return [...history].reverse().sort((a, b) => b.timestamp.localeCompare(a.timestamp))
}

let mockApi: DndApi | null = null

function getApi(): DndApi {
  // In Electron the preload bridge is authoritative. In browser dev the mock
  // plays the host. The renderer never receives or stores the API key.
  if (typeof window !== 'undefined' && window.dnd) {
    return window.dnd
  }
  if (!mockApi) {
    mockApi = createMockApi()
  }
  const api: DndApi | null = mockApi
  if (api === null) {
    throw new Error(translateActive('store.mockNotReady'))
  }
  return api
}

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error
  }
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { message?: unknown }
    if (typeof candidate.message === 'string' && candidate.message.trim().length > 0) {
      return candidate.message
    }
  }
  return fallback
}

let idCounter = 0

function createMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  idCounter += 1
  return `chat-${Date.now()}-${idCounter}`
}

function cleanList(values: readonly string[] | null | undefined): string[] {
  return (values ?? [])
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value.length > 0)
}

/** Matches the main default; older history is available through `chat.page`. */
const CHAT_LOAD_LIMIT = 200

function toUiChatMessage(message: HostChatMessage): ChatMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    createdAt: message.createdAt,
    addressed: [...message.addressed],
    suggestions: [...message.suggestions],
    seq: message.seq
  }
}

function toChatAppendRequest(message: ChatMessage): ChatAppendRequest {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    ...(message.addressed.length > 0 ? { addressed: message.addressed } : {}),
    ...(message.suggestions.length > 0 ? { suggestions: message.suggestions } : {})
  }
}

/** Adds a local message, or replaces an existing row with the same id. */
function upsertChatMessage(
  messages: readonly ChatMessage[],
  message: ChatMessage
): ChatMessage[] {
  const index = messages.findIndex((existing) => existing.id === message.id)
  if (index === -1) {
    return [...messages, message]
  }

  const next = [...messages]
  next[index] = message
  return next
}

/**
 * Applies a stored row without duplicating an optimistic message. The local
 * timestamp is kept so persistence does not make the bubble jump in the feed.
 */
function mergeStoredChatMessage(
  messages: readonly ChatMessage[],
  stored: ChatMessage
): ChatMessage[] {
  const index = messages.findIndex((existing) => existing.id === stored.id)
  if (index === -1) {
    return [...messages, stored]
  }

  const local = messages[index]
  if (local === undefined) {
    return [...messages, stored]
  }

  const next = [...messages]
  next[index] = { ...local, ...stored, createdAt: local.createdAt }
  return next
}

function sortChatMessages(messages: readonly ChatMessage[]): ChatMessage[] {
  return [...messages].sort((left, right) => {
    if (left.seq !== undefined && right.seq !== undefined) {
      return left.seq - right.seq
    }
    return left.createdAt.localeCompare(right.createdAt)
  })
}

function createSystemNotice(text: string): ChatMessage {
  return {
    id: createMessageId(),
    role: 'system',
    text: text.trim(),
    createdAt: new Date().toISOString(),
    addressed: [],
    suggestions: []
  }
}

export const useGameStore = create<GameStore>((set, get) => {
  /**
   * Local revision lets a late `chat:load` response merge instead of wiping a
   * message the player sent while the history was in flight. A load token
   * makes the newest request win (W3.1 world switch).
   */
  let chatRevision = 0
  let chatLoadToken = 0

  const appendLocalChat = (message: ChatMessage): void => {
    chatRevision += 1
    set((state) => ({ chat: upsertChatMessage(state.chat, message) }))
  }

  const persistChatMessage = async (message: ChatMessage): Promise<void> => {
    try {
      const stored = await getApi().chat.append(toChatAppendRequest(message))
      set((state) => ({
        chat: mergeStoredChatMessage(state.chat, toUiChatMessage(stored))
      }))
    } catch (error) {
      // The optimistic bubble stays; only a system notice is added. This
      // notice is local-only, so a broken storage cannot loop forever.
      const reason = toErrorMessage(error, translateActive('store.messageNotSaved'))
      const notice = createSystemNotice(translateActive('store.messageNotSavedWithReason', { reason }))
      set((state) => ({
        chat: upsertChatMessage(state.chat, notice),
        error: reason
      }))
    }
  }

  return {
    snapshot: null,
    loading: false,
    error: null,
    chat: [],
    lastNarration: null,
    isNarrating: false,
    lastRoll: null,
    isRolling: false,
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    proposal: null,
    isResolvingProposal: false,
    proposalError: null,

    load: async () => {
      if (get().loading) return
      set({ loading: true, error: null })
      try {
        const snapshot = await getApi().game.getSnapshot()
        set({ snapshot })
        // Boot hydration is a replace: the persisted transcript is the source
        // of truth, and an empty database produces an empty chat.
        await get().reloadChat()
        set({ loading: false })
      } catch (error) {
        set({
          loading: false,
          error: toErrorMessage(error, translateActive('store.loadFailed'))
        })
      }
    },

    dispatch: async (intent) => {
      try {
        const snapshot = await getApi().game.dispatch(intent)
        set({ snapshot, error: null })
        return snapshot
      } catch (error) {
        set({ error: toErrorMessage(error, translateActive('store.hostRejected')) })
        return null
      }
    },

  castSpell: async (actorId, spellId, targetIds, slotLevel) => {
    const intent: GameIntent =
      slotLevel === undefined
        ? { type: 'spell.cast', actorId, spellId, targetIds }
        : { type: 'spell.cast', actorId, spellId, targetIds, slotLevel }
    const snapshot = await get().dispatch(intent)
    return snapshot !== null
  },

  addJournal: async (input) => {
    const snapshot = await get().dispatch({ type: 'journal.add', entry: input })
    return snapshot !== null
  },

  toggleImportant: async (id) => {
    const snapshot = await get().dispatch({
      type: 'journal.toggle-important',
      id
    })
    return snapshot !== null
  },

  deleteJournal: async (id) => {
    const snapshot = await get().dispatch({ type: 'journal.delete', id })
    return snapshot !== null
  },

  createCharacter: async (build) => {
    const snapshot = await get().dispatch({ type: 'character.create', build })
    return snapshot !== null
  },

  rollDice: async (request) => {
    if (get().isRolling) return null
    const knownIds = new Set((get().snapshot?.diceHistory ?? []).map((roll) => roll.id))
    set({ isRolling: true, error: null })
    try {
      const snapshot = await get().dispatch({ type: 'dice.roll', request })
      if (!snapshot) return null

      const fresh = snapshot.diceHistory.filter((roll) => !knownIds.has(roll.id))
      const result =
        sortDiceHistoryNewestFirst(fresh.length > 0 ? fresh : snapshot.diceHistory)[0] ?? null

      if (!result) {
        set({ error: translateActive('store.rollMissing') })
        return null
      }

      set({ lastRoll: result })
      return result
    } finally {
      set({ isRolling: false })
    }
  },

  narrate: async (playerIntent) => {
    const intent = playerIntent.trim()
    if (intent.length === 0 || get().isNarrating) return

    set({ isNarrating: true, error: null })
    // Local first, then the stable-id IPC write. A storage failure keeps the
    // optimistic player bubble and adds a system notice.
    await get().appendChat('player', intent)

    let response: DirectorTurnResponse
    try {
      // The renderer sends only the player's intent. Main owns scene, party,
      // facts, allowlist, policy and the whole director pipeline (freeze §3.4).
      response = await getApi().ai.directorTurn({ playerIntent: intent })
    } catch (error) {
      const message = toErrorMessage(
        error,
        translateActive('store.aiNoReply')
      )
      set({ isNarrating: false, error: message })
      await get().appendChat('system', message)
      return
    }

    const narration = typeof response.narration === 'string' ? response.narration.trim() : ''
    if (narration.length === 0) {
      const message = translateActive('store.aiEmpty')
      set({ isNarrating: false, error: message })
      await get().appendChat('system', message)
      return
    }

    const usage = response.usage
    set((state) => ({
      lastNarration: narration,
      isNarrating: false,
      proposal: response.proposal ?? null,
      proposalError: null,
      usage: {
        inputTokens: state.usage.inputTokens + (usage?.inputTokens ?? 0),
        outputTokens: state.usage.outputTokens + (usage?.outputTokens ?? 0),
        costUsd: state.usage.costUsd + (usage?.costUsd ?? 0)
      }
    }))

    await get().appendChat('assistant', narration, {
      addressed: response.addressed,
      suggestions: response.suggestions
    })
  },

  reloadChat: async () => {
    const token = ++chatLoadToken
    const revisionAtRequest = chatRevision

    try {
      const messages = await getApi().chat.load({ limit: CHAT_LOAD_LIMIT })
      if (token !== chatLoadToken) return

      const hydrated = sortChatMessages(messages.map(toUiChatMessage))
      if (chatRevision === revisionAtRequest) {
        // Boot and world-switch hydration replace the transcript; an empty
        // database yields an empty chat rather than stale in-memory rows.
        set({ chat: hydrated })
        return
      }

      // A message was sent while history was loading. Keep the persisted
      // history and append only the optimistic rows the host has not stored.
      set((state) => {
        const persistedIds = new Set(hydrated.map((message) => message.id))
        const localOnly = state.chat.filter(
          (message) => message.seq === undefined && !persistedIds.has(message.id)
        )
        return { chat: sortChatMessages([...hydrated, ...localOnly]) }
      })
    } catch (error) {
      if (token !== chatLoadToken) return
      // Never replace an existing transcript with an empty one on failure.
      set({ error: toErrorMessage(error, translateActive('store.chatLoadFailed')) })
    }
  },

  appendChat: async (role, text, options = {}) => {
    const normalized = text.trim()
    if (normalized.length === 0) return null

    const message: ChatMessage = {
      id: options.id ?? createMessageId(),
      role,
      text: normalized,
      createdAt: options.createdAt ?? new Date().toISOString(),
      addressed: cleanList(options.addressed),
      suggestions: cleanList(options.suggestions)
    }

    appendLocalChat(message)
    await persistChatMessage(message)
    return message
  },

  resolveProposal: async (decision) => {
    const proposal = get().proposal
    if (proposal === null || get().isResolvingProposal) return

    set({ isResolvingProposal: true, proposalError: null })

    try {
      const result = await getApi().ai.directorConfirm({
        proposalId: proposal.proposalId,
        decision
      })

      if (!result.ok) {
        const terminal = result.status === 'stale' || result.status === 'unknown'
        set({
          isResolvingProposal: false,
          proposalError: result.message ?? translateActive('store.proposalReplyFailed'),
          ...(terminal ? { proposal: null } : {})
        })
        return
      }

      if (decision === 'confirm') {
        // The host applied the encounter or trade open through GameService;
        // refresh the authoritative snapshot so the combat setup or open shop
        // becomes visible in the same render.
        set({ proposal: null, proposalError: null })
        const snapshot = await getApi().game.getSnapshot()
        set({ snapshot, isResolvingProposal: false })
        return
      }

      set({ proposal: null, proposalError: null, isResolvingProposal: false })
    } catch (error) {
      set({
        isResolvingProposal: false,
        proposalError: toErrorMessage(error, translateActive('store.proposalReplyError'))
      })
    }
  },

    clearError: () => set({ error: null })
  }
})
