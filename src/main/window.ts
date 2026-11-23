import { BrowserWindow, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const WINDOW_WIDTH = 1440
const WINDOW_HEIGHT = 900
const WINDOW_MIN_WIDTH = 1100
const WINDOW_MIN_HEIGHT = 700

/**
 * electron-vite emits an ESM preload as index.mjs because the package is
 * "type": "module". A CommonJS build emits index.js instead. Support both so
 * the shell survives a change of preload output format.
 */
function resolvePreloadPath(): string {
  const preloadDirectory = join(import.meta.dirname, '../preload')

  for (const fileName of ['index.mjs', 'index.js'] as const) {
    const candidate = join(preloadDirectory, fileName)
    if (existsSync(candidate)) {
      return candidate
    }
  }

  return join(preloadDirectory, 'index.js')
}

function isAllowedNavigation(targetUrl: string): boolean {
  const rendererUrl = process.env.ELECTRON_RENDERER_URL

  if (rendererUrl) {
    try {
      return new URL(targetUrl).origin === new URL(rendererUrl).origin
    } catch {
      return false
    }
  }

  try {
    const allowedFile = pathToFileURL(join(import.meta.dirname, '../renderer/index.html'))
    return new URL(targetUrl).href === allowedFile.href
  } catch {
    return false
  }
}

export function createMainWindow(): BrowserWindow {
  const preloadPath = resolvePreloadPath()

  const window = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    show: false,
    backgroundColor: '#14141a',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // Electron requires sandbox: false to load an ESM preload (.mjs).
      // The renderer stays isolated by contextIsolation and the narrow bridge.
      sandbox: false
    }
  })

  window.once('ready-to-show', () => {
    window.show()
  })

  // The app is a single local document: never open popups, navigate away, or
  // grant browser permissions (camera, microphone, notifications, etc.).
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  session.defaultSession.setPermissionCheckHandler(() => false)

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedNavigation(targetUrl)) {
      event.preventDefault()
    }
  })
  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedUrl) => {
    console.error('[window] renderer load failed', { errorCode, errorDescription, validatedUrl })
    window.show()
  })

  const rendererUrl = process.env.ELECTRON_RENDERER_URL

  if (rendererUrl) {
    void window.loadURL(rendererUrl)
  } else {
    void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }

  return window
}
