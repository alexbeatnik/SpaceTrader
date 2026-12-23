/**
 * How fast the timed overlays play. This is only ever about the player's own
 * clock: the engine has settled the jump before the animation starts, and mines
 * one unit per tick however long the tick took, so pace changes no outcome.
 */

/** How many times faster a jump, a crossing or a mining cycle runs when sped up. */
export const FAST_FORWARD = 5

const STORAGE_KEY = 'space-trader:fast-forward'

/** A preference of the player, not of a voyage, so it lives outside the save. */
export function loadFastForward(): boolean {
  return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1'
}

export function storeFastForward(on: boolean): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, on ? '1' : '0')
}

/** Real time an animation of `ms` takes at the chosen pace. */
export function paced(ms: number, fast: boolean): number {
  return fast ? ms / FAST_FORWARD : ms
}
