import { useId, useMemo, useState } from 'react'
import type { FormEvent, ReactElement } from 'react'

import type { Gender } from '@shared/identity'
import type { WorldSummaryView } from '@shared/worldIpc'
import type { HeroCardView, HeroesApi } from '@shared/worldManagement'

import { useI18n } from '../../i18n'
import { resolveDndApi } from '../mock/mockApi'
import {
  buildSuccessorModel,
  type SuccessorInheritanceInput
} from './successorModel'
import './SuccessorDialog.css'

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}

export interface SuccessorDialogProps {
  /** The world that will return to `active` after confirmation. */
  readonly world: WorldSummaryView
  /** The dead hero. Any other status is shown as a disabled, safe dialog. */
  readonly predecessor: HeroCardView
  /** Optional known inheritance numbers from a parent preview. */
  readonly inheritance?: SuccessorInheritanceInput
  /** Injected API for tests/stories; defaults to the preload bridge. */
  readonly api?: Pick<HeroesApi, 'createSuccessor'>
  readonly onCreated: (hero: HeroCardView) => void
  /** Cancel is a pure no-op: no hero is created or removed. */
  readonly onCancel?: () => void
  /** Allows the parent to keep the component mounted but hidden. */
  readonly open?: boolean
}

/**
 * Successor confirmation for one dead hero (W3.2).
 *
 * The dialog shows the full-transfer categories (level/XP, items/gold/loadout,
 * company, journal/knowledge, chat and recap) and collects only a name and a
 * gender. Confirmation goes through `successor:create`, which delegates the
 * transfer and world reactivation to `DeathService.confirmSuccessor`.
 *
 * The predecessor card is read-only. Repeated confirmation is blocked after a
 * success and the service itself is idempotent per predecessor. A failed call
 * keeps the typed name and allows a safe retry; cancel never writes.
 */
