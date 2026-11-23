import { useId, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'

import type { CharacterBuildInput } from '@shared/contracts'
import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type { HeroCardView, HeroesApi } from '@shared/worldManagement'

import { useI18n } from '../../i18n'
import { resolveDndApi } from '../mock/mockApi'
import { CharacterBuilder } from './CharacterBuilder'
import type { CharacterBuilderSubmitResult } from './CharacterBuilder'
import {
  buildHeroCreateModel,
  isHeroCreateWorldStatus,
  toHeroCreateInput
} from './heroCreateModel'
import './HeroCreate.css'

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}

/** Parent-owned contextual slot. The component never persists it itself. */
export interface HeroCreateSlot {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
}

export interface HeroCreateProps {
  /** The world whose roster receives the new hero. */
  readonly world: WorldSummaryView
  /** Optional world choices, for example from the switcher. */
  readonly worlds?: readonly WorldSummaryView[]
  /** Controlled world selection; the parent owns routing/reload. */
  readonly onSelectWorld?: (worldId: WorldId) => void
  /** Optional slots such as "new hero" or a free roster position. */
  readonly slots?: readonly HeroCreateSlot[]
  /** Controlled slot id; defaults to the first slot. */
  readonly selectedSlotId?: string
  readonly onSelectSlot?: (slotId: string) => void
  /** Injected API for tests/stories; defaults to the preload bridge. */
  readonly api?: HeroesApi
  /** Called with the newly activated hero after create + switch. */
  readonly onCreated?: (hero: HeroCardView) => void
  /** Leaves the screen. The builder values are discarded only by the parent. */
  readonly onCancel?: () => void
}

/**
 * Hero creation for exactly one world (W3.2).
 *
 * The wrapper owns the world/slot choice and the IPC handoff. It reuses
 * `CharacterBuilder` unchanged for name, gender, species, background and class,
 * then maps the build to `HeroCreateInput`, creates a draft in main and
 * explicitly activates it with `hero:switch`.
 *
 * A failed create keeps every entered value because the builder state is not
 * reset. If creation succeeds but activation fails, the draft id is retained:
 * the next submit only repeats the switch, so a retry cannot create a duplicate
 * hero.
 */
export function HeroCreate({
  world,
  worlds,
  onSelectWorld,
  slots,
  selectedSlotId,
  onSelectSlot,
  api,
  onCreated,
  onCancel
}: HeroCreateProps): ReactElement {
  const { t } = useI18n()
  const titleId = useId()
  const [internalSlotId, setInternalSlotId] = useState(
    selectedSlotId ?? slots?.[0]?.id ?? ''
  )
  const [error, setError] = useState('')
  const [draftPending, setDraftPending] = useState(false)
  const pendingHeroId = useRef<string | null>(null)

  const slotId = selectedSlotId ?? internalSlotId
  const activeSlot =
    slots === undefined
      ? null
      : slots.find((slot) => slot.id === slotId) ?? slots[0] ?? null
  const slotDisabled = activeSlot?.disabled === true
  const worldWritable = isHeroCreateWorldStatus(world.status)

  const heroesApi = useMemo<HeroesApi>(() => api ?? resolveDndApi().heroes, [api])

  const handleSubmit = async (
    build: CharacterBuildInput
  ): Promise<CharacterBuilderSubmitResult> => {
    setError('')
    const model = buildHeroCreateModel(world.id, build, {
      worldStatus: world.status,
      slotAvailable: !slotDisabled
    })
    if (!model.canCreate) {
      const message = t(model.disabledReasonKey ?? 'heroCreate.error.failed')
      setError(message)
      return { ok: false, message }
    }

    if (
      typeof heroesApi.create !== 'function' ||
      typeof heroesApi.switch !== 'function'
    ) {
      const message = t('heroCreate.error.failed')
      setError(message)
      return { ok: false, message }
    }

    try {
      let heroId = pendingHeroId.current
      if (heroId === null) {
        const draft = await heroesApi.create({
          worldId: world.id,
          input: toHeroCreateInput(build)
        })
        heroId = draft.id
        pendingHeroId.current = heroId
        setDraftPending(true)
      }

      const active = await heroesApi.switch({ worldId: world.id, heroId })
      pendingHeroId.current = null
      setDraftPending(false)
      onCreated?.(active)
      return {
        ok: true,
        message: t('heroCreate.created', { name: active.name })
      }
    } catch (caught: unknown) {
      const detail = errorDetail(caught)
      const base =
        pendingHeroId.current === null
          ? t('heroCreate.error.failed')
          : t('heroCreate.error.switchAfterCreate')
      const message = detail === '' ? base : `${base} ${detail}`
      setError(message)
      return { ok: false, message }
    }
  }

  const worldOptions = worlds ?? []
  const showWorldSelect = worldOptions.length > 1 && onSelectWorld !== undefined
  const showSlotSelect = slots !== undefined && slots.length > 1

  return (
    <section className="hero-create" aria-labelledby={titleId}>
      <header className="hero-create__header">
        <div>
          <p className="hero-create__eyebrow">{t('heroCreate.eyebrow')}</p>
          <h1 className="hero-create__title" id={titleId}>
            {t('heroCreate.title')}
          </h1>
          <p className="hero-create__subtitle">
            {t('heroCreate.subtitle', { world: world.name })}
          </p>
        </div>
        <div className="hero-create__header-actions">
          {onCancel === undefined ? null : (
            <button type="button" className="btn btn--sm" onClick={onCancel}>
              {t('action.cancel')}
            </button>
          )}
        </div>
      </header>

      <div className="hero-create__selectors">
        {showWorldSelect ? (
          <label className="field hero-create__select">
            <span className="field__label">{t('heroCreate.worldLabel')}</span>
            <select
              className="input"
              value={world.id}
              onChange={(event) => onSelectWorld?.(event.target.value as WorldId)}
            >
              {worldOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {slots === undefined || slots.length === 0 ? (
          <p className="hero-create__slot">
            {t('heroCreate.slotLabel')}: {t('heroCreate.slot.new')}
          </p>
        ) : (
          <label className="field hero-create__select">
            <span className="field__label">{t('heroCreate.slotLabel')}</span>
            <select
              className="input"
              value={activeSlot?.id ?? ''}
              disabled={!showSlotSelect && onSelectSlot === undefined}
              onChange={(event) => {
                setInternalSlotId(event.target.value)
                onSelectSlot?.(event.target.value)
              }}
            >
              {slots.map((slot) => (
                <option key={slot.id} value={slot.id} disabled={slot.disabled}>
                  {slot.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {worldWritable ? null : (
        <p className="hero-create__notice" role="alert">
          {t('heroCreate.worldReadOnly')}
        </p>
      )}
      {slotDisabled ? (
        <p className="hero-create__notice" role="alert">
          {t('heroCreate.error.slotUnavailable')}
        </p>
      ) : null}
      {draftPending ? (
        <p className="hero-create__notice" role="status">
          {t('heroCreate.error.switchAfterCreate')}
        </p>
      ) : null}
      {error === '' ? null : (
        <p className="hero-create__failure" role="alert">
          {error}
        </p>
      )}

      <CharacterBuilder
        onSubmit={handleSubmit}
        submitLabel={t('heroCreate.submit')}
      />
    </section>
  )
}

export default HeroCreate
