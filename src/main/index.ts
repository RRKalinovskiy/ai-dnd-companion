import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createStorage, type Storage } from '../storage'
import { registerIpcHandlers } from './ipc'
import { createServices } from './services'
import { createMainWindow } from './window'

const DATABASE_FILE = 'game.db'

let storage: Storage | null = null

function openStorage(): Storage {
  const userDataDir = app.getPath('userData')
  mkdirSync(userDataDir, { recursive: true })
  return createStorage(join(userDataDir, DATABASE_FILE))
}

function closeStorage(): void {
  storage?.close()
  storage = null
}

async function startApplication(): Promise<void> {
  await app.whenReady()

  storage = openStorage()
  const services = createServices({
    storage,
    hardcoreBackupDir: join(app.getPath('userData'), 'backups')
  })

  // Lazy hardcore retention: no background scheduler. The world list also
  // performs this sweep before reading the registry.
  try {
    await services.hardcore.purgeExpired()
  } catch (error: unknown) {
    console.error('[main] hardcore purge at boot failed:', error)
  }

  registerIpcHandlers({
    ipc: ipcMain,
    gameService: services.game,
    settingsService: services.settings,
    aiService: services.ai,
    directorService: services.director,
    chatService: services.chat,
    campaignService: services.campaigns,
    mapService: services.maps,
    mapContextService: services.mapContext,
    heroService: services.heroes,
    newGameService: services.newGame,
    deathService: services.death,
    hardcoreEndingService: services.hardcoreEnding,
    companyService: services.companies,
    testSessionService: services.testSession,
    // Same service, separate release-safe channels. Passing it does not turn
    // on the gated `test:*` routes.
    polygonService: services.testSession,
    getVersion: () => app.getVersion()
  })

  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const existing = BrowserWindow.getAllWindows()[0]
    if (existing !== undefined) {
      if (existing.isMinimized()) {
        existing.restore()
      }
      existing.focus()
    }
  })

  app.on('will-quit', closeStorage)

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  void startApplication().catch((error: unknown) => {
    console.error('[main] Не удалось запустить приложение:', error)
    closeStorage()
    dialog.showErrorBox(
      'Не удалось запустить приложение',
      'Приложение не смогло открыть локальные данные. Подробности записаны в консоль.'
    )
    app.quit()
  })
}
