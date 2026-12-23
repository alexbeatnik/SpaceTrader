import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Encounter, Quest } from '@game/index'

/**
 * The store's own rules: what happens *between* engine calls. The engine suite
 * cannot see these, and the playthrough bot plays its own version of them.
 */

const written = vi.hoisted(() => new Map<string, string>())
const engine = vi.hoisted(() => ({ result: null as unknown }))

vi.mock('../platform', () => ({
  saves: () => ({
    save: async (slot: string, data: string) => {
      written.set(slot, data)
      return true
    },
    load: async (slot: string) => written.get(slot) ?? null,
    remove: async (slot: string) => written.delete(slot),
    list: async () => [],
    flush: async () => {}
  })
}))

// The leg's outcome is dictated, so a test never hunts for a seed that has one.
vi.mock('@game/index', async (original) => {
  const real = await original<typeof import('@game/index')>()
  return { ...real, warp: () => engine.result }
})

const { useGameStore } = await import('./gameStore')
const { spawnEncounter, Rng, SHIELDS } = await import('@game/index')

const store = () => useGameStore.getState()
const game = () => store().game!

function pirates(n: number): Encounter[] {
  return Array.from({ length: n }, (_, i) => {
    const enc = spawnEncounter('pirate', game(), new Rng(i + 1))
    enc.reserves = []
    enc.fleetSize = 1
    return enc
  })
}

function jump(result: Record<string, unknown>): void {
  engine.result = { ok: true, encounters: [], ...result }
  store().warpTo(game().currentSystem === 0 ? 1 : 0)
}

beforeEach(() => {
  written.clear()
  store().startNewGame({ commanderName: 'T', seed: 9 })
})

describe('making port after a leg', () => {
  it('recharges the shields the fights on the way drained', () => {
    game().ship.shields = ['energy']
    game().ship.shieldPoints = [SHIELDS.energy.power]
    jump({ encounters: pirates(1) })
    expect(store().interceptTravel()).toBe(true)
    game().ship.shieldPoints = [0]
    store().dismissEncounter()
    store().finishTravel()
    expect(game().ship.shieldPoints).toEqual([SHIELDS.energy.power])
  })

  it('announces only the contracts the hold can still settle', () => {
    const due: Quest = {
      id: 'q', type: 'relief', giverSystem: 5, targetSystem: game().currentSystem,
      reward: 100, status: 'active', good: 'water', amount: 3
    }
    game().quests = [due]
    // Ready when the engine docked the ship; plundered before it was shown.
    jump({ questsReady: [due] })
    store().finishTravel()
    expect(store().toast).toBeNull()

    game().ship.cargo.water = 3
    jump({ questsReady: [due] })
    store().finishTravel()
    expect(store().toast?.type).toBe('info')
  })
})

describe('losing the ship part way along a leg', () => {
  const lose = (): void => {
    store().interceptTravel()
    game().ship.hull = 1
    store().encounter!.opponent.weaponPower = 500
    for (let i = 0; i < 200 && store().encounter!.status === 'ongoing'; i++) {
      store().combatAction('closeIn')
    }
    expect(store().encounter!.status).toBe('playerDestroyed')
  }

  it('takes a commander with a pod out of the rest of the queue', () => {
    game().ship.escapePod = true
    jump({ encounters: pirates(3) })
    lose()
    expect(store().gameOver).toBe(false)
    store().dismissEncounter()
    expect(store().interceptTravel()).toBe(false)
    store().finishTravel()
    expect(store().encounter).toBeNull()
    expect(game().ship.hull).toBeGreaterThan(0)
  })

  it('ends the run without one, and leaves the checkpoint alone', () => {
    jump({ encounters: pirates(1) })
    const checkpoint = written.get('auto')
    lose()
    expect(store().gameOver).toBe(true)
    expect(written.get('auto')).toBe(checkpoint)
  })
})

describe('the pace of the overlays', () => {
  it('is remembered between launches and changes nothing in the voyage', async () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v)
    })
    const { FAST_FORWARD, loadFastForward, paced } = await import('../util/pace')
    try {
      expect(loadFastForward()).toBe(false)
      const before = JSON.stringify(game())
      store().toggleFastForward()
      expect(store().fastForward).toBe(true)
      expect(loadFastForward()).toBe(true)
      expect(JSON.stringify(game())).toBe(before)
      store().startNewGame({ commanderName: 'T', seed: 9 })
      expect(store().fastForward).toBe(true)
      store().toggleFastForward()
      expect(loadFastForward()).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(paced(30000, false)).toBe(30000)
    expect(paced(30000, true)).toBe(30000 / FAST_FORWARD)
  })
})

describe('starting from a galaxy code', () => {
  it('grows the same chart from the same number', () => {
    const chart = (): unknown => game().systems.map((s) => [s.nameId, s.x, s.y])
    store().startNewGame({ commanderName: 'A', seed: 4242 })
    const first = chart()
    store().startNewGame({ commanderName: 'B', seed: 4242 })
    expect(chart()).toEqual(first)
    expect(game().seed).toBe(4242)
  })
})