export function SuccessorDialog({
  world,
  predecessor,
  inheritance,
  api,
  onCreated,
  onCancel,
  open = true
}: SuccessorDialogProps): ReactElement | null {
  const { t } = useI18n()
  const titleId = useId()
  const descriptionId = useId()
  const nameId = useId()
  const nameErrorId = useId()
  const genderName = useId()
  const [name, setName] = useState('')
  const [gender, setGender] = useState<Gender | ''>('')
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')

  const heroesApi = useMemo<Pick<HeroesApi, 'createSuccessor'>>(
    () => api ?? resolveDndApi().heroes,
    [api]
  )

  const model = useMemo(
    () =>
      buildSuccessorModel(predecessor, {
        name,
        gender,
        worldStatus: world.status,
        hardcore: world.hardcore,
        ...(inheritance === undefined ? {} : { inheritance }),
        busy,
        submitted: confirmed
      }),
    [predecessor, name, gender, world.status, world.hardcore, inheritance, busy, confirmed]
  )

  if (!open) {
    return null
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!model.canConfirm || busy || confirmed) {
      return
    }
    if (
      typeof heroesApi.createSuccessor !== 'function' ||
      model.gender === ''
    ) {
      setError(t('successor.error.failed'))
      return
    }

    setBusy(true)
    setError('')
    try {
      const successor = await heroesApi.createSuccessor({
        worldId: world.id,
        predecessorHeroId: predecessor.id,
        name: model.trimmedName,
        gender: model.gender
      })
      setConfirmed(true)
      try {
        onCreated(successor)
      } catch {
        // A parent rendering error cannot roll back a persisted successor.
      }
    } catch (caught: unknown) {
      const detail = errorDetail(caught)
      setError(
        detail === ''
          ? t('successor.error.failed')
          : `${t('successor.error.failed')} ${detail}`
      )
    } finally {
      setBusy(false)
    }
  }

  const genderOptions: ReadonlyArray<{ value: Gender; key: string }> = [
    { value: 'male', key: 'successor.gender.male' },
    { value: 'female', key: 'successor.gender.female' }
  ]

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) {
        onCancel?.()
      }
    }}>
      <section
        className="successor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy}
      >
        <header className="successor-dialog__header">
          <div>
            <p className="successor-dialog__eyebrow">{t('successor.eyebrow')}</p>
            <h2 className="successor-dialog__title" id={titleId}>
              {t('successor.title')}
            </h2>
            <p className="successor-dialog__subtitle" id={descriptionId}>
              {t('successor.subtitle', { name: predecessor.name })}
            </p>
          </div>
          {onCancel === undefined ? null : (
            <button
              type="button"
              className="btn btn--sm"
              disabled={busy}
              onClick={onCancel}
            >
              {t('successor.cancel')}
            </button>
          )}
        </header>

        <div className="successor-dialog__predecessor">
          <div>
            <p className="successor-dialog__card-label">
              {t('successor.predecessor')}
            </p>
            <p className="successor-dialog__card-name">{predecessor.name}</p>
            <p className="successor-dialog__card-meta">
              {t('successor.level', { level: predecessor.level })}
              {predecessor.classes.length === 0
                ? ''
                : ` · ${predecessor.classes.map((entry) => entry.classId).join(' · ')}`}
            </p>
          </div>
          <span className="badge badge--danger">{t('successor.readOnly')}</span>
        </div>

        {model.isHardcore ? (
          <p className="successor-dialog__notice" role="alert">
            {t('successor.hardcore')}
          </p>
        ) : null}
        {model.isDead && model.worldAllowsSuccessor ? null : (
          <p className="successor-dialog__notice" role="alert">
            {t(model.disabledReasonKey ?? 'successor.error.worldUnavailable')}
          </p>
        )}

        <section className="successor-dialog__inheritance">
          <h3 className="successor-dialog__section-title">
            {t('successor.inheritance.title')}
          </h3>
          <dl className="successor-dialog__inheritance-list">
            {model.inheritanceRows.map((row) => (
              <div className="successor-dialog__inheritance-row" key={row.id}>
                <dt>{t(row.labelKey)}</dt>
                <dd>{t(row.valueKey, row.params)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <form className="successor-dialog__form" onSubmit={(event) => {
          void handleSubmit(event)
        }}>
          <div className="field">
            <label className="field__label" htmlFor={nameId}>
              {t('successor.name')}
            </label>
            <input
              id={nameId}
              className="input"
              type="text"
              value={name}
              maxLength={200}
              autoComplete="off"
              disabled={busy || confirmed}
              placeholder={t('successor.namePlaceholder')}
              aria-invalid={model.fieldErrors.name === undefined ? undefined : true}
              aria-describedby={
                model.fieldErrors.name === undefined ? undefined : nameErrorId
              }
              onChange={(event) => setName(event.target.value)}
            />
            {model.fieldErrors.name === undefined ? null : (
              <p className="field__hint field__hint--error" id={nameErrorId}>
                {t(model.fieldErrors.name)}
              </p>
            )}
          </div>

          <fieldset className="field" disabled={busy || confirmed}>
            <legend className="field__label">{t('successor.gender')}</legend>
            <div className="successor-dialog__gender-options">
              {genderOptions.map((option) => (
                <label className="successor-dialog__gender" key={option.value}>
                  <input
                    type="radio"
                    name={genderName}
                    value={option.value}
                    checked={gender === option.value}
                    onChange={() => setGender(option.value)}
                  />
                  <span>{t(option.key)}</span>
                </label>
              ))}
            </div>
            {model.fieldErrors.gender === undefined ? null : (
              <p className="field__hint field__hint--error">
                {t(model.fieldErrors.gender)}
              </p>
            )}
          </fieldset>

          {error === '' ? null : (
            <p className="successor-dialog__failure" role="alert">
              {error}
            </p>
          )}
          {confirmed ? (
            <p className="successor-dialog__success" role="status">
              {t('successor.created', { name: model.trimmedName })}
            </p>
          ) : null}

          <div className="successor-dialog__actions">
            {onCancel === undefined ? null : (
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={onCancel}
              >
                {t('successor.cancel')}
              </button>
            )}
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!model.canConfirm}
              aria-busy={busy}
            >
              {busy ? t('successor.confirming') : t('successor.confirm')}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default SuccessorDialog
