const { execFileSync } = require('child_process')
const { join } = require('path')

/**
 * Ad-hoc sign the macOS app (electron-builder `afterPack` hook).
 *
 * There is no Apple certificate, and electron-builder signs nothing without
 * one. But renaming Electron and adding the game breaks the signature Electron
 * ships with, and Apple silicon refuses to run a broken signature: macOS calls
 * the app damaged. An ad-hoc signature makes it whole again. It does not
 * identify a developer, so Gatekeeper still asks the player to confirm.
 *
 * Runs before electron-builder's own signing, so a real certificate, should
 * there ever be one, simply replaces this.
 */
exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin') return
  // The two halves of a universal app are merged after this hook has seen each,
  // and signatures that differ between them would stop the merge.
  if (context.appOutDir.endsWith('-temp')) return
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
}
