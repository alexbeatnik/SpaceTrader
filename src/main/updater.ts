import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateStatus } from '../shared/updates'

export type { UpdateStatus }

/**
 * Self-update from GitHub Releases.
 *
 * The provider and repository come from `build.publish` in package.json; the
 * release workflow uploads `latest.yml` alongside the installer, which is the
 * file this reads to decide whether a newer build exists.
 *
 * Downloads happen in the background and install when the player quits, so a
 * jump is never interrupted by an update. Nothing is forced: the renderer is
 * told what is happening and can offer to restart early.
 */

// electron-updater ships as CommonJS with a default export; main is bundled as
// CJS too, so the named import has to come off the default object.
const { autoUpdater } = electronUpdater

/**
 * macOS replaces an app only when both copies carry the same Apple developer
 * signature, and this one has none, so the Mac build can find a new version but
 * never install it. It says so and opens the download page instead.
 */
const canInstall = process.platform !== 'darwin'
const RELEASES_URL = 'https://github.com/alexbeatnik/SpaceTrader/releases/latest'

let status: UpdateStatus = { state: 'idle' }
let target: BrowserWindow | null = null
/** Drains anything still on its way to disk before the app is torn down. */
let drain: () => Promise<void> = () => Promise.resolve()
/**
 * Listeners and the first check are registered once per process. `createWindow`
 * runs again on macOS `activate` after all windows close, and re-attaching the
 * handlers there would publish every update event N times and race N checks.
 */
let initialized = false

function publish(next: UpdateStatus): void {
  status = next
  if (target && !target.isDestroyed()) target.webContents.send('update:status', next)
}

export function setupUpdater(window: BrowserWindow, flush: () => Promise<void>): void {
  target = window
  drain = flush

  // A dev run has no installer to replace, and electron-updater throws rather
  // than no-ops if asked to check.
  if (!app.isPackaged) {
    status = { state: 'unsupported' }
    registerIpc()
    return
  }

  if (initialized) return
  initialized = true

  autoUpdater.autoDownload = canInstall
  // Swap the installed build on quit rather than yanking the player out of a run.
  autoUpdater.autoInstallOnAppQuit = canInstall

  autoUpdater.on('checking-for-update', () => publish({ state: 'checking' }))
  autoUpdater.on('update-not-available', () => publish({ state: 'current' }))
  autoUpdater.on('update-available', (info) =>
    publish({ state: canInstall ? 'available' : 'manual', version: info.version })
  )
  autoUpdater.on('download-progress', (p) =>
    publish({
      state: 'downloading',
      version: status.state === 'available' || status.state === 'downloading' ? status.version : '',
      percent: Math.round(p.percent)
    })
  )
  autoUpdater.on('update-downloaded', (info) => publish({ state: 'ready', version: info.version }))
  autoUpdater.on('error', (err) => publish(asStatus(err)))

  registerIpc()

  // Let the window paint and the player get going before touching the network.
  setTimeout(() => void check(), 4000)
}

/**
 * Turn a thrown updater error into something worth showing. A repository with
 * no releases yet is not a failure — there is simply nothing newer to install,
 * and reporting it as a connection problem would be a lie the player acts on.
 */
function asStatus(err: unknown): UpdateStatus {
  const message = err instanceof Error ? err.message : String(err)
  if (/no published versions/i.test(message)) return { state: 'current' }
  // Releases up to 0.2.2 carry no Mac build, so there is nothing newer for a Mac.
  if (!canInstall && /cannot find latest-mac\.yml/i.test(message)) return { state: 'current' }
  return { state: 'error', message }
}

async function check(): Promise<void> {
  if (!app.isPackaged) return
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    // No network, a rate limit, a malformed release — none of it should reach
    // the player as anything worse than "could not check".
    publish(asStatus(err))
  }
}

let ipcReady = false
function registerIpc(): void {
  if (ipcReady) return
  ipcReady = true

  ipcMain.handle('update:status', () => status)
  ipcMain.handle('update:check', async () => {
    await check()
    return status
  })
  ipcMain.handle('update:install', async () => {
    if (status.state === 'manual') {
      await shell.openExternal(RELEASES_URL)
      return true
    }
    if (status.state !== 'ready') return false

    // quitAndInstall spawns setup.exe first and only then asks the app to quit,
    // so a save still on its way to disk would be racing the process that is
    // about to kill this one. Drain the queue while we are still in control.
    await drain()

    // isSilent true. The alternative runs the full NSIS wizard: it opens on the
    // welcome page - which asks the player to close a game the updater has just
    // closed for them - and then waits for clicks while the old version is
    // still installed, which is how an update that should be invisible ended up
    // reported as "it says the application is open". Silent needs no clicks, and
    // the installer replaces the running copy by itself; the second argument
    // relaunches the game on the new version when it is done.
    autoUpdater.quitAndInstall(true, true)
    return true
  })
}
