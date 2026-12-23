import type { GameState, SystemStatus } from './types'
import { Rng } from './rng'

/**
 * The galaxy does not hold still.
 *
 * A system's status — war, plague, a failed harvest — used to be rolled once,
 * when the galaxy was made, and never again: the plague world on day one was
 * still the plague world on day three hundred, so the best medicine run was
 * found once and flown for ever. Now crises burn out and new ones break out
 * elsewhere, a little every day.
 */

/** Everything that can go wrong with a planet. */
export const CRISES: SystemStatus[] = [
  'war', 'plague', 'drought', 'boredom', 'cold', 'cropFailure', 'lackOfWorkers'
]

/** Daily chance a running crisis blows over — about twenty days, on average. */
export const CRISIS_END_CHANCE = 0.05
/**
 * Daily chance a quiet system falls into one. Set against `CRISIS_END_CHANCE`
 * so that the share of the chart in trouble stays where generation puts it
 * (seven systems in seventeen).
 */
export const CRISIS_START_CHANCE = 0.035

/**
 * Let one day of history happen everywhere the player is not.
 *
 * The system the ship is in is left alone: its market, board and news were all
 * settled on arrival and are not refreshed until the next one, so a status that
 * moved under them would contradict what is on screen. So is any system an
 * accepted relief contract is bound for — the crisis waits for the cargo.
 *
 * Rolled on dice of its own, seeded off the save and the calendar, so it is
 * replayable and shifts no other roll the day makes.
 */
export function driftStatuses(state: GameState): void {
  const rng = new Rng((state.seed ^ Math.imul(state.day, 0x5bd1e995)) >>> 0)
  const awaited = new Set(
    state.quests.filter((q) => q.status === 'active' && q.type === 'relief').map((q) => q.targetSystem)
  )
  for (const sys of state.systems) {
    if (sys.id === state.currentSystem || awaited.has(sys.id)) continue
    if (sys.status !== 'uneventful') {
      if (rng.chance(CRISIS_END_CHANCE)) sys.status = 'uneventful'
    } else if (rng.chance(CRISIS_START_CHANCE)) {
      sys.status = rng.pick(CRISES)
    }
  }
}
