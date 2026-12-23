import type { GameState, GoodId, SolarSystem } from './types'
import { distance } from './galaxy'
import { marketBuyPrice, maxFuel } from './game'

/** Distance in parsecs between two systems (galaxy units == parsecs). */
export function systemDistance(a: SolarSystem, b: SolarSystem): number {
  return Math.round(distance(a, b))
}

/** Max range the current ship can travel on a full tank. */
export function maxRange(state: GameState): number {
  return maxFuel(state.ship)
}

/** Systems reachable given current fuel (excluding the current system). */
export function reachableSystems(state: GameState): SolarSystem[] {
  const here = state.systems[state.currentSystem]
  return state.systems.filter(
    (s) => s.id !== here.id && systemDistance(here, s) <= state.ship.fuel
  )
}

/** Fuel cost to reach a target system from the current one. */
export function fuelCost(state: GameState, targetId: number): number {
  const here = state.systems[state.currentSystem]
  const target = state.systems[targetId]
  return systemDistance(here, target)
}

/** Where a commodity sells best, going by the prices the player last saw. */
export interface KnownBuyer {
  systemId: number
  /** What that planet paid when it was last visited. */
  price: number
  /** Parsecs from here. */
  distance: number
}

/**
 * The best market the player knows of for `good`: a visited system within a
 * full tank that paid more than this planet both charges and pays. Null when
 * there is none worth hauling to.
 *
 * Nothing here is new information — the chart quotes the same prices one star
 * at a time — it only saves clicking through every one of them to find it.
 */
export function bestKnownBuyer(state: GameState, good: GoodId): KnownBuyer | null {
  const here = state.systems[state.currentSystem]
  const range = maxFuel(state.ship)
  const floor = Math.max(marketBuyPrice(state, good), here.sellPrice[good])
  let best: KnownBuyer | null = null
  for (const sys of state.systems) {
    if (sys.id === here.id || !sys.visited) continue
    const price = sys.sellPrice[good]
    if (price <= Math.max(floor, best?.price ?? 0)) continue
    const away = systemDistance(here, sys)
    if (away <= range) best = { systemId: sys.id, price, distance: away }
  }
  return best
}

// Whether a jump can be made at all is `warpRoute` in `warp.ts`: it has to
// weigh the wormhole toll as well as the tank, and the toll lives up there.
