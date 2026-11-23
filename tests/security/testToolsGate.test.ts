import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FEATURE_FLAGS } from '@shared/features'

/**
 * V0 plan 7.2 / 10.1: `testTools` is a compile-time flag with a `false`
 * default. These checks cover the source-level release invariants that cannot
 * be observed from the main-process IPC harness alone.
 */

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('testTools compile-time gate', () => {
  it('defaults to off and has no runtime toggle', () => {
    const features = source('src/shared/features.ts')
    const configured = import.meta.env.VITE_TEST_TOOLS

    expect(features).toContain('const testToolsBuildFlag = import.meta.env.VITE_TEST_TOOLS')
    expect(features).toContain(
      "testToolsBuildFlag === '1' || testToolsBuildFlag === 'true'"
    )
    expect(features).not.toMatch(/testTools:\s*true/)

    if (configured !== '1' && configured !== 'true') {
      expect(FEATURE_FLAGS.testTools).toBe(false)
    }
  })

  it('opts in only for the explicit 1/true build value', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_TEST_TOOLS', '1')
    const enabled = await import('@shared/features')
    expect(enabled.FEATURE_FLAGS.testTools).toBe(true)

    vi.resetModules()
    vi.stubEnv('VITE_TEST_TOOLS', 'true')
    const enabledTrue = await import('@shared/features')
    expect(enabledTrue.FEATURE_FLAGS.testTools).toBe(true)

    vi.resetModules()
    vi.stubEnv('VITE_TEST_TOOLS', '0')
    const disabled = await import('@shared/features')
    expect(disabled.FEATURE_FLAGS.testTools).toBe(false)

    vi.resetModules()
    vi.stubEnv('VITE_TEST_TOOLS', 'yes')
    const notBoolean = await import('@shared/features')
    expect(notBoolean.FEATURE_FLAGS.testTools).toBe(false)
  })

  it('exposes window.dnd.test only when the build flag is on', async () => {
    const expose = vi.fn()
    vi.doMock('electron', () => ({
      contextBridge: { exposeInMainWorld: expose },
      ipcRenderer: { invoke: vi.fn() }
    }))

    vi.resetModules()
    vi.stubEnv('VITE_TEST_TOOLS', '0')
    await import('../../src/preload/index')
    const disabledCall = expose.mock.calls[expose.mock.calls.length - 1]
    const disabledApi = disabledCall?.[1] as { test?: unknown } | undefined
    expect(disabledApi).toBeDefined()
    expect(disabledApi?.test).toBeUndefined()

    vi.resetModules()
    vi.stubEnv('VITE_TEST_TOOLS', '1')
    await import('../../src/preload/index')
    const enabledCall = expose.mock.calls[expose.mock.calls.length - 1]
    const enabledApi = enabledCall?.[1] as
      | { test?: Record<string, unknown> }
      | undefined
    expect(enabledApi?.test).toBeDefined()
    expect(enabledApi?.test).toMatchObject({
      startCombat: expect.any(Function),
      startTrade: expect.any(Function),
      dispatch: expect.any(Function),
      reset: expect.any(Function),
      close: expect.any(Function)
    })

    vi.doUnmock('electron')
  })

  it('keeps preload, Settings and main IPC conditional on the flag', () => {
    const preload = source('src/preload/index.ts')
    const settings = source('src/renderer/components/SettingsPanel.tsx')
    const mainIpc = source('src/main/ipc.ts')
    const testSection = source('src/renderer/components/TestToolsSection.tsx')

    expect(preload).toContain('FEATURE_FLAGS.testTools')
    expect(preload).toContain('test: testApi')
    expect(settings).toContain('FEATURE_FLAGS.testTools ? <TestToolsSection')
    expect(mainIpc).toContain(
      'testToolsEnabled && deps.testSessionService !== undefined'
    )
    expect(testSection).toContain('Settings-only sandbox controls')
  })

  it('does not hardcode the flag in build config or npm scripts', () => {
    expect(source('electron.vite.config.ts')).not.toContain('VITE_TEST_TOOLS')
    expect(source('package.json')).not.toContain('VITE_TEST_TOOLS')
  })
})
