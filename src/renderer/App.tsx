import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactElement
} from 'react'
import type {
  Cell,
  CharacterBuildInput,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import type { HeroCardView } from '@shared/worldManagement'
import type { WorldSummaryView } from '@shared/worldIpc'
import type { SessionStatusView } from '@shared/sessionStatus'
import type { TestSessionState } from '@shared/testHarness'

import { useI18n } from '../i18n'
import type { TranslationParams } from '../i18n'
import CharacterBuilder from './components/CharacterBuilder'
import type { CharacterBuilderSubmitResult } from './components/CharacterBuilder'
import CharacterSheet from './components/CharacterSheet'
import { ChatPanel } from './components/ChatPanel'
import ClassBrowser from './components/ClassBrowser'
import CombatHost from './components/CombatHost'
import EquipmentPanel from './components/EquipmentPanel'
import { HeroSummary } from './components/HeroSummary'
import { JournalPanel } from './components/JournalPanel'
import Layout from './components/Layout'
import type { RailView } from './components/Layout'
import { NewGameMenu } from './components/NewGameMenu'
import { buildPresetWorldWizardDraft } from './components/newGameMenuModel'
import { PolygonCombatHost } from './components/PolygonCombatHost'
import {
  canStartPolygon,
  closePolygonFlow,
  dispatchPolygonFlow,
  hasSelectedHero,
  isLiveCombat,
  polygonHintKey,
  polygonSpellIds,
  startPolygonFlow
} from './components/polygonModel'
import { buildTopbarNewGameAction } from './components/topbarAction'
import {
  chooseNewGameMode,
  createNewGameFlow,
  describeNewGameFailure,
  isNewGameBlocked,
  newGameWorldCreated,
  submitNewWorldHero,
  type NewGameFlowState
} from './components/newGameFlow'
import SettingsPanel from './components/SettingsPanel'
import SpellPanel from './components/SpellPanel'
import { SuccessorDialog } from './components/SuccessorDialog'
import {
  closeSuccessorDialog,
  createSuccessorAutoOpenState,
  finishSuccessorCreation,
  loadSuccessorPromptTarget,
  openSuccessorFromProposal,
  syncSuccessorAutoOpen,
  type SuccessorPromptTarget
} from './components/successorAutoOpenModel'
import TradeWindow from './components/TradeWindow'
import type { TradeCommitAction, TradeQuoteAction } from './components/TradeWindow'
import TravelerNotes from './components/TravelerNotes'
import { WorldMap } from './components/WorldMap'
import { WorldWizardHardcore } from './components/WorldWizardHardcore'
import { useGame } from './hooks/useGame'
import { resolveDndApi } from './mock/mockApi'
import { useGameStore } from './store/gameStore'

type BuilderTab = 'create' | 'classes'
type SheetModal = 'notes' | 'equipment' | 'spells' | 'sheet'
type Translate = (key: string, params?: TranslationParams) => string

const NARROW_LAYOUT_QUERY = '(max-width: 1120px)'

const MODAL_COPY: Record<SheetModal, { titleKey: string; subtitleKey: string }> = {
  notes: {
    titleKey: 'notes.title',
    subtitleKey: 'app.modal.notes.subtitle'
  },
  equipment: {
    titleKey: 'equipment.title',
    subtitleKey: 'app.modal.equipment.subtitle'
  },
  spells: {
    titleKey: 'spells.title',
    subtitleKey: 'app.modal.spells.subtitle'
  },
  sheet: {
    titleKey: 'summary.fullSheet',
    subtitleKey: 'app.modal.sheet.subtitle'
  }
}

function formatSessionLabel(snapshot: GameSnapshot, t: Translate): string {
  // v3 snapshots are world/hero scoped. The session label names the world the
  // session belongs to instead of parsing a renderer-visible session string.
  if (snapshot.worldId !== undefined) {
    return t('app.sessionWorld', { world: snapshot.world.name })
  }

  const numeric = /^session-(\d+)$/.exec(snapshot.sessionId)
  if (numeric !== null && numeric[1] !== undefined) {
    return t('app.sessionLocal', { number: numeric[1] })
  }
  if (snapshot.sessionId === 'session-phase-0') {
    return t('app.phaseLocal', { number: 0 })
  }
  return t('app.sessionIdLocal', { id: snapshot.sessionId })
}

/**
 * The chat view keeps the workspace fixed and scrolls only `.chat-feed`.
 * `scrollIntoView` would programmatically scroll the hidden workspace and clip
 * the chat header, so new-game transitions reset the workspace offset instead.
 */
function resetWorkspaceScroll(): void {
  document.getElementById('workspace')?.scrollTo({ top: 0, left: 0 })
}

/** Shared `.segmented__btn` only styles `aria-pressed`; tabs need a visual state too. */
function builderTabStyle(selected: boolean): CSSProperties | undefined {
  if (!selected) return undefined
  return {
    color: 'var(--accent-strong)',
    background: 'var(--surface)',
    borderColor: 'var(--border)',
    boxShadow: 'var(--shadow-sm)'
  }
}

function modalFocusable(panel: HTMLElement): HTMLElement[] {
  return Array.from(
    panel.querySelectorAll<HTMLElement>(
      'summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    )
  ).filter(
    (element) =>
      element.getClientRects().length > 0 &&
      element.closest('[hidden]') === null &&
      element.getAttribute('aria-hidden') !== 'true'
  )
}

function D20Mark(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M12 2.5 21 7.7v8.6L12 21.5 3 16.3V7.7l9-5.2Z" strokeLinejoin="round" />
      <path d="M12 2.5v19M3 7.7l9 4.8 9-4.8" strokeLinejoin="round" />
    </svg>
  )
}

interface BootScreenProps {
  loading: boolean
  error: string | null
  onRetry: () => void
}

function BootScreen({ loading, error, onRetry }: BootScreenProps): ReactElement {
  const { t } = useI18n()
  return (
    <div className="boot">
      <div className="panel boot__card">
        <span className="boot__mark" aria-hidden="true">
          <D20Mark />
        </span>
        <p className="eyebrow">{t('app.name')}</p>
        <h1 className="boot__title">
          {error === null ? t('app.loading') : t('app.loadError')}
        </h1>
        {error === null ? (
          <p className="boot__text" role="status" aria-live="polite">
            {loading ? t('app.loadingHint') : t('app.preparing')}
          </p>
        ) : (
          <p className="boot__text" role="alert">
            {error}
          </p>
        )}
        {error !== null ? (
          <div className="boot__actions">
            <button type="button" className="btn btn--primary" onClick={onRetry}>
              {t('action.retry')}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default function App(): ReactElement {
  const { snapshot, loading, error, reload, clearError } = useGame()
  const dispatch = useGameStore((state) => state.dispatch)
  const { t } = useI18n()

  const [activeView, setActiveView] = useState<RailView>('adventure')
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia(NARROW_LAYOUT_QUERY).matches
  })
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false)
  const [combatBusy, setCombatBusy] = useState<boolean>(false)
  const [combatOpen, setCombatOpen] = useState<boolean>(false)
  const [tradeBusy, setTradeBusy] = useState<boolean>(false)
  const [polygonState, setPolygonState] = useState<TestSessionState | null>(null)
  const [polygonOpen, setPolygonOpen] = useState<boolean>(false)
  const [polygonBusy, setPolygonBusy] = useState<boolean>(false)
  const [polygonError, setPolygonError] = useState<string | null>(null)
  const [worldMapOpen, setWorldMapOpen] = useState<boolean>(false)
  const [builderOpen, setBuilderOpen] = useState<boolean>(false)
  const [builderTab, setBuilderTab] = useState<BuilderTab>('create')
  const [newGameFlow, setNewGameFlow] = useState<NewGameFlowState | null>(null)
  const [activeModal, setActiveModal] = useState<SheetModal | null>(null)
  const [successorTarget, setSuccessorTarget] = useState<SuccessorPromptTarget | null>(null)
  const [successorRequestTick, setSuccessorRequestTick] = useState<number>(0)
  const [sessionStatus, setSessionStatus] = useState<SessionStatusView | null>(null)

  const builderPanelRef = useRef<HTMLElement | null>(null)
  const builderTabRef = useRef<HTMLButtonElement | null>(null)
  const builderReturnFocusRef = useRef<HTMLElement | null>(null)
  const builderBaselineCharacterId = useRef<string | null>(null)
  const lastCombatKeyRef = useRef<string | null>(null)

  const newGamePanelRef = useRef<HTMLElement | null>(null)
  const newGameCloseRef = useRef<HTMLButtonElement | null>(null)
  const newGameReturnFocusRef = useRef<HTMLElement | null>(null)

  const modalPanelRef = useRef<HTMLElement | null>(null)
  const modalCloseRef = useRef<HTMLButtonElement | null>(null)
  const modalReturnFocusRef = useRef<HTMLElement | null>(null)

  const successorAutoOpenRef = useRef(createSuccessorAutoOpenState())
  const successorExplicitRef = useRef(false)
  const finalizeRequestedRef = useRef<Set<string>>(new Set())

  // The active world is main-owned state, not a snapshot field: an ending
  // hardcore session may boot before any hero snapshot loads. Read its status
  // once per snapshot revision and finalize the pending hardcore final once.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const api = resolveDndApi()
        const status = await api.game.sessionStatus()
        if (cancelled) return
        setSessionStatus(status)

        if (
          !status.canFinalize ||
          status.worldId === null ||
          finalizeRequestedRef.current.has(status.worldId)
        ) {
          return
        }
        finalizeRequestedRef.current.add(status.worldId)
        try {
          const finalized = await api.game.finalizeHardcore()
          if (cancelled) return
          setSessionStatus(finalized)
          await reload()
          await useGameStore.getState().reloadChat()
        } catch {
          // Main keeps the world retryable; the next boot can finalize again.
        }
      } catch {
        if (!cancelled) setSessionStatus(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reload, snapshot?.revision])

  const runIntent = useCallback(
    async (intent: GameIntent): Promise<void> => {
      setCombatBusy(true)
      try {
        await dispatch(intent)
      } finally {
        setCombatBusy(false)
      }
    },
    [dispatch]
  )

  // A finished combat keeps its result in the snapshot, but it no longer owns
  // the world/hero selection: only a live encounter blocks a new game.
  const newGameBlocked = isNewGameBlocked(snapshot?.combat ?? null)
  const polygonAvailability = {
    hasHero: snapshot !== null && hasSelectedHero(snapshot),
    combat: snapshot?.combat ?? null,
    busy: polygonBusy || combatBusy
  }
  // With a live character the topbar action is the world/hero menu, not a
  // second character in the same world.
  const topbarNewGame = buildTopbarNewGameAction(
    snapshot?.character !== null && snapshot?.character !== undefined,
    newGameBlocked
  )

  const handleCloseCombat = useCallback((): void => {
    // Returning from the result card only hides the window. The ended combat
    // and its `CombatResult` stay in the snapshot: no delete, no campaign end,
    // and an active combat is never silently replaced or hidden by history.
    setCombatOpen(false)
    clearError()
  }, [clearError])

  const handleBeginCombat = useCallback((): void => {
    void runIntent({ type: 'combat.begin' })
  }, [runIntent])

  const handleMoveCombatant = useCallback(
    (combatantId: string, to: Cell): void => {
      void runIntent({ type: 'combat.move', combatantId, to })
    },
    [runIntent]
  )

  const handleAttack = useCallback(
    (actorId: string, targetId: string): void => {
      void runIntent({ type: 'combat.attack', actorId, targetId })
    },
    [runIntent]
  )

  const handleNextTurn = useCallback((): void => {
    void runIntent({ type: 'combat.next-turn' })
  }, [runIntent])

  const handleEndCombat = useCallback((): void => {
    void runIntent({ type: 'combat.end' })
  }, [runIntent])

  // Trade is opened by the director/test harness, never by a manual CTA. The
  // window is mounted from the snapshot slice and dispatches host-owned quotes.
  const runTradeIntent = useCallback(
    async (intent: GameIntent): Promise<void> => {
      setTradeBusy(true)
      try {
        await dispatch(intent)
      } finally {
        setTradeBusy(false)
      }
    },
    [dispatch]
  )

  const handleTradeQuote = useCallback(
    (action: TradeQuoteAction): void => {
      void runTradeIntent({ type: 'trade.quote', ...action })
    },
    [runTradeIntent]
  )

  const handleTradeCommit = useCallback(
    (action: TradeCommitAction): void => {
      void runTradeIntent({ type: 'trade.commit', ...action })
    },
    [runTradeIntent]
  )

  const handleCloseTrade = useCallback((): void => {
    void runTradeIntent({ type: 'trade.close' })
  }, [runTradeIntent])

  // Polygon: a demo combat on a clone, never the game store. Every call goes
  // through `polygon:*`; `game:dispatch` is not used, so no real save/death.
  const dispatchPolygonIntent = useCallback(
    async (intent: GameIntent): Promise<void> => {
      setPolygonBusy(true)
      setPolygonError(null)
      try {
        const result = await dispatchPolygonFlow(
          resolveDndApi().polygon,
          intent,
          t('polygon.error')
        )
        // A failed dispatch keeps the previous window and snapshot visible.
        if (result.state !== null) setPolygonState(result.state)
        setPolygonError(result.error)
      } finally {
        setPolygonBusy(false)
      }
    },
    [t]
  )

  const handleOpenPolygon = useCallback((): void => {
    const availability = {
      hasHero: snapshot !== null && hasSelectedHero(snapshot),
      combat: snapshot?.combat ?? null,
      busy: polygonBusy || combatBusy
    }
    if (!canStartPolygon(availability)) return

    setPolygonBusy(true)
    setPolygonError(null)
    void (async () => {
      try {
        // The host defaults to the wolf pack; the response is already a clone.
        const result = await startPolygonFlow(
          resolveDndApi().polygon,
          t('polygon.error')
        )
        if (result.state !== null) {
          setPolygonState(result.state)
          setPolygonOpen(result.state.combat !== null)
        }
        setPolygonError(result.error)
      } finally {
        setPolygonBusy(false)
      }
    })()
  }, [combatBusy, polygonBusy, snapshot, t])

  const handleClosePolygon = useCallback((): void => {
    // Hiding is local and immediate: the previous screen is already underneath.
    setPolygonOpen(false)
    setPolygonError(null)
    setPolygonBusy(true)
    void (async () => {
      try {
        await closePolygonFlow(resolveDndApi().polygon)
      } finally {
        setPolygonState(null)
        setPolygonBusy(false)
      }
    })()
  }, [])

  const handleOpenWorldMap = useCallback((): void => {
    if (snapshot === null || !hasSelectedHero(snapshot) || isLiveCombat(snapshot.combat)) {
      return
    }
    setWorldMapOpen(true)
  }, [snapshot])

  const handleCloseWorldMap = useCallback((): void => {
    setWorldMapOpen(false)
  }, [])

  const handlePolygonBegin = useCallback((): void => {
    void dispatchPolygonIntent({ type: 'combat.begin' })
  }, [dispatchPolygonIntent])

  const handlePolygonMove = useCallback(
    (combatantId: string, to: Cell): void => {
      void dispatchPolygonIntent({ type: 'combat.move', combatantId, to })
    },
    [dispatchPolygonIntent]
  )

  const handlePolygonAttack = useCallback(
    (actorId: string, targetId: string): void => {
      void dispatchPolygonIntent({ type: 'combat.attack', actorId, targetId })
    },
    [dispatchPolygonIntent]
  )

  const handlePolygonNextTurn = useCallback((): void => {
    void dispatchPolygonIntent({ type: 'combat.next-turn' })
  }, [dispatchPolygonIntent])

  const handlePolygonEnd = useCallback((): void => {
    void dispatchPolygonIntent({ type: 'combat.end' })
  }, [dispatchPolygonIntent])

  const handlePolygonCastSpell = useCallback(
    (spellId: string, targetIds: readonly string[]): void => {
      const active = polygonState?.combat?.combatants.find(
        (combatant) => combatant.isActive
      )
      if (active === undefined) return
      void dispatchPolygonIntent({
        type: 'spell.cast',
        actorId: active.id,
        spellId,
        targetIds: [...targetIds]
      })
    },
    [dispatchPolygonIntent, polygonState]
  )

  const handleToggleRight = useCallback((): void => {
    setRightCollapsed((previous) => !previous)
  }, [])

  const handleCloseRight = useCallback((): void => {
    setRightCollapsed(true)
    window.setTimeout(() => {
      document.querySelector<HTMLButtonElement>('.topbar__toggle')?.focus()
    }, 0)
  }, [])

  const handleOpenSettings = useCallback((): void => {
    setActiveModal(null)
    setBuilderOpen(false)
    setSettingsOpen(true)
  }, [])

  const handleCloseSettings = useCallback((): void => {
    setSettingsOpen(false)
  }, [])

  const handleOpenBuilder = useCallback((): void => {
    builderReturnFocusRef.current =
      newGameReturnFocusRef.current ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    builderBaselineCharacterId.current =
      useGameStore.getState().snapshot?.character.id ?? null
    setNewGameFlow(null)
    setActiveModal(null)
    setSettingsOpen(false)
    setBuilderTab('create')
    setBuilderOpen(true)
  }, [])

  const handleOpenNewGame = useCallback((): void => {
    if (newGameBlocked) {
      return
    }
    newGameReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setActiveModal(null)
    setSettingsOpen(false)
    setBuilderOpen(false)
    setNewGameFlow(createNewGameFlow())
  }, [newGameBlocked])

  const handleCloseNewGame = useCallback((): void => {
    setNewGameFlow(null)
    const target = newGameReturnFocusRef.current
    newGameReturnFocusRef.current = null
    if (target !== null) {
      window.setTimeout(() => target.focus(), 0)
    }
  }, [])

  const handleChooseCurrentWorld = useCallback((): void => {
    setNewGameFlow(null)
    handleOpenBuilder()
  }, [handleOpenBuilder])

  const handleChooseNewWorld = useCallback((): void => {
    setNewGameFlow(chooseNewGameMode('new-world'))
  }, [])

  const handleNewGameWorldCreated = useCallback((world: WorldSummaryView): void => {
    setNewGameFlow((current) =>
      current === null ? null : newGameWorldCreated(current, world)
    )
  }, [])

  const handleStartNewGameHero = useCallback(
    async (build: CharacterBuildInput): Promise<CharacterBuilderSubmitResult> => {
      const world = newGameFlow?.world
      if (world === null || world === undefined) {
        return { ok: false, message: t('newGame.error.worldMissing') }
      }

      const result = await submitNewWorldHero({
        api: resolveDndApi(),
        reload,
        worldId: world.id,
        build,
        combat: snapshot?.combat ?? null
      })

      if (!result.ok) {
        return { ok: false, message: describeNewGameFailure(result, t) }
      }

      handleCloseNewGame()
      setActiveView('adventure')
      setRightCollapsed(window.matchMedia(NARROW_LAYOUT_QUERY).matches)
      window.setTimeout(resetWorkspaceScroll, 0)
      return { ok: true, message: t('newGame.created', { name: build.name }) }
    },
    [handleCloseNewGame, newGameFlow, reload, snapshot, t]
  )

  const handleNewGameHeroLoaded = useCallback((): void => {
    // The host already swapped the session; reload the renderer projection and
    // chat, then return focus/scroll to the adventure without a page reload.
    void reload()
    handleCloseNewGame()
    setActiveView('adventure')
    setRightCollapsed(window.matchMedia(NARROW_LAYOUT_QUERY).matches)
    window.setTimeout(resetWorkspaceScroll, 0)
  }, [handleCloseNewGame, reload])

  const handleCloseBuilder = useCallback((): void => {
    setBuilderOpen(false)
    const target = builderReturnFocusRef.current
    builderReturnFocusRef.current = null
    if (target !== null) {
      window.setTimeout(() => target.focus(), 0)
    }
  }, [])

  const handleCloseModal = useCallback((): void => {
    setActiveModal(null)
    const target = modalReturnFocusRef.current
    modalReturnFocusRef.current = null
    if (target !== null) {
      window.setTimeout(() => target.focus(), 0)
    }
  }, [])

  const handleOpenModal = useCallback((modal: SheetModal): void => {
    modalReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSettingsOpen(false)
    setBuilderOpen(false)
    setActiveModal(modal)
  }, [])

  const handleOpenNotes = useCallback((): void => {
    handleOpenModal('notes')
  }, [handleOpenModal])

  const handleOpenEquipment = useCallback((): void => {
    handleOpenModal('equipment')
  }, [handleOpenModal])

  const handleOpenSpells = useCallback((): void => {
    handleOpenModal('spells')
  }, [handleOpenModal])

  const handleOpenSheet = useCallback((): void => {
    handleOpenModal('sheet')
  }, [handleOpenModal])

  const handleBuilderBackdropMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): void => {
      if (event.target === event.currentTarget) {
        handleCloseBuilder()
      }
    },
    [handleCloseBuilder]
  )

  const handleBuilderKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>): void => {
      // SettingsPanel and CharacterBuilder both stop propagation; keep shortcuts
      // owned by the background UI inside the dialog focus scope.
      event.stopPropagation()

      if (event.key === 'Escape') {
        handleCloseBuilder()
        return
      }
      if (event.key !== 'Tab') return

      const panel = builderPanelRef.current
      if (panel === null) return

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        )
      ).filter(
        (element) =>
          !element.closest('[hidden]') &&
          element.getAttribute('aria-hidden') !== 'true'
      )
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (first === undefined || last === undefined) return

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    },
    [handleCloseBuilder]
  )

  const handleNewGameKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>): void => {
      event.stopPropagation()

      if (event.key === 'Escape') {
        event.preventDefault()
        handleCloseNewGame()
        return
      }
      if (event.key !== 'Tab') return

      const panel = newGamePanelRef.current
      if (panel === null) return

      const focusable = modalFocusable(panel)
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (first === undefined || last === undefined) return

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    },
    [handleCloseNewGame]
  )

  const handleNewGameBackdropMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): void => {
      if (event.target === event.currentTarget) {
        handleCloseNewGame()
      }
    },
    [handleCloseNewGame]
  )

  const handleModalBackdropMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>): void => {
      if (event.target === event.currentTarget) {
        handleCloseModal()
      }
    },
    [handleCloseModal]
  )

  const handleModalKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>): void => {
      // Keep Ctrl+J and other background shortcuts inside this dialog scope.
      event.stopPropagation()

      if (event.key === 'Escape') {
        event.preventDefault()
        handleCloseModal()
        return
      }
      if (event.key !== 'Tab') return

      const panel = modalPanelRef.current
      if (panel === null) return

      const focusable = modalFocusable(panel)
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (first === undefined || last === undefined) return

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    },
    [handleCloseModal]
  )

  const handleNavigate = useCallback(
    (view: RailView): void => {
      if (view === 'heroes') {
        handleOpenNotes()
        return
      }

      setActiveView(view)
    },
    [handleOpenNotes]
  )

  const handleCloseSuccessor = useCallback((): void => {
    // Cancel is a no-op in main. Locally it dismisses this hero for the session
    // so the automatic prompt does not fight the player's choice.
    successorAutoOpenRef.current = closeSuccessorDialog(
      successorAutoOpenRef.current,
      successorTarget?.predecessor.id ?? null
    )
    setSuccessorTarget(null)
  }, [successorTarget])

  const handleOpenSuccessorFromProposal = useCallback((): void => {
    if (successorTarget !== null) return
    successorExplicitRef.current = true
    setSuccessorRequestTick((value) => value + 1)
  }, [successorTarget])

  const handleSuccessorCreated = useCallback((_hero: HeroCardView): void => {
    void (async () => {
      const proposal = useGameStore.getState().proposal
      if (proposal?.kind === 'successor') {
        // The card only opened the dialog; settle it in main without creating
        // a second hero. Failure is harmless and the UI clears it locally.
        void resolveDndApi()
          .ai.directorConfirm({ proposalId: proposal.proposalId, decision: 'decline' })
          .catch(() => undefined)
      }
      const next = await finishSuccessorCreation(
        successorAutoOpenRef.current,
        async () => {
          useGameStore.setState({ proposal: null, proposalError: null })
          await useGameStore.getState().load()
        }
      )
      successorAutoOpenRef.current = next
      setSuccessorTarget(null)
      setActiveView('adventure')
    })()
  }, [])

  const currentCharacterId = snapshot?.character.id ?? null
  const successorSnapshotKey =
    snapshot === null
      ? null
      : `${snapshot.worldId ?? snapshot.world.id}:${snapshot.heroId ?? ''}:${snapshot.revision}`
  const currentCombat = snapshot?.combat ?? null
  const combatKey =
    currentCombat === null
      ? null
      : `${currentCombat.id}:${currentCombat.status === 'ended' ? 'ended' : 'live'}`

  useEffect(() => {
    // A new encounter (or its result) opens the single combat window. Closing
    // it is local UI state; the encounter itself stays in the snapshot.
    if (combatKey === null) {
      setCombatOpen(false)
    } else if (lastCombatKeyRef.current !== combatKey) {
      setCombatOpen(true)
    }
    lastCombatKeyRef.current = combatKey
  }, [combatKey])

  useEffect(() => {
    if (successorSnapshotKey === null) return undefined

    let cancelled = false
    const explicit = successorExplicitRef.current
    successorExplicitRef.current = false

    const run = async (): Promise<void> => {
      let target: SuccessorPromptTarget | null
      try {
        target = await loadSuccessorPromptTarget(resolveDndApi())
      } catch {
        // A host without the successor route (old build/test double) is silent.
        return
      }
      if (cancelled || target === null) return

      const heroId = target.predecessor.id
      const result = explicit
        ? openSuccessorFromProposal(successorAutoOpenRef.current, heroId)
        : syncSuccessorAutoOpen(successorAutoOpenRef.current, {
            heroId,
            canCreate: target.state.canCreate
          })
      successorAutoOpenRef.current = result.state
      if (!result.open) return

      setSuccessorTarget(target)
      // The death notice is written by main, not by the renderer transcript.
      void useGameStore.getState().reloadChat()
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [successorSnapshotKey, successorRequestTick])

  useEffect(() => {
    if (!builderOpen) return undefined
    const timer = window.setTimeout(() => {
      builderTabRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [builderOpen])

  useEffect(() => {
    if (newGameFlow === null) return undefined
    const timer = window.setTimeout(() => {
      newGameCloseRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [newGameFlow === null, newGameFlow?.stage])

  useEffect(() => {
    if (activeModal === null) return undefined
    const timer = window.setTimeout(() => {
      modalCloseRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [activeModal])

  useEffect(() => {
    if (activeModal !== 'sheet') return undefined
    // CharacterSheet owns its compact/full state. The "Полный лист" action
    // promises the detailed view, so activate its own full-mode segment once
    // instead of keeping a second mode flag in the shell.
    const timer = window.setTimeout(() => {
      const panel = modalPanelRef.current
      if (panel === null) return
      const modeButtons = Array.from(
        panel.querySelectorAll<HTMLButtonElement>('.sheet__toolbar .segmented__btn')
      )
      // The sheet toolbar renders compact first, full second.
      const fullButton = modeButtons[1]
      if (fullButton !== undefined && fullButton.getAttribute('aria-pressed') !== 'true') {
        fullButton.click()
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [activeModal])

  useEffect(() => {
    const media = window.matchMedia(NARROW_LAYOUT_QUERY)
    const handleChange = (event: MediaQueryListEvent): void => {
      if (!event.matches) return
      // Capture focus ownership before the rail is hidden by the state update;
      // hiding a focused subtree otherwise drops focus on <body>.
      const rail = document.getElementById('right-rail')
      const railHadFocus = rail !== null && rail.contains(document.activeElement)
      setRightCollapsed(true)
      if (railHadFocus) {
        window.setTimeout(() => {
          document.querySelector<HTMLButtonElement>('.topbar__toggle')?.focus()
        }, 0)
      }
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (!builderOpen) return
    const baseline = builderBaselineCharacterId.current
    if (baseline === null || currentCharacterId === null || currentCharacterId === baseline) {
      return
    }

    // The builder dispatches character.create itself; a new sheet id is the
    // success signal. Close the drawer, show the hero rail and return the
    // workspace to the adventure view without disturbing an ongoing combat.
    handleCloseBuilder()
    setActiveView('adventure')
    setRightCollapsed(window.matchMedia(NARROW_LAYOUT_QUERY).matches)
    window.setTimeout(resetWorkspaceScroll, 0)
  }, [builderOpen, currentCharacterId, handleCloseBuilder])

  if (snapshot === null) {
    return <BootScreen loading={loading} error={error} onRetry={() => void reload()} />
  }

  const playerCombatant =
    snapshot.combat?.combatants.find(
      (combatant) =>
        combatant.id === snapshot.character.id ||
        combatant.characterId === snapshot.character.id
    ) ?? null

  const modalCopy = activeModal === null ? null : MODAL_COPY[activeModal]
  const modalBody =
    activeModal === 'equipment' ? (
      <EquipmentPanel />
    ) : activeModal === 'spells' ? (
      <SpellPanel headingLevel={3} />
    ) : activeModal === 'sheet' ? (
      <CharacterSheet sheet={snapshot.character} combatant={playerCombatant} />
    ) : null

  // TravelerNotes owns its backdrop, focus trap, Escape handling and close
  // button; the other panels are content-only and use the shared shell below.
  const notesModal =
    activeModal === 'notes' ? <TravelerNotes onClose={handleCloseModal} /> : null

  const appModal =
    activeModal === null || activeModal === 'notes' || modalCopy === null ? null : (
      <div
        className="modal-backdrop modal-backdrop--center"
        onMouseDown={handleModalBackdropMouseDown}
      >
        <section
          className={`app-modal app-modal--${activeModal}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`app-modal-title-${activeModal}`}
          ref={modalPanelRef}
          onKeyDown={handleModalKeyDown}
        >
          <header className="app-modal__header">
            <div className="app-modal__heading">
              <h2 className="app-modal__title" id={`app-modal-title-${activeModal}`}>
                {t(modalCopy.titleKey)}
              </h2>
              <p className="app-modal__subtitle">{t(modalCopy.subtitleKey)}</p>
            </div>
            <button
              ref={modalCloseRef}
              type="button"
              className="icon-btn app-modal__close"
              aria-label={t('app.modal.close', { title: t(modalCopy.titleKey) })}
              title={t('app.closeEsc')}
              onClick={handleCloseModal}
            >
              ×
            </button>
          </header>
          <div className="app-modal__body">{modalBody}</div>
        </section>
      </div>
    )

  const rightPanel = (
    <HeroSummary
      sheet={snapshot.character}
      combatant={playerCombatant}
      onOpenNotes={handleOpenNotes}
      onOpenSpells={handleOpenSpells}
      onOpenEquipment={handleOpenEquipment}
      onOpenSheet={handleOpenSheet}
      onHide={handleCloseRight}
    />
  )

  const center = (
    <>
      {error !== null ? (
        <div className="alert alert--error" role="alert">
          <div className="alert__body">{error}</div>
          <div className="alert__actions">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                void reload()
              }}
            >
              {t('action.refresh')}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={clearError}>
              {t('action.hide')}
            </button>
          </div>
        </div>
      ) : null}

      {activeView === 'journal' ? (
        <div className="center-cell center-cell--journal" id="panel-journal">
          <JournalPanel />
        </div>
      ) : (
        <div className="center-grid">
          <div className="center-cell center-cell--chat" id="panel-chat">
            <ChatPanel
              readOnly={sessionStatus?.readOnly ?? false}
              onOpenSuccessor={handleOpenSuccessorFromProposal}
            />
          </div>
        </div>
      )}
    </>
  )

  const builderDialog =
    builderOpen ? (
      <div
        className="modal-backdrop modal-backdrop--center"
        onMouseDown={handleBuilderBackdropMouseDown}
      >
        <section
          className="builder-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="builder-dialog-title"
          ref={builderPanelRef}
          onKeyDown={handleBuilderKeyDown}
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: 'min(1080px, 100%)',
            maxHeight: '100%',
            minHeight: 0
          }}
        >
          <div
            style={{
              display: 'flex',
              flex: '0 0 auto',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--space-2)',
              marginBottom: 'var(--space-2)',
              padding: '6px 8px',
              background: 'var(--surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-md)'
            }}
          >
            <div className="segmented" role="tablist" aria-label={t('action.newCharacter')}>
              <button
                ref={builderTabRef}
                type="button"
                role="tab"
                id="builder-tab-create"
                className="segmented__btn"
                aria-selected={builderTab === 'create'}
                aria-controls="builder-panel-create"
                style={builderTabStyle(builderTab === 'create')}
                onClick={() => setBuilderTab('create')}
              >
                {t('builder.tabCreate')}
              </button>
              <button
                type="button"
                role="tab"
                id="builder-tab-classes"
                className="segmented__btn"
                aria-selected={builderTab === 'classes'}
                aria-controls="builder-panel-classes"
                style={builderTabStyle(builderTab === 'classes')}
                onClick={() => setBuilderTab('classes')}
              >
                {t('builder.tabClasses')}
              </button>
            </div>
            <h2 className="sr-only" id="builder-dialog-title">
              {t('action.newCharacter')}
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('action.closeBuilder')}
              title={t('app.closeEsc')}
              onClick={handleCloseBuilder}
            >
              ×
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              paddingRight: 2
            }}
          >
            {/* Both panels stay mounted so form state and catalog scroll survive tab switches. */}
            <div
              role="tabpanel"
              id="builder-panel-create"
              aria-labelledby="builder-tab-create"
              hidden={builderTab !== 'create'}
            >
              <CharacterBuilder />
            </div>
            <div
              role="tabpanel"
              id="builder-panel-classes"
              aria-labelledby="builder-tab-classes"
              hidden={builderTab !== 'classes'}
            >
              <ClassBrowser />
            </div>
          </div>
        </section>
      </div>
    ) : null

  const newGameDialog =
    newGameFlow === null ? null : (
      <div
        className="modal-backdrop modal-backdrop--center"
        onMouseDown={handleNewGameBackdropMouseDown}
      >
        <section
          className="new-game-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-game-dialog-title"
          ref={newGamePanelRef}
          onKeyDown={handleNewGameKeyDown}
        >
          <header className="new-game-dialog__header">
            <div>
              <p className="eyebrow">{t('newGame.eyebrow')}</p>
              <h2 className="app-modal__title" id="new-game-dialog-title">
                {newGameFlow.stage === 'choice'
                  ? t('newGame.menu.title')
                  : newGameFlow.stage === 'world'
                    ? t('newGame.worldStep.title')
                    : t('newGame.heroStep.title')}
              </h2>
              <p className="app-modal__subtitle">
                {newGameFlow.stage === 'choice'
                  ? t('newGame.menu.subtitle')
                  : newGameFlow.stage === 'world'
                    ? t('newGame.worldStep.subtitle')
                    : t('newGame.heroStep.subtitle', {
                        world: newGameFlow.world?.name ?? ''
                      })}
              </p>
            </div>
            <button
              ref={newGameCloseRef}
              type="button"
              className="icon-btn"
              aria-label={t('newGame.close')}
              title={t('app.closeEsc')}
              onClick={handleCloseNewGame}
            >
              ×
            </button>
          </header>

          <div className="new-game-dialog__body">
            {newGameFlow.stage === 'choice' ? (
              <NewGameMenu
                blocked={newGameBlocked}
                onCreateWorld={handleChooseNewWorld}
                onHeroLoaded={handleNewGameHeroLoaded}
                onSessionInvalidated={reload}
              />
            ) : newGameFlow.stage === 'world' ? (
              <WorldWizardHardcore
                initialDraft={buildPresetWorldWizardDraft()}
                onCreated={handleNewGameWorldCreated}
              />
            ) : newGameFlow.world !== null ? (
              <CharacterBuilder
                onSubmit={handleStartNewGameHero}
                submitLabel={t('newGame.createHero')}
              />
            ) : null}
          </div>
        </section>
      </div>
    )

  return (
    <Layout
      campaignName={
        snapshot.worldId === undefined ? t('app.campaignName') : snapshot.world.name
      }
      sessionLabel={formatSessionLabel(snapshot, t)}
      activeView={activeView}
      rightCollapsed={rightCollapsed}
      center={center}
      right={rightPanel}
      journalCount={snapshot.journal.length}
      worldCount={snapshot.companions.length + snapshot.npcs.length}
      gold={snapshot.character.currency.gp}
      overlays={
        <>
          {settingsOpen ? <SettingsPanel onClose={handleCloseSettings} /> : null}
          {builderDialog}
          {newGameDialog}
          {notesModal}
          {appModal}
          {successorTarget === null ? null : (
            <SuccessorDialog
              world={successorTarget.world}
              predecessor={successorTarget.predecessor}
              onCreated={handleSuccessorCreated}
              onCancel={handleCloseSuccessor}
            />
          )}
          <CombatHost
            combat={snapshot.combat}
            open={combatOpen}
            busy={combatBusy}
            error={error}
            onBegin={handleBeginCombat}
            onMove={handleMoveCombatant}
            onAttack={handleAttack}
            onNextTurn={handleNextTurn}
            onEnd={handleEndCombat}
            onClose={handleCloseCombat}
          />
          <PolygonCombatHost
            combat={polygonState?.combat ?? null}
            open={polygonOpen}
            busy={polygonBusy}
            error={polygonError}
            spells={polygonSpellIds(polygonState?.snapshot?.character)}
            onBegin={handlePolygonBegin}
            onMove={handlePolygonMove}
            onAttack={handlePolygonAttack}
            onNextTurn={handlePolygonNextTurn}
            onEnd={handlePolygonEnd}
            onCastSpell={handlePolygonCastSpell}
            onClose={handleClosePolygon}
          />
          {snapshot.trade !== null ? (
            <TradeWindow
              trade={snapshot.trade}
              inventory={snapshot.character.inventory}
              busy={tradeBusy}
              error={error}
              onQuote={handleTradeQuote}
              onCommit={handleTradeCommit}
              onClose={handleCloseTrade}
            />
          ) : null}
          <WorldMap open={worldMapOpen} onClose={handleCloseWorldMap} />
        </>
      }
      onNavigate={handleNavigate}
      onToggleRight={handleToggleRight}
      onCloseRight={handleCloseRight}
      onOpenSettings={handleOpenSettings}
      onCreateCharacter={handleOpenNewGame}
      createCharacterDisabled={newGameBlocked}
      createCharacterLabel={t(topbarNewGame.labelKey)}
      createCharacterHint={t(topbarNewGame.hintKey)}
      createCharacterAriaLabel={t(topbarNewGame.ariaLabelKey)}
      polygonVisible={polygonAvailability.hasHero}
      polygonDisabled={!canStartPolygon(polygonAvailability)}
      polygonHint={t(polygonHintKey(polygonAvailability))}
      onOpenPolygon={handleOpenPolygon}
      worldMapVisible={polygonAvailability.hasHero}
      worldMapDisabled={isLiveCombat(polygonAvailability.combat)}
      worldMapHint={t(
        isLiveCombat(polygonAvailability.combat) ? 'worldMap.disabledCombat' : 'worldMap.hint'
      )}
      onOpenWorldMap={handleOpenWorldMap}
    />
  )
}
