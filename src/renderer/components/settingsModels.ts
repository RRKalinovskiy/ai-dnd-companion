import type {
  AiModelInfo,
  AiModelListErrorCode
} from '@shared/models'
import { normalizeAiModels } from '@shared/models'

/**
 * Pure presentation model for the model picker in the AI settings.
 *
 * The saved model is always the source of truth. A remote catalogue only
 * offers shortcuts: when the list is missing, unsupported or does not contain
 * the saved model, the picker falls back to manual text input and the current
 * value is kept instead of being silently replaced.
 */

export type ModelPickerMode = 'list' | 'manual'

/** Select value that switches the picker to the manual text field. */
export const MANUAL_MODEL_OPTION = '__manual__'

export type ModelListStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface ModelListState {
  readonly status: ModelListStatus
  readonly models: readonly AiModelInfo[]
  readonly errorCode: AiModelListErrorCode | null
}

export const INITIAL_MODEL_LIST_STATE: ModelListState = {
  status: 'idle',
  models: [],
  errorCode: null
}

export type ModelListEvent =
  | { readonly type: 'refresh-start' }
  | { readonly type: 'refresh-success'; readonly models: readonly AiModelInfo[] }
  | { readonly type: 'refresh-failure'; readonly code: AiModelListErrorCode }

export function reduceModelList(
  state: ModelListState,
  event: ModelListEvent
): ModelListState {
  switch (event.type) {
    case 'refresh-start':
      // Keep the previous list visible while a refresh is in flight.
      return { status: 'loading', models: state.models, errorCode: null }
    case 'refresh-success':
      return {
        status: 'ready',
        models: normalizeAiModels(event.models),
        errorCode: null
      }
    case 'refresh-failure':
      return { status: 'unavailable', models: [], errorCode: event.code }
  }
}

export interface ModelOption {
  readonly id: string
  readonly label: string
  readonly isCurrent: boolean
  /** False only for the saved model that is absent from the remote list. */
  readonly fromRemote: boolean
}

export interface ModelPickerView {
  /** `manual` whenever the list cannot represent the current model. */
  readonly mode: ModelPickerMode
  readonly options: readonly ModelOption[]
  /** Value for the `<select>`; `MANUAL_MODEL_OPTION` selects the text field. */
  readonly selectValue: string
  readonly showSelect: boolean
  readonly showManualInput: boolean
  readonly isRefreshing: boolean
  readonly isEmpty: boolean
  readonly isUnavailable: boolean
  readonly errorCode: AiModelListErrorCode | null
}

export interface ModelPickerInput {
  readonly state: ModelListState
  readonly selectedModel: string
  readonly mode: ModelPickerMode
}

function optionLabel(model: AiModelInfo): string {
  const name = model.name?.trim()
  return name !== undefined && name.length > 0 && name !== model.id
    ? `${model.id} — ${name}`
    : model.id
}

/**
 * Builds the select options plus the manual fallback decision.
 *
 * A saved model absent from the provider list is prepended and marked as the
 * current option, so opening Settings and saving cannot rewrite it.
 */
export function buildModelPickerView(input: ModelPickerInput): ModelPickerView {
  const selected = input.selectedModel.trim()
  const remote = normalizeAiModels(input.state.models)
  const remoteIds = new Set(remote.map((model) => model.id))

  const options: ModelOption[] = []
  if (selected.length > 0 && !remoteIds.has(selected)) {
    options.push({
      id: selected,
      label: selected,
      isCurrent: true,
      fromRemote: false
    })
  }
  for (const model of remote) {
    options.push({
      id: model.id,
      label: optionLabel(model),
      isCurrent: model.id === selected,
      fromRemote: true
    })
  }

  const hasRemoteModels = remote.length > 0
  const resolvedMode: ModelPickerMode =
    input.mode === 'manual' || !hasRemoteModels || selected.length === 0
      ? 'manual'
      : 'list'

  return {
    mode: resolvedMode,
    options,
    selectValue: resolvedMode === 'manual' ? MANUAL_MODEL_OPTION : selected,
    showSelect: hasRemoteModels,
    showManualInput: resolvedMode === 'manual',
    isRefreshing: input.state.status === 'loading',
    isEmpty: input.state.status === 'ready' && remote.length === 0,
    isUnavailable: input.state.status === 'unavailable',
    errorCode: input.state.errorCode
  }
}

export interface ModelSelection {
  readonly mode: ModelPickerMode
  /** Model text to keep in the form; never rewritten by catalogue data. */
  readonly model: string
}

/** Applies one `<select>` change without discarding the current manual value. */
export function selectModelOption(
  value: string,
  currentModel: string
): ModelSelection {
  if (value === MANUAL_MODEL_OPTION) {
    return { mode: 'manual', model: currentModel.trim() }
  }
  return { mode: 'list', model: value.trim() }
}
