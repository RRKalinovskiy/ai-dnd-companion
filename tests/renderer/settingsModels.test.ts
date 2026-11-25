import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import type { AiModelInfo } from '@shared/models'

import {
  INITIAL_MODEL_LIST_STATE,
  MANUAL_MODEL_OPTION,
  buildModelPickerView,
  reduceModelList,
  selectModelOption,
  type ModelListState
} from '../../src/renderer/components/settingsModels'

function ready(models: readonly AiModelInfo[]): ModelListState {
  return reduceModelList(INITIAL_MODEL_LIST_STATE, {
    type: 'refresh-success',
    models
  })
}

function unavailable(): ModelListState {
  return reduceModelList(INITIAL_MODEL_LIST_STATE, {
    type: 'refresh-failure',
    code: 'not-found'
  })
}

describe('model picker select', () => {
  it('lists remote models and selects the saved one', () => {
    const view = buildModelPickerView({
      state: ready([
        { id: 'model-a', name: 'Model Alpha' },
        { id: 'model-b' }
      ]),
      selectedModel: 'model-b',
      mode: 'list'
    })

    expect(view.mode).toBe('list')
    expect(view.showSelect).toBe(true)
    expect(view.showManualInput).toBe(false)
    expect(view.selectValue).toBe('model-b')
    expect(view.options.map((option) => option.id)).toEqual(['model-a', 'model-b'])
    expect(view.options.map((option) => option.label)).toEqual([
      'model-a — Model Alpha',
      'model-b'
    ])
    expect(view.options.find((option) => option.isCurrent)?.id).toBe('model-b')
  })

  it('does not duplicate a saved model that the provider returned', () => {
    const view = buildModelPickerView({
      state: ready([{ id: 'model-a' }, { id: 'model-a' }]),
      selectedModel: 'model-a',
      mode: 'list'
    })

    expect(view.options.map((option) => option.id)).toEqual(['model-a'])
    expect(view.options[0]?.fromRemote).toBe(true)
  })

  it('keeps a saved model that is absent from the list and saves it verbatim', () => {
    const view = buildModelPickerView({
      state: ready([{ id: 'model-a' }, { id: 'model-b' }]),
      selectedModel: 'private-model-7',
      mode: 'list'
    })

    // The custom model stays selectable and remains the form value, so saving
    // settings cannot silently replace it with the first catalogue entry.
    expect(view.selectValue).toBe('private-model-7')
    expect(view.options[0]).toEqual({
      id: 'private-model-7',
      label: 'private-model-7',
      isCurrent: true,
      fromRemote: false
    })
    expect(view.mode).toBe('list')

    const selection = selectModelOption('model-b', 'private-model-7')
    expect(selection).toEqual({ mode: 'list', model: 'model-b' })
  })
})

describe('model picker manual fallback', () => {
  it('uses manual input before the first load, for an empty list and when unavailable', () => {
    const states: ModelListState[] = [
      INITIAL_MODEL_LIST_STATE,
      ready([]),
      unavailable()
    ]

    for (const state of states) {
      const view = buildModelPickerView({
        state,
        selectedModel: 'deepseek-v4.1-flash',
        mode: 'list'
      })

      expect(view.mode).toBe('manual')
      expect(view.showManualInput).toBe(true)
      expect(view.showSelect).toBe(false)
      expect(view.selectValue).toBe(MANUAL_MODEL_OPTION)
    }

    const empty = buildModelPickerView({
      state: ready([]),
      selectedModel: 'deepseek-v4.1-flash',
      mode: 'list'
    })
    expect(empty.isEmpty).toBe(true)

    const failed = buildModelPickerView({
      state: unavailable(),
      selectedModel: 'deepseek-v4.1-flash',
      mode: 'list'
    })
    expect(failed.isUnavailable).toBe(true)
    expect(failed.errorCode).toBe('not-found')
  })

  it('switches to manual input without losing the current value', () => {
    const view = buildModelPickerView({
      state: ready([{ id: 'model-a' }]),
      selectedModel: 'model-a',
      mode: 'manual'
    })

    expect(view.mode).toBe('manual')
    expect(view.showSelect).toBe(true)
    expect(view.showManualInput).toBe(true)
    expect(view.selectValue).toBe(MANUAL_MODEL_OPTION)

    expect(selectModelOption(MANUAL_MODEL_OPTION, '  custom-model  ')).toEqual({
      mode: 'manual',
      model: 'custom-model'
    })
  })

  it('returns to the list when a catalogue model is selected', () => {
    expect(selectModelOption(' model-a ', 'custom-model')).toEqual({
      mode: 'list',
      model: 'model-a'
    })
  })
})

describe('model list refresh state', () => {
  it('keeps the previous list visible while refreshing', () => {
    const loaded = ready([{ id: 'model-a' }])
    const loading = reduceModelList(loaded, { type: 'refresh-start' })

    expect(loading.status).toBe('loading')
    expect(loading.models).toEqual([{ id: 'model-a' }])

    const view = buildModelPickerView({
      state: loading,
      selectedModel: 'model-a',
      mode: 'list'
    })
    expect(view.isRefreshing).toBe(true)
    expect(view.showSelect).toBe(true)
  })

  it('replaces the list on success and clears it on failure', () => {
    const refreshed = reduceModelList(ready([{ id: 'old' }]), {
      type: 'refresh-success',
      models: [{ id: 'new', name: 'New' }, { id: 'new', name: 'Dup' }]
    })
    expect(refreshed).toEqual({
      status: 'ready',
      models: [{ id: 'new', name: 'New' }],
      errorCode: null
    })

    const failed = reduceModelList(refreshed, {
      type: 'refresh-failure',
      code: 'unauthorized'
    })
    expect(failed).toEqual({
      status: 'unavailable',
      models: [],
      errorCode: 'unauthorized'
    })
  })
})

describe('settings panel wiring', () => {
  it('loads models through the bridge, offers refresh and keeps manual input', () => {
    const panel = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/SettingsPanel.tsx'),
      'utf8'
    )

    expect(panel).toContain('api.settings.listModels()')
    expect(panel).toContain('buildModelPickerView')
    expect(panel).toContain('selectModelOption')
    expect(panel).toContain('MANUAL_MODEL_OPTION')
    expect(panel).toContain("t('settings.models.refresh')")
    expect(panel).toContain("t('settings.models.manual')")
    expect(panel).toContain('<select')
  })
})
