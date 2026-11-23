/**
 * Verifies that the native better-sqlite3 binary matches the Electron ABI.
 * Run with: npx electron scripts/verify-native.cjs
 */
const { app } = require('electron')
const Database = require('better-sqlite3')

app.whenReady().then(() => {
  try {
    const db = new Database(':memory:')
    db.exec('CREATE TABLE native_check (value INTEGER)')
    db.prepare('INSERT INTO native_check (value) VALUES (?)').run(42)
    const row = db.prepare('SELECT value FROM native_check').get()
    db.close()

    if (!row || row.value !== 42) {
      throw new Error('Native SQLite check failed')
    }

    console.log(
      JSON.stringify({
        electron: process.versions.electron,
        node: process.versions.node,
        modules: process.versions.modules,
        sqlite: 'ok'
      })
    )
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
