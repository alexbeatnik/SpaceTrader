import { describe, it, expect } from 'vitest'
import {
  newGame,
  currentSystem,
  shipNetPrice,
  crewTransfer,
  insurancePremium,
  buyGood,
  sellGood,
  usedCargoBays,
  freeCargoBays,
  hireMercenary,
  fireMercenary,
  effectiveSkills,
  crewWages,
  maxFuel,
  buyWeapon,
  sellWeapon,
  fuelPricePerParsec,
  maxHull,
  buyHullUpgrade,
  HULL_UPGRADE_AMOUNT,
  MAX_HULL_UPGRADES,
  advanceDay,
  weaponPower,
  deliverableUnits,
  dumpGood,
  noteLocalSourcing,
  marketBuyPrice,
  atCapital,
  hasShipyard,
  currentStation,
  currentMineSite,
  systemBodies,
  maxHullUpgradesHere,
  repairPricePerUnit,
  weaponsForSale,
  shieldsForSale,
  shipsForSale,
  buyShield,
  buyGadget,
  buyShip,
  getLoan,
  refuel,
  totalCargoBays,
  EXPLORER_RANGE_BONUS,
  INDUSTRIAL_MINING_YIELD
} from './game'
import {
  warp,
  encounterRolls,
  enterUnstableWormhole,
  blackHoleChance,
  blackHoleEscapeChance,
  blackHoleEvent,
  warpRoute,
  wormholeTax,
  tollOnAccount,
  BLACK_HOLE_CHANCE_MAX
} from './warp'
import { travelToBody, bodyTravelProblem } from './system'
import { generateNews, systemNews, NEWS_MIN, NEWS_MAX } from './news'
import { t } from '../../i18n/index'
import { WEAPONS, SHIELDS, WEAPON_IDS, SHIELD_IDS, EXTRA_CARGO_BAYS, EXTRA_CARGO_BAYS_ADVANCED } from '../data/equipment'
import { STATION_KINDS } from './types'
import {
  resolveRound,
  tradeBuy,
  tradeSell,
  tractorChance,
  fleeChance,
  spawnPirates,
  spawnEncounter,
  alienChance,
  ALIEN_CHANCE,
  ALIEN_NOTICE_WORTH,
  ALIEN_FULL_WORTH,
  PIRATE_BULK_RISK,
  PIRATE_VALUE_RISK,
  pirateCargoChance,
  pirateCargoValue,
  rollEncounter,
  setTarget,
  playerHitChance,
  opponentHitChance,
  isPeacefulTrader,
  POINT_BLANK_RANGE,
  MAX_ENGAGEMENT_RANGE,
  RANGE_MANOEUVRE_STEP
} from './combat'
import type { Encounter, EncounterKind, Opponent } from './combat'
import {
  applyKarma,
  fineToClear,
  hunterChance,
  notoriety,
  payFine,
  sentenceDays,
  serveSentence,
  standing,
  wantedByBank,
  wantedByLaw,
  BANK_BOUNTY_DEBT,
  PIRACY_KARMA,
  POLICE_ASSAULT_KARMA,
  WANTED_THRESHOLD,
  QUEST_KARMA
} from './reputation'
import {
  generateGalaxy,
  ensureBodies,
  SYSTEM_COUNT,
  MAX_SYSTEM_BODIES,
  WORMHOLE_PAIRS,
  UNSTABLE_WORMHOLES
} from './galaxy'
import { standardPrice, refreshMarket } from './market'
import { TRADE_GOODS, GOOD_IDS } from '../data/goods'
import { SHIP_TYPES, SHIP_TYPE_IDS } from '../data/ships'
import { MERCENARIES, MERCENARY_IDS } from '../data/mercenaries'
import { bestKnownBuyer, systemDistance } from './travel'
import { mineOnce } from './mining'
import {
  acceptQuest,
  canTurnIn,
  turnInQuest,
  completeBounty,
  generateQuestOffer,
  generateQuestBoard,
  acceptBoardQuest,
  abandonQuest,
  buyQuestSupplies,
  questSupplyMissing,
  questSupply,
  questSupplyUnitPrice,
  questDemand,
  activeQuests,
  boardQuestProblem,
  isContractEmbargoed,
  questsReadyToTurnIn
} from './quests'
import { runEscort, escortLegs, ESCORT_KILL_BONUS } from './escort'
import {
  escortShipProblem,
  canEscort,
  buyRobot,
  freeQuarters,
  abandonShip,
  canLeaveSystem,
  hullRange,
  shipPurchaseProblem,
  sellGadget,
  payDebt,
  shipValue,
  freeBerths,
  passengersAboard,
  emergencyFuelOffer,
  takeEmergencyFuel,
  EMERGENCY_FUEL_MARKUP
} from './game'
import { ROBOTS } from '../data/robots'
import {
  assignRoles,
  berthsUsed,
  battleStations,
  crewCount,
  crewLoad,
  crewRepairPerDay,
  crewShortfall,
  generateCrewRoster,
  minCrew,
  roleRisk,
  robotsPowered,
  rollCrewIncident,
  shipRobots
} from './crew'
import { CREW_ROLES, PROFESSIONS } from './types'
import { Rng } from './rng'
import type { ShipTypeId, Quest, GoodId, TechLevel } from './types'

// --- Test helpers ------------------------------------------------------------
function emptyCargo(): Record<GoodId, number> {
  const rec = {} as Record<GoodId, number>
  for (const g of GOOD_IDS) rec[g] = 0
  return rec
}

/** Build an ongoing encounter with an inert opponent, overriding as needed. */
function testEncounter(kind: EncounterKind, opp: Partial<Opponent> = {}): Encounter {
  const opponent: Opponent = {
    kind,
    shipType: 'gnat',
    hull: 100,
    maxHull: 100,
    shieldPoints: 0,
    maxShield: 0,
    weaponPower: 0,
    pilot: 0,
    fighter: 5,
    cargo: emptyCargo(),
    fleeing: false,
    // Point blank unless a test says otherwise, so range never quietly moves
    // the hit chances a test is asserting on.
    distance: POINT_BLANK_RANGE,
    ...opp
  }
  return {
    kind,
    opponent,
    reserves: [],
    fleetSize: 1,
    defeated: 0,
    downed: [],
    status: 'ongoing',
    actionsLeft: 1,
    actionsPerRound: 1,
    round: 0,
    seed: 1,
    bribeCost: 0,
    messages: []
  }
}

describe('galaxy generation', () => {
  it('is deterministic for a given seed', () => {
    const a = generateGalaxy(12345)
    const b = generateGalaxy(12345)
    expect(a.map((s) => [s.x, s.y, s.techLevel])).toEqual(b.map((s) => [s.x, s.y, s.techLevel]))
  })

  it('produces the expected number of systems, whatever the seed', () => {
    // The galaxy packs systems by rejection sampling against a minimum spacing,
    // so a denser one has to be checked over a spread of seeds, not just one:
    // a short attempt budget shows up as the odd galaxy quietly coming up short.
    for (let seed = 1; seed <= 25; seed++) {
      expect(generateGalaxy(seed).length).toBe(SYSTEM_COUNT)
    }
    expect(generateGalaxy(999).length).toBe(SYSTEM_COUNT)
  })

  it('gives every system its own name', () => {
    const names = generateGalaxy(2024).map((s) => s.nameId)
    expect(new Set(names).size).toBe(names.length)
  })
})

describe('new game', () => {
  it('starts solo in a Flea with 1000 credits on day 1', () => {
    const g = newGame({ commanderName: 'Test', seed: 42 })
    // The Flea is the only hull one person may legally fly.
    expect(g.ship.type).toBe('flea')
    expect(SHIP_TYPES.flea.minCrew).toBe(1)
    expect(g.ship.crew).toEqual([])
    expect(g.credits).toBe(1000)
    expect(g.day).toBe(1)
    expect(g.systems.length).toBe(SYSTEM_COUNT)
    expect(g.systems[g.currentSystem].visited).toBe(true)
  })

  it('every hull but the Flea needs a crew of at least two', () => {
    for (const id of SHIP_TYPE_IDS) {
      const type = SHIP_TYPES[id]
      if (id === 'flea') continue
      expect(type.minCrew).toBeGreaterThanOrEqual(2)
      // There must be somewhere to put the hands the hull demands.
      expect(type.crewQuarters).toBeGreaterThanOrEqual(type.minCrew)
    }
  })
})

describe('trading', () => {
  it('buying reduces credits and fills cargo; selling reverses it', () => {
    const g = newGame({ commanderName: 'Test', seed: 7 })
    // find a good that is buyable here
    const sys = g.systems[g.currentSystem]
    const good = Object.keys(sys.buyPrice).find(
      (k) => sys.buyPrice[k as keyof typeof sys.buyPrice] > 0 && sys.qty[k as keyof typeof sys.qty] > 0
    ) as keyof typeof sys.buyPrice | undefined
    expect(good).toBeDefined()
    if (!good) return

    const before = g.credits
    const res = buyGood(g, good, 3)
    expect(res.ok).toBe(true)
    expect(g.credits).toBeLessThan(before)
    expect(usedCargoBays(g.ship)).toBeGreaterThan(0)

    const sell = sellGood(g, good, 999)
    expect(sell.ok).toBe(true)
    expect(g.ship.cargo[good]).toBe(0)
  })

  it('cannot buy with a full hold', () => {
    const g = newGame({ commanderName: 'Test', seed: 3 })
    // artificially fill hold
    const bays = freeCargoBays(g.ship)
    g.ship.cargo.water = bays
    const sys = g.systems[g.currentSystem]
    const good = Object.keys(sys.buyPrice).find(
      (k) => sys.buyPrice[k as keyof typeof sys.buyPrice] > 0
    ) as keyof typeof sys.buyPrice
    const res = buyGood(g, good, 1)
    expect(res.ok).toBe(false)
  })
})

describe('pricing', () => {
  it('natural goods get pricier and industrial goods cheaper with tech level', () => {
    const g = newGame({ commanderName: 'Test', seed: 5 })
    const low = { ...g.systems[0], techLevel: 0 as const }
    const high = { ...g.systems[0], techLevel: 7 as const, specialResource: 'none' as const, status: 'uneventful' as const }
    const lowFixed = { ...low, specialResource: 'none' as const, status: 'uneventful' as const }
    // water is a natural good
    expect(standardPrice(TRADE_GOODS.water, high)).toBeGreaterThan(
      standardPrice(TRADE_GOODS.water, lowFixed)
    )
  })
})

describe('planet economies', () => {
  it('agrarian worlds sell food cheaper and machines dearer than industrial ones', () => {
    const g = newGame({ commanderName: 'Test', seed: 8 })
    const base = {
      ...g.systems[0],
      techLevel: 5 as const,
      specialResource: 'none' as const,
      status: 'uneventful' as const,
      politics: 'democracy' as const
    }
    const agrarian = { ...base, economyType: 'agricultural' as const }
    const industrial = { ...base, economyType: 'industrial' as const }
    expect(standardPrice(TRADE_GOODS.food, agrarian)).toBeLessThan(
      standardPrice(TRADE_GOODS.food, industrial)
    )
    expect(standardPrice(TRADE_GOODS.machines, agrarian)).toBeGreaterThan(
      standardPrice(TRADE_GOODS.machines, industrial)
    )
  })

  it('fuel is cheaper on energy worlds than on resort worlds', () => {
    const g = newGame({ commanderName: 'Test', seed: 9 })
    g.ship.type = 'bumblebee' // a thirstier hull, so the multiplier is visible
    g.systems[g.currentSystem].economyType = 'refinery'
    const cheap = fuelPricePerParsec(g)
    g.systems[g.currentSystem].economyType = 'resort'
    const dear = fuelPricePerParsec(g)
    expect(dear).toBeGreaterThan(cheap)
  })
})

describe('exotic special-resource goods', () => {
  it('are cheap at their source resource and not buyable elsewhere', () => {
    const g = newGame({ commanderName: 'Test', seed: 90 })
    const gems = TRADE_GOODS.gems
    const source = { ...g.systems[0], specialResource: 'mineralRich' as const, techLevel: 3 as const }
    const plain = { ...g.systems[0], specialResource: 'none' as const, techLevel: 2 as const }
    expect(standardPrice(gems, source)).toBeGreaterThan(0)
    expect(standardPrice(gems, plain)).toBe(0)
  })

  it('can be bought at their source and sold at a wanting planet', () => {
    const g = newGame({ commanderName: 'Test', seed: 89 })
    const rng = new Rng(2)
    g.credits = 100000
    // Current planet is a gem source — buy gems here.
    const here = g.systems[g.currentSystem]
    here.specialResource = 'mineralRich'
    refreshMarket(here, rng)
    expect(buyGood(g, 'gems', 3).ok).toBe(true)
    const held = g.ship.cargo.gems
    expect(held).toBeGreaterThan(0)

    // Fly to a mineral-poor world that wants gems — sell them there.
    const demand = g.systems.find((s) => s.id !== here.id)!
    demand.specialResource = 'mineralPoor'
    refreshMarket(demand, rng)
    g.currentSystem = demand.id
    expect(sellGood(g, 'gems', held).ok).toBe(true)
    expect(g.ship.cargo.gems).toBe(0)
  })

  it('sell where wanted (complementary resource) but not at their own source', () => {
    const g = newGame({ commanderName: 'Test', seed: 91 })
    const rng = new Rng(1)

    // Complementary planet (mineral-poor wants gems): sellable, not buyable.
    const demand = structuredClone(g.systems[0])
    demand.specialResource = 'mineralPoor'
    demand.techLevel = 3
    refreshMarket(demand, rng)
    expect(demand.sellPrice.gems).toBeGreaterThan(0)
    expect(demand.buyPrice.gems).toBe(0)

    // Source planet: buyable, but no demand to sell back into.
    const source = structuredClone(g.systems[0])
    source.specialResource = 'mineralRich'
    source.techLevel = 3
    refreshMarket(source, rng)
    expect(source.buyPrice.gems).toBeGreaterThan(0)
    expect(source.sellPrice.gems).toBe(0)

    // A plain low-tech planet without the resource: no gem trade at all.
    const plain = structuredClone(g.systems[0])
    plain.specialResource = 'none'
    plain.techLevel = 2
    refreshMarket(plain, rng)
    expect(plain.buyPrice.gems).toBe(0)
    expect(plain.sellPrice.gems).toBe(0)
  })
})

describe('crew / mercenaries', () => {
  it('hiring a mercenary raises effective skills and daily wages', () => {
    const g = newGame({ commanderName: 'Test', seed: 21 })
    g.skills = { pilot: 5, fighter: 5, trader: 5, engineer: 5, electrician: 5 }
    g.ship.type = 'bumblebee' // has spare crew quarters
    g.systems[g.currentSystem].mercenaryIds = ['nox'] // fighter 10
    const hired = hireMercenary(g, 'nox')
    expect(hired.ok).toBe(true)
    expect(g.ship.crew).toContain('nox')
    // With two hands aboard, Nox takes the guns and the commander the helm.
    expect(effectiveSkills(g).fighter).toBe(10)
    expect(crewWages(g)).toBeGreaterThan(0)

    const fired = fireMercenary(g, 'nox')
    expect(fired.ok).toBe(true)
    expect(g.ship.crew).not.toContain('nox')
    expect(crewWages(g)).toBe(0)
  })

  it('cannot hire without free quarters (the Flea has none)', () => {
    const g = newGame({ commanderName: 'Test', seed: 22 })
    g.systems[g.currentSystem].mercenaryIds = ['pax']
    // The Flea has a single berth — the commander's own.
    const res = hireMercenary(g, 'pax')
    expect(res.ok).toBe(false)
  })
})

describe('equipment', () => {
  it('a hull upgrade raises max and current hull, and is capped', () => {
    const g = newGame({ commanderName: 'Test', seed: 81 })
    g.credits = 200000
    const baseMax = maxHull(g.ship)
    const hp0 = g.ship.hull
    const res = buyHullUpgrade(g)
    expect(res.ok).toBe(true)
    expect(maxHull(g.ship)).toBe(baseMax + HULL_UPGRADE_AMOUNT)
    expect(g.ship.hull).toBe(hp0 + HULL_UPGRADE_AMOUNT)
    expect(g.ship.hullUpgrades).toBe(1)

    for (let i = 0; i < MAX_HULL_UPGRADES + 3; i++) buyHullUpgrade(g)
    expect(g.ship.hullUpgrades).toBe(MAX_HULL_UPGRADES)
    expect(buyHullUpgrade(g).ok).toBe(false) // capped
  })

  it('fuelCompactor increases max fuel; selling a weapon refunds credits', () => {
    const g = newGame({ commanderName: 'Test', seed: 31 })
    const baseFuel = maxFuel(g.ship)
    g.ship.gadgets.push('fuelCompactor')
    expect(maxFuel(g.ship)).toBeGreaterThan(baseFuel)

    // Buy then sell a weapon (Gnat has one weapon slot, starts with a pulse).
    g.ship.weapons = []
    g.credits = 100000
    expect(buyWeapon(g, 'beam').ok).toBe(true)
    const before = g.credits
    expect(sellWeapon(g, 0).ok).toBe(true)
    expect(g.credits).toBeGreaterThan(before)
    expect(g.ship.weapons.length).toBe(0)
  })
})

describe('quests', () => {
  it('delivery hands in at the target (never at the giver) and pays the reward', () => {
    const g = newGame({ commanderName: 'Test', seed: 41 })
    const giver = g.currentSystem
    const target = g.systems.find((s) => s.id !== giver)!
    const quest: Quest = {
      id: 'test-delivery',
      type: 'delivery',
      giverSystem: giver,
      targetSystem: target.id,
      reward: 1500,
      status: 'offered'
    }
    acceptQuest(g, quest)
    const before = g.credits

    // Cannot be handed in at the giver planet.
    expect(canTurnIn(g, quest)).toBe(false)

    // At the destination it can be handed in manually.
    g.currentSystem = target.id
    expect(canTurnIn(g, quest)).toBe(true)
    const done = turnInQuest(g, 'test-delivery')
    expect(done?.id).toBe('test-delivery')
    expect(g.credits).toBe(before + 1500)
    expect(g.quests.find((q) => q.id === 'test-delivery')?.status).toBe('completed')
  })

  it('relief requires the goods in the hold before it can be handed in', () => {
    const g = newGame({ commanderName: 'Test', seed: 42 })
    const target = g.systems.find((s) => s.id !== g.currentSystem)!
    const quest: Quest = {
      id: 'test-relief',
      type: 'relief',
      giverSystem: g.currentSystem,
      targetSystem: target.id,
      reward: 3000,
      status: 'offered',
      good: 'medicine',
      amount: 3
    }
    acceptQuest(g, quest)
    g.currentSystem = target.id

    // At the target but without the goods: cannot hand in.
    expect(canTurnIn(g, quest)).toBe(false)
    expect(turnInQuest(g, 'test-relief')).toBeNull()

    // With the goods, it completes and consumes them.
    g.ship.cargo.medicine = 5
    const before = g.credits
    expect(canTurnIn(g, quest)).toBe(true)
    expect(turnInQuest(g, 'test-relief')).not.toBeNull()
    expect(g.credits).toBe(before + 3000)
    expect(g.ship.cargo.medicine).toBe(2)
  })

  it('passenger hands in at the destination', () => {
    const g = newGame({ commanderName: 'Test', seed: 44 })
    const target = g.systems.find((s) => s.id !== g.currentSystem)!
    const quest: Quest = {
      id: 'test-passenger',
      type: 'passenger',
      giverSystem: g.currentSystem,
      targetSystem: target.id,
      reward: 2000,
      status: 'offered',
      passengerName: 'Envoy Sarn'
    }
    acceptQuest(g, quest)
    const before = g.credits
    g.currentSystem = target.id
    expect(canTurnIn(g, quest)).toBe(true)
    expect(turnInQuest(g, 'test-passenger')?.id).toBe('test-passenger')
    expect(g.credits).toBe(before + 2000)
  })

  it('smuggle requires the contraband in the hold and consumes it', () => {
    const g = newGame({ commanderName: 'Test', seed: 45 })
    const target = g.systems.find((s) => s.id !== g.currentSystem)!
    const quest: Quest = {
      id: 'test-smuggle',
      type: 'smuggle',
      giverSystem: g.currentSystem,
      targetSystem: target.id,
      reward: 5000,
      status: 'offered',
      good: 'firearms',
      amount: 3
    }
    acceptQuest(g, quest)
    g.currentSystem = target.id
    expect(canTurnIn(g, quest)).toBe(false)
    g.ship.cargo.firearms = 4
    const before = g.credits
    expect(turnInQuest(g, 'test-smuggle')).not.toBeNull()
    expect(g.credits).toBe(before + 5000)
    expect(g.ship.cargo.firearms).toBe(1)
  })

  it('fetch hands in when the goods are returned to the giver system', () => {
    const g = newGame({ commanderName: 'Test', seed: 46 })
    const giver = g.currentSystem
    const quest: Quest = {
      id: 'test-fetch',
      type: 'fetch',
      giverSystem: giver,
      targetSystem: giver, // must return here
      reward: 1800,
      status: 'offered',
      good: 'ore',
      amount: 4
    }
    acceptQuest(g, quest)
    // Away from the giver: cannot hand in.
    const elsewhere = g.systems.find((s) => s.id !== giver)!
    g.currentSystem = elsewhere.id
    expect(canTurnIn(g, quest)).toBe(false)
    // Return with the goods.
    g.currentSystem = giver
    g.ship.cargo.ore = 4
    const before = g.credits
    expect(turnInQuest(g, 'test-fetch')).not.toBeNull()
    expect(g.credits).toBe(before + 1800)
    expect(g.ship.cargo.ore).toBe(0)
  })

  it('cargo-backed board quests always pay more than the goods cost', () => {
    const g = newGame({ commanderName: 'Test', seed: 84 })
    g.ship.type = 'centipede' // roomy hold so bulk contracts are valid
    let checked = 0
    for (let i = 0; i < 200; i++) {
      const board = generateQuestBoard(g, new Rng((i * 2654435761 + 5) >>> 0))
      for (const q of board) {
        const need = questSupply(q)
        if (!need) continue
        const cost = need.amount * questSupplyUnitPrice(g, need.good)
        expect(q.reward).toBeGreaterThan(cost)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('cannot accept a board quest when already at the active-quest cap', () => {
    const g = newGame({ commanderName: 'Test', seed: 85 })
    const board = generateQuestBoard(g, new Rng(1))
    g.systems[g.currentSystem].questBoard = board
    for (let i = 0; i < 5; i++) {
      g.quests.push({
        id: `dummy${i}`,
        type: 'bounty',
        giverSystem: g.currentSystem,
        targetSystem: g.systems[1].id,
        reward: 1000,
        status: 'active',
        bountyName: 'X'
      })
    }
    expect(acceptBoardQuest(g, board[0].id).ok).toBe(false)
  })

  it('job board postings can be accepted and move into active quests', () => {
    const g = newGame({ commanderName: 'Test', seed: 48 })
    const board = generateQuestBoard(g, new Rng(123))
    expect(board.length).toBeGreaterThan(0)
    g.systems[g.currentSystem].questBoard = board
    const posting = board[0]
    const res = acceptBoardQuest(g, posting.id)
    expect(res.ok).toBe(true)
    expect(g.quests.some((q) => q.id === posting.id && q.status === 'active')).toBe(true)
    // Removed from the board once taken.
    expect(g.systems[g.currentSystem].questBoard.some((q) => q.id === posting.id)).toBe(false)
  })

  it('bounty completion pays reward and raises reputation', () => {
    const g = newGame({ commanderName: 'Test', seed: 43 })
    const quest: Quest = {
      id: 'test-bounty',
      type: 'bounty',
      giverSystem: g.currentSystem,
      targetSystem: g.systems[1].id,
      reward: 4000,
      status: 'offered',
      bountyName: 'Vex'
    }
    acceptQuest(g, quest)
    const before = g.credits
    const rep = g.record.reputation
    const q = completeBounty(g, 'test-bounty')
    expect(q).not.toBeNull()
    expect(g.credits).toBe(before + 4000)
    expect(g.record.reputation).toBeGreaterThan(rep)
  })

  it('an active quest can be abandoned and leaves the journal', () => {
    const g = newGame({ commanderName: 'Test', seed: 49 })
    const quest: Quest = {
      id: 'test-abandon',
      type: 'delivery',
      giverSystem: g.currentSystem,
      targetSystem: g.systems[1].id,
      reward: 1000,
      status: 'offered'
    }
    acceptQuest(g, quest)
    expect(g.quests.some((q) => q.id === 'test-abandon')).toBe(true)

    const res = abandonQuest(g, 'test-abandon')
    expect(res.ok).toBe(true)
    expect(g.quests.some((q) => q.id === 'test-abandon')).toBe(false)
    // Abandoning twice (or a non-active quest) fails.
    expect(abandonQuest(g, 'test-abandon').ok).toBe(false)
  })

  it('buys a cargo quest\'s required goods on the spot', () => {
    const g = newGame({ commanderName: 'Test', seed: 47 })
    g.credits = 100000
    const target = g.systems.find((s) => s.id !== g.currentSystem)!
    const quest: Quest = {
      id: 'test-supply',
      type: 'relief',
      giverSystem: g.currentSystem,
      targetSystem: target.id,
      reward: 3000,
      status: 'offered',
      good: 'medicine',
      amount: 4
    }
    acceptQuest(g, quest)
    expect(questSupplyMissing(g, quest)).toBe(4)

    const before = g.credits
    const res = buyQuestSupplies(g, quest)
    expect(res.ok).toBe(true)
    expect(g.ship.cargo.medicine).toBe(4)
    expect(g.credits).toBeLessThan(before)
    expect(questSupplyMissing(g, quest)).toBe(0)

    // Nothing left to buy once the hold already covers the requirement.
    expect(buyQuestSupplies(g, quest).ok).toBe(false)
  })
})

describe('data integrity', () => {
  it('every ship type has a complete, sane stat block', () => {
    for (const id of SHIP_TYPE_IDS) {
      const s = SHIP_TYPES[id]
      expect(s.id).toBe(id)
      expect(s.price).toBeGreaterThan(0)
      expect(s.hullStrength).toBeGreaterThan(0)
      expect(s.fuelTanks).toBeGreaterThan(0)
      expect(s.crewQuarters).toBeGreaterThanOrEqual(1)
      // Every hull can mount at least one weapon, shield and gadget.
      expect(s.weaponSlots).toBeGreaterThanOrEqual(1)
      expect(s.shieldSlots).toBeGreaterThanOrEqual(1)
      expect(s.gadgetSlots).toBeGreaterThanOrEqual(1)
    }
    for (const id of ['dragonfly', 'locust', 'mantis', 'centipede', 'scorpion', 'widow'] as const) {
      expect(SHIP_TYPE_IDS).toContain(id)
    }
  })

  it('every mercenary has four skills and a positive wage', () => {
    for (const id of MERCENARY_IDS) {
      const m = MERCENARIES[id]
      expect(m.id).toBe(id)
      expect(m.wage).toBeGreaterThan(0)
      for (const k of ['pilot', 'fighter', 'trader', 'engineer'] as const) {
        expect(m.skills[k]).toBeGreaterThanOrEqual(0)
      }
    }
    expect(MERCENARY_IDS).toContain('zane')
  })
})

describe('encounter kinds', () => {
  it('standing down to a bounty hunter means prison, not a ransom', () => {
    const g = newGame({ commanderName: 'Test', seed: 72 })
    g.credits = 10000
    g.record.policeRecord = -4 // notoriety 4
    g.ship.cargo.narcotics = 3
    const dayBefore = g.day
    const enc = testEncounter('bountyHunter')
    resolveRound(g, enc, 'surrender', new Rng(1))

    expect(enc.status).toBe('playerArrested')
    // Sentence: 5 base + 2 per notoriety point; fine 1000 + 500 per point.
    expect(g.day).toBe(dayBefore + 13)
    expect(g.credits).toBe(10000 - 3000)
    expect(g.ship.cargo.narcotics).toBe(0) // contraband seized on booking
    expect(g.record.policeRecord).toBe(0) // time served wipes the record
  })

  it('surrendering to pirates costs the cargo but leaves the ship flying', () => {
    const g = newGame({ commanderName: 'Test', seed: 78 })
    g.ship.cargo.furs = 4
    const enc = testEncounter('pirate')
    resolveRound(g, enc, 'surrender', new Rng(1))
    expect(enc.status).toBe('playerSurrendered')
    expect(g.ship.cargo.furs).toBe(0)
    expect(enc.messages.some((m) => m.key === 'encounter.pirate.released')).toBe(true)
  })

  it('a corruptible bounty hunter can be bribed', () => {
    const g = newGame({ commanderName: 'Test', seed: 73 })
    g.credits = 10000
    const enc = testEncounter('bountyHunter')
    enc.bribeCost = 500
    resolveRound(g, enc, 'bribe', new Rng(1))
    expect(enc.status).toBe('bribed')
    expect(g.credits).toBe(9500)
  })

  it('destroying an alien vessel raises combat reputation', () => {
    const g = newGame({ commanderName: 'Test', seed: 74 })
    g.skills.fighter = 13 // near-certain hits
    const enc = testEncounter('alien', { hull: 1, maxHull: 1, pilot: 0, weaponPower: 0 })
    const repBefore = g.record.reputation
    const rng = new Rng(5)
    let guard = 0
    while (enc.status === 'ongoing' && guard++ < 100) resolveRound(g, enc, 'attack', rng)
    expect(enc.status).toBe('oppDestroyed')
    expect(g.record.reputation).toBeGreaterThan(repBefore)
  })

  it('a fleet advances ship-by-ship and drops loot on each kill', () => {
    const g = newGame({ commanderName: 'Test', seed: 80 })
    g.skills.fighter = 13 // near-certain hits
    g.ship.hull = 500 // survive comfortably
    const reserve = testEncounter('pirate', {
      hull: 1,
      maxHull: 1,
      weaponPower: 0,
      pilot: 0
    }).opponent
    const enc = testEncounter('pirate', {
      hull: 1,
      maxHull: 1,
      weaponPower: 0,
      pilot: 0,
      cargo: { ...emptyCargo(), water: 2 }
    })
    enc.reserves = [reserve]
    enc.fleetSize = 2

    const rng = new Rng(9)
    let guard = 0
    while (enc.defeated < 1 && guard++ < 100) resolveRound(g, enc, 'attack', rng)
    // First ship down: the reserve steps up and the fight continues.
    expect(enc.defeated).toBe(1)
    expect(enc.status).toBe('ongoing')
    expect(g.ship.cargo.water).toBe(2) // loot from the first wreck

    guard = 0
    while (enc.status === 'ongoing' && guard++ < 100) resolveRound(g, enc, 'attack', rng)
    expect(enc.status).toBe('oppDestroyed')
    expect(enc.defeated).toBe(2)
  })

  it('a fatal blow with an escape pod flags survival, not permanent death', () => {
    const g = newGame({ commanderName: 'Test', seed: 77 })
    g.ship.hull = 5
    g.ship.escapePod = true
    g.skills.pilot = 0 // makes the enemy hit reliably
    // An unkillable, hard-hitting opponent guarantees the player goes down.
    const enc = testEncounter('pirate', {
      hull: 99999,
      maxHull: 99999,
      weaponPower: 9999,
      fighter: 12,
      pilot: 5
    })
    const rng = new Rng(3)
    let guard = 0
    while (enc.status === 'ongoing' && guard++ < 200) resolveRound(g, enc, 'attack', rng)
    expect(enc.status).toBe('playerDestroyed')
    expect(g.ship.hull).toBeLessThanOrEqual(0)
    // The engine keeps the pod flag set; the store reads it to grant survival.
    expect(g.ship.escapePod).toBe(true)
    expect(enc.messages.some((m) => m.key === 'encounter.escapePod')).toBe(true)
  })
})

describe('crew stations and manning', () => {
  it('a solo Flea pilot is not penalised — the hull is built for one', () => {
    const g = newGame({ commanderName: 'Test', seed: 400 })
    expect(crewCount(g)).toBe(1)
    expect(crewShortfall(g)).toBe(0)
    expect(crewLoad(g)).toBe(1)
    // All five commander skills still come through at full value.
    const eff = effectiveSkills(g)
    expect(eff.pilot).toBe(5)
    expect(eff.fighter).toBe(5)
    expect(eff.engineer).toBe(5)
    expect(eff.electrician).toBe(5)
  })

  it('one hand in a capital hull is stretched thin', () => {
    const g = newGame({ commanderName: 'Test', seed: 401 })
    g.ship.type = 'atlas'
    expect(minCrew(g)).toBe(7)
    expect(crewShortfall(g)).toBe(6)
    expect(crewLoad(g)).toBeCloseTo(7, 5)
    // Stations nobody can reach are worked at a heavy penalty.
    const posts = assignRoles(g)
    const covered = CREW_ROLES.filter((r) => posts[r].covered)
    expect(covered.length).toBe(3) // one hand can properly stand one watch
    expect(effectiveSkills(g).fighter).toBeLessThan(5)
  })

  it('specialists take the stations they are best at', () => {
    const g = newGame({ commanderName: 'Test', seed: 402 })
    g.ship.type = 'grasshopper' // large: four berths
    g.ship.crew = ['nox', 'wren', 'dex'] // gunner, electrician, mechanic
    const posts = assignRoles(g)
    expect(posts.gunner.hand?.id).toBe('nox')
    expect(posts.electrician.hand?.id).toBe('wren')
    expect(posts.mechanic.hand?.id).toBe('dex')
    expect(posts.pilot.hand?.kind).toBe('commander')
    for (const role of CREW_ROLES) expect(posts[role].covered).toBe(false)
  })

  it('an electrician with no mechanic aboard works both posts', () => {
    const g = newGame({ commanderName: 'Test', seed: 403 })
    g.ship.type = 'gnat' // small: two berths, minimum crew of two
    g.ship.crew = ['wren'] // electrician 9, engineer 7
    const posts = assignRoles(g)
    expect(posts.electrician.hand?.id).toBe('wren')
    // Two hands, four posts: the other two are covered by double duty.
    const covered = CREW_ROLES.filter((r) => posts[r].covered)
    expect(covered.length).toBe(2)
    expect(posts[covered[0]].hand).not.toBeNull()
  })

  it('leaving a station unmanned drives its incident risk up', () => {
    const solo = newGame({ commanderName: 'Test', seed: 404 })
    solo.ship.type = 'atlas'
    const crewed = newGame({ commanderName: 'Test', seed: 404 })
    crewed.ship.type = 'atlas'
    crewed.ship.crew = ['orin', 'nox', 'sol', 'wren', 'juno', 'pax']
    expect(roleRisk(solo, 'electrician')).toBeGreaterThan(roleRisk(crewed, 'electrician'))
    expect(roleRisk(crewed, 'electrician')).toBeLessThan(0.01)
  })

  it('a neglected ship eventually has an accident, and it costs something', () => {
    const g = newGame({ commanderName: 'Test', seed: 405 })
    g.ship.type = 'atlas' // seven hands needed, flying with one
    g.skills = { pilot: 1, fighter: 1, trader: 1, engineer: 1, electrician: 1 }
    g.ship.hull = 400
    g.ship.cargo.water = 20
    g.ship.fuel = 12

    const rng = new Rng(5)
    let incident = null
    for (let i = 0; i < 200 && !incident; i++) incident = rollCrewIncident(g, rng)
    expect(incident).not.toBeNull()
    expect(CREW_ROLES).toContain(incident!.role)
    // Whatever happened, it cost hull, cargo or fuel.
    const lost = g.ship.hull < 400 || g.ship.cargo.water < 20 || g.ship.fuel < 12
    expect(lost).toBe(true)
  })

  it('the engineering watch patches hull every day underway', () => {
    const g = newGame({ commanderName: 'Test', seed: 406 })
    g.ship.type = 'grasshopper'
    g.ship.crew = ['sol'] // engineer 9
    g.ship.hull = 10
    expect(crewRepairPerDay(g)).toBeGreaterThan(0)
    advanceDay(g)
    expect(g.ship.hull).toBeGreaterThan(10)
  })

  it('running repairs never overshoot the hull maximum', () => {
    const g = newGame({ commanderName: 'Test', seed: 407 })
    g.ship.type = 'grasshopper'
    g.ship.crew = ['sol']
    g.ship.hull = maxHull(g.ship)
    advanceDay(g)
    expect(g.ship.hull).toBe(maxHull(g.ship))
  })
})

describe('robot crew', () => {
  it('costs like a ship, draws no wage, and stands a watch', () => {
    const g = newGame({ commanderName: 'Test', seed: 410 })
    g.ship.type = 'grasshopper'
    g.credits = 200000
    g.systems[g.currentSystem].techLevel = 7
    const before = g.credits

    expect(buyRobot(g, 'spark').ok).toBe(true)
    expect(shipRobots(g)).toEqual(['spark'])
    expect(g.credits).toBeLessThan(before)
    expect(crewWages(g)).toBe(0) // androids are never paid
    // The power-systems unit takes the post it was built for.
    expect(assignRoles(g).electrician.hand?.id).toBe('spark')
  })

  it('burns fuel every day instead of wages', () => {
    const g = newGame({ commanderName: 'Test', seed: 411 })
    g.ship.type = 'grasshopper'
    g.ship.robots = ['wrench']
    g.ship.fuel = 10
    for (let i = 0; i < 3; i++) advanceDay(g)
    expect(g.ship.fuel).toBeLessThan(10)
  })

  it('goes dormant on a dry tank and stops standing its watch', () => {
    const g = newGame({ commanderName: 'Test', seed: 412 })
    g.ship.type = 'grasshopper'
    g.ship.robots = ['helm'] // pilot 10
    g.ship.fuel = 5
    expect(robotsPowered(g)).toBe(true)
    expect(effectiveSkills(g).pilot).toBe(10)

    g.ship.fuel = 0
    expect(robotsPowered(g)).toBe(false)
    expect(crewCount(g)).toBe(1) // the commander alone
    expect(effectiveSkills(g).pilot).toBeLessThan(10)
    // The berth stays occupied even while the unit is asleep.
    expect(berthsUsed(g)).toBe(2)
  })

  it('takes a berth like any other hand', () => {
    const g = newGame({ commanderName: 'Test', seed: 413 })
    g.ship.type = 'gnat' // two berths: commander + one
    g.credits = 200000
    g.systems[g.currentSystem].techLevel = 7
    expect(buyRobot(g, 'utility').ok).toBe(true)
    expect(freeQuarters(g.ship)).toBe(0)
    g.systems[g.currentSystem].mercenaryIds = ['pax']
    expect(hireMercenary(g, 'pax').ok).toBe(false) // no room left
  })
})

describe('hiring hall', () => {
  it('offers several hands, each advertising a trade', () => {
    const g = newGame({ commanderName: 'Test', seed: 420 })
    const roster = generateCrewRoster(g, new Rng(2))
    expect(roster.length).toBeGreaterThan(0)
    for (const id of roster) {
      expect(MERCENARIES[id]).toBeDefined()
      expect(PROFESSIONS).toContain(MERCENARIES[id].profession)
    }
    // No duplicates in one hall.
    expect(new Set(roster).size).toBe(roster.length)
  })

  it('never offers someone already in your crew', () => {
    const g = newGame({ commanderName: 'Test', seed: 421 })
    g.ship.crew = ['nox', 'orin']
    for (let seed = 1; seed < 20; seed++) {
      const roster = generateCrewRoster(g, new Rng(seed))
      expect(roster).not.toContain('nox')
      expect(roster).not.toContain('orin')
    }
  })

  it('covers every profession across the roster', () => {
    const seen = new Set(MERCENARY_IDS.map((id) => MERCENARIES[id].profession))
    for (const p of PROFESSIONS) expect(seen).toContain(p)
  })

  it('a dismissed hand goes back into the local hall', () => {
    const g = newGame({ commanderName: 'Test', seed: 422 })
    g.ship.type = 'grasshopper'
    g.systems[g.currentSystem].mercenaryIds = ['pax', 'mira']
    expect(hireMercenary(g, 'pax').ok).toBe(true)
    expect(g.systems[g.currentSystem].mercenaryIds).not.toContain('pax')
    expect(fireMercenary(g, 'pax').ok).toBe(true)
    expect(g.systems[g.currentSystem].mercenaryIds).toContain('pax')
  })
})

describe('convoy escort contracts', () => {
  /** Kit the player out with a hull the convoy will actually sign on. */
  function militaryEscort(g: ReturnType<typeof newGame>): void {
    g.ship.type = 'mosquito' // medium military hull
    g.ship.weapons = ['military', 'military']
    g.ship.shields = ['energy']
    g.ship.shieldPoints = [0] // the convoy tender tops these up between legs
    g.ship.hull = 5000 // survive the run comfortably
    g.skills.fighter = 13
  }

  function escortQuest(g: ReturnType<typeof newGame>): Quest {
    const q: Quest = {
      id: 'esc1',
      type: 'escort',
      giverSystem: g.currentSystem,
      targetSystem: (g.currentSystem + 1) % g.systems.length,
      reward: 3000,
      status: 'offered'
    }
    acceptQuest(g, q)
    return q
  }

  it('turns away a hull that is not a gunship', () => {
    const g = newGame({ commanderName: 'Test', seed: 300 })
    const q = escortQuest(g)
    // A Gnat is civilian with a single pulse laser.
    expect(escortShipProblem(g)).toBe('error.escortNeedsMilitary')
    expect(runEscort(g, q.id, new Rng(1)).ok).toBe(false)

    g.ship.type = 'mosquito'
    expect(escortShipProblem(g)).toBe('error.escortNeedsWeapons')

    g.ship.weapons = ['pulse', 'pulse']
    expect(escortShipProblem(g)).toBe('error.escortNeedsShield')

    g.ship.shields = ['energy']
    g.ship.shieldPoints = [0]
    expect(escortShipProblem(g)).toBeNull()
    expect(canEscort(g)).toBe(true)
  })

  it('forms up only at the system that posted the contract', () => {
    const g = newGame({ commanderName: 'Test', seed: 301 })
    militaryEscort(g)
    const q = escortQuest(g)
    g.currentSystem = q.targetSystem
    const res = runEscort(g, q.id, new Rng(1))
    expect(res.ok).toBe(false)
    expect(res.error).toBe('error.escortNotHere')
  })

  it('runs the convoy through, docks it and pays out', () => {
    const g = newGame({ commanderName: 'Test', seed: 302 })
    militaryEscort(g)
    const q = escortQuest(g)
    const creditsBefore = g.credits
    const dayBefore = g.day

    const res = runEscort(g, q.id, new Rng(7))
    expect(res.ok).toBe(true)
    const run = res.run!
    expect(run.destroyed).toBe(false)
    expect(run.legs.length).toBe(escortLegs(g, q))
    // One day per leg, and the convoy ends up at its destination.
    expect(g.day).toBe(dayBefore + run.legs.length)
    expect(g.currentSystem).toBe(q.targetSystem)
    expect(g.systems[q.targetSystem].visited).toBe(true)
    // Contract fee plus danger pay for anything shot down on the way.
    expect(run.dangerPay).toBe(run.kills * ESCORT_KILL_BONUS)
    expect(g.credits).toBe(creditsBefore + q.reward + run.dangerPay)
    expect(g.quests.find((x) => x.id === q.id)?.status).toBe('completed')
  })

  it('logs every leg, and command decides each engagement', () => {
    const g = newGame({ commanderName: 'Test', seed: 303 })
    militaryEscort(g)
    const q = escortQuest(g)
    const run = runEscort(g, q.id, new Rng(11)).run!

    for (const leg of run.legs) expect(leg.messages.length).toBeGreaterThan(0)
    // Every contact carries an order; the player is never asked to choose.
    for (const leg of run.legs.filter((l) => l.kind)) {
      expect(leg.order).toBeDefined()
      expect(leg.messages.some((m) => m.key.startsWith('escort.order.'))).toBe(true)
    }
    // Traders and patrols are waved past rather than shot at.
    for (const leg of run.legs.filter((l) => l.kind === 'trader')) {
      expect(leg.order).toBe('holdFire')
      expect(leg.kills).toBe(0)
    }
    for (const leg of run.legs.filter((l) => l.kind === 'police')) {
      expect(leg.order).toBe('standDown')
    }
  })

  it('escort contracts are never handed in over the counter', () => {
    const g = newGame({ commanderName: 'Test', seed: 304 })
    militaryEscort(g)
    const q = escortQuest(g)
    g.currentSystem = q.targetSystem
    expect(canTurnIn(g, q)).toBe(false)
    expect(turnInQuest(g, q.id)).toBeNull()
  })

  it('a run ends the moment the escort is destroyed, unpaid', () => {
    // Search seeds for a run where the (paper-thin) escort actually dies.
    for (let seed = 1; seed < 60; seed++) {
      const g = newGame({ commanderName: 'Test', seed: 305 })
      militaryEscort(g)
      g.ship.hull = 1 // a single hit finishes the ship
      g.skills.pilot = 0
      const q = escortQuest(g)
      const creditsBefore = g.credits

      const run = runEscort(g, q.id, new Rng(seed)).run!
      if (!run.destroyed) continue

      expect(g.currentSystem).toBe(q.giverSystem) // never made port
      expect(g.credits).toBe(creditsBefore) // and never got paid
      expect(g.quests.find((x) => x.id === q.id)?.status).toBe('active')
      expect(run.dangerPay).toBe(0)
      expect(run.legs[run.legs.length - 1].messages.some((m) => m.key === 'escort.lost')).toBe(true)
      return
    }
    throw new Error('no seed produced a destroyed escort run')
  })
})

describe('market contract hints', () => {
  it('adds up what active contracts want and what is already aboard', () => {
    const g = newGame({ commanderName: 'Test', seed: 310 })
    const other = (g.currentSystem + 1) % g.systems.length
    acceptQuest(g, {
      id: 'r1',
      type: 'relief',
      giverSystem: g.currentSystem,
      targetSystem: other,
      reward: 500,
      status: 'offered',
      good: 'water',
      amount: 5
    })
    acceptQuest(g, {
      id: 'r2',
      type: 'relief',
      giverSystem: g.currentSystem,
      targetSystem: other,
      reward: 500,
      status: 'offered',
      good: 'water',
      amount: 3
    })
    g.ship.cargo.water = 2

    const demand = questDemand(g)
    expect(demand.water).toEqual({ required: 8, have: 2, missing: 6, targets: [other] })
    // Goods no contract asks for are absent entirely.
    expect(demand.robots).toBeUndefined()
  })

  it('never counts more cargo than the contracts call for', () => {
    const g = newGame({ commanderName: 'Test', seed: 311 })
    acceptQuest(g, {
      id: 'f1',
      type: 'fetch',
      giverSystem: g.currentSystem,
      targetSystem: g.currentSystem,
      reward: 500,
      status: 'offered',
      good: 'ore',
      amount: 4
    })
    g.ship.cargo.ore = 10
    const demand = questDemand(g)
    expect(demand.ore?.have).toBe(4)
    expect(demand.ore?.missing).toBe(0)
  })
})

describe('contract cargo must be hauled in', () => {
  /** A relief contract for `amount` water, already accepted and due here. */
  function reliefQuest(g: ReturnType<typeof newGame>, amount: number): Quest {
    const q: Quest = {
      id: `relief${amount}${g.quests.length}`,
      type: 'relief',
      giverSystem: (g.currentSystem + 1) % g.systems.length,
      targetSystem: g.currentSystem,
      reward: 1000,
      status: 'offered',
      good: 'water',
      amount
    }
    acceptQuest(g, q)
    return q
  }

  it('goods bought at the delivery point do not settle the contract', () => {
    const g = newGame({ commanderName: 'Test', seed: 200 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.qty.water = 50
    g.credits = 10000

    // Bought here *before* signing anything, so the delivery embargo does not
    // apply yet — but the units are still local and cannot settle a job due here.
    buyGood(g, 'water', 5)
    const q = reliefQuest(g, 5)

    expect(g.ship.cargo.water).toBe(5) // the hold is full enough…
    expect(deliverableUnits(g, 'water')).toBe(0) // …but none of it was hauled in
    expect(canTurnIn(g, q)).toBe(false)
    expect(turnInQuest(g, q.id)).toBeNull()
  })

  it('goods hauled in from elsewhere settle it', () => {
    const g = newGame({ commanderName: 'Test', seed: 201 })
    const q = reliefQuest(g, 5)
    g.ship.cargo.water = 5 // arrived carrying it
    expect(deliverableUnits(g, 'water')).toBe(5)
    expect(canTurnIn(g, q)).toBe(true)
    expect(turnInQuest(g, q.id)).not.toBeNull()
  })

  it('handing in one run does not free locally bought goods for the next', () => {
    const g = newGame({ commanderName: 'Test', seed: 202 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.qty.water = 50
    g.credits = 10000

    // Five topped up here before signing, then two contracts taken on.
    buyGood(g, 'water', 5)
    const first = reliefQuest(g, 5)
    const second = reliefQuest(g, 5)
    // Plus five that were actually hauled in — enough for one of the two.
    g.ship.cargo.water += 5
    expect(deliverableUnits(g, 'water')).toBe(5)

    expect(turnInQuest(g, first.id)).not.toBeNull()

    // The five bought here are still aboard, and still cannot settle anything.
    expect(g.ship.cargo.water).toBe(5)
    expect(deliverableUnits(g, 'water')).toBe(0)
    expect(canTurnIn(g, second)).toBe(false)
    expect(turnInQuest(g, second.id)).toBeNull()
  })

  it('a supply contract cannot be filled from the giver\'s own market', () => {
    const g = newGame({ commanderName: 'Test', seed: 203 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.ore = 20
    sys.qty.ore = 50
    g.credits = 10000
    const q: Quest = {
      id: 'fetch1',
      type: 'fetch',
      giverSystem: g.currentSystem,
      targetSystem: g.currentSystem, // fetch quests are handed back to the giver
      reward: 5000,
      status: 'offered',
      good: 'ore',
      amount: 4
    }
    acceptQuest(g, q)

    // Neither the market nor the supply shortcut sells the goods here: they
    // could never settle the contract, so taking money for them was a trap.
    const purse = g.credits
    expect(buyQuestSupplies(g, q).error).toBe('error.contractEmbargo')
    expect(buyGood(g, 'ore', 4).error).toBe('error.contractEmbargo')
    expect(g.credits).toBe(purse)
    expect(g.ship.cargo.ore).toBe(0)
    expect(canTurnIn(g, q)).toBe(false)
  })

  it('arriving somewhere clears local sourcing', () => {
    const g = newGame({ commanderName: 'Test', seed: 204 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 5
    sys.qty.water = 50
    g.credits = 10000
    buyGood(g, 'water', 4)
    expect(deliverableUnits(g, 'water')).toBe(0)

    // Fly anywhere in range: the cargo has now been hauled.
    const from = g.systems[g.currentSystem]
    const target = g.systems.find((s) => s.id !== from.id && systemDistance(from, s) <= g.ship.fuel)
    expect(target).toBeDefined()
    if (!target) return
    expect(warp(g, target.id).ok).toBe(true)
    expect(deliverableUnits(g, 'water')).toBe(4)
  })

  it('cargo taken in space counts, cargo mined at this planet does not', () => {
    const g = newGame({ commanderName: 'Test', seed: 205 })
    // Salvage/plunder arrives with the ship and is deliverable.
    g.ship.cargo.ore += 3
    expect(deliverableUnits(g, 'ore')).toBe(3)

    // Mining at the local site is sourcing it here, same as buying it here.
    const sys = g.systems[g.currentSystem]
    sys.mineSite = { kind: 'asteroidField', resource: 'ore', richness: 5 }
    const res = mineOnce(g, new Rng(3))
    expect(res.ok).toBe(true)
    expect(g.ship.cargo.ore).toBeGreaterThan(3)
    expect(deliverableUnits(g, 'ore')).toBe(3)
  })
})

describe('tractor beams and escape', () => {
  it('only heavier hulls can get a lock, and a pack locks on more readily', () => {
    const g = newGame({ commanderName: 'Test', seed: 90 })
    g.ship.type = 'flea' // small hull
    g.skills.pilot = 0 // keep the pilot bonus out of the comparison

    const lone = testEncounter('pirate', { shipType: 'atlas' }) // capital, alone
    const pack = testEncounter('pirate', { shipType: 'atlas' })
    pack.reserves = [testEncounter('pirate', { shipType: 'atlas' }).opponent]
    pack.fleetSize = 2

    expect(tractorChance(g, pack)).toBeGreaterThan(tractorChance(g, lone))

    // Same size or smaller: nothing to tow with.
    const peer = testEncounter('pirate', { shipType: 'flea' })
    peer.reserves = [testEncounter('pirate', { shipType: 'flea' }).opponent]
    expect(tractorChance(g, peer)).toBe(0)

    // A big ship being chased by small ones is never the one getting towed.
    g.ship.type = 'atlas'
    expect(tractorChance(g, pack)).toBe(0)
  })

  it('traders and police never deploy a tractor beam', () => {
    const g = newGame({ commanderName: 'Test', seed: 91 })
    g.ship.type = 'flea'
    for (const kind of ['trader', 'police'] as EncounterKind[]) {
      const enc = testEncounter(kind, { shipType: 'atlas' })
      enc.reserves = [testEncounter(kind, { shipType: 'atlas' }).opponent]
      expect(tractorChance(g, enc)).toBe(0)
    }
  })

  it('a lock must be broken before the player can run', () => {
    const g = newGame({ commanderName: 'Test', seed: 92 })
    g.ship.type = 'flea'
    g.ship.hull = 500 // survive the free shots taken while pinned
    const enc = testEncounter('pirate', { shipType: 'atlas', weaponPower: 0 })
    enc.tractorLocked = true

    const rng = new Rng(11)
    let guard = 0
    while (enc.status === 'ongoing' && guard++ < 300) {
      const lockedBefore = enc.tractorLocked
      resolveRound(g, enc, 'flee', rng)
      // No escape can happen on a round where the beam still had hold.
      if (lockedBefore && enc.tractorLocked) expect(enc.status).toBe('ongoing')
    }
    expect(enc.status).toBe('playerFled')
    expect(enc.messages.some((m) => m.key === 'encounter.tractor.broke')).toBe(true)
  })

  it('small hulls outrun big ones more easily than the other way round', () => {
    const g = newGame({ commanderName: 'Test', seed: 93 })
    const heavy = testEncounter('pirate', { shipType: 'atlas' })
    const light = testEncounter('pirate', { shipType: 'flea' })

    g.ship.type = 'flea'
    const smallFleeingBig = fleeChance(g, heavy, g.skills.pilot)
    g.ship.type = 'atlas'
    const bigFleeingSmall = fleeChance(g, light, g.skills.pilot)

    expect(smallFleeingBig).toBeGreaterThan(bigFleeingSmall)
  })

  it('a parting shot that kills the ship is not also logged as an escape', () => {
    // Same-size hulls so no tractor beam complicates the run; a gunner good
    // enough that the parting shot lands most of the time.
    let died = 0
    for (let seed = 1; seed <= 60; seed++) {
      const g = newGame({ commanderName: 'Test', seed: 94 })
      g.ship.hull = 1
      const enc = testEncounter('pirate', { shipType: 'flea', weaponPower: 50, fighter: 13 })
      resolveRound(g, enc, 'flee', new Rng(seed))
      if (g.ship.hull > 0) continue
      died++
      expect(enc.status).toBe('playerDestroyed')
      expect(enc.messages.some((m) => m.key === 'encounter.fledSuccess')).toBe(false)
    }
    expect(died).toBeGreaterThan(10)
  })
})

describe('combat log detail', () => {
  it('reports critical hits, shield saves and a crippled hull', () => {
    const g = newGame({ commanderName: 'Test', seed: 94 })
    g.skills.fighter = 13 // near-certain hits, high crit rate
    g.ship.hull = 5000
    // A punchbag with shields deep enough to soak some volleys outright.
    const enc = testEncounter('pirate', {
      hull: 4000,
      maxHull: 4000,
      shieldPoints: 200,
      maxShield: 200,
      weaponPower: 0,
      pilot: 0
    })

    const rng = new Rng(21)
    for (let i = 0; i < 200 && enc.status === 'ongoing'; i++) resolveRound(g, enc, 'attack', rng)

    const keys = enc.messages.map((m) => m.key)
    expect(keys).toContain('encounter.playerCrit')
    expect(keys).toContain('encounter.oppShieldsHeld')
    expect(keys).toContain('encounter.oppShieldDown')
  })

  it('a critical hit lands harder than a normal one', () => {
    const g = newGame({ commanderName: 'Test', seed: 95 })
    g.skills.fighter = 13
    g.ship.hull = 5000
    const enc = testEncounter('pirate', {
      hull: 9000,
      maxHull: 9000,
      weaponPower: 0,
      pilot: 0
    })
    const rng = new Rng(22)
    for (let i = 0; i < 120 && enc.status === 'ongoing'; i++) resolveRound(g, enc, 'attack', rng)

    const dmg = (key: string): number[] =>
      enc.messages.filter((m) => m.key === key).map((m) => Number(m.params?.dmg))
    const crits = dmg('encounter.playerCrit')
    const normals = dmg('encounter.playerHit')
    expect(crits.length).toBeGreaterThan(0)
    expect(Math.min(...crits)).toBeGreaterThan(Math.max(...normals))
  })

  it('pirates open by naming the cargo they came for', () => {
    const g = newGame({ commanderName: 'Test', seed: 96 })
    g.ship.cargo.robots = 5 // by far the most valuable thing aboard
    const enc = spawnPirates(g, new Rng(4))
    expect(enc.demand).toBe('cargo')
    const demand = enc.messages.find((m) => m.key.startsWith('encounter.pirate.demand'))
    expect(demand).toBeDefined()
    expect(demand?.params?.good).toBe('robots')
  })

  it('pirates facing an empty hold threaten the ship instead', () => {
    const g = newGame({ commanderName: 'Test', seed: 97 })
    const enc = spawnPirates(g, new Rng(4))
    expect(enc.messages.some((m) => m.key === 'encounter.pirate.demandEmpty')).toBe(true)
  })

  it('cargo raises pirate interest and valuable cargo raises their threat', () => {
    const poor = newGame({ commanderName: 'Test', seed: 98 })
    const rich = newGame({ commanderName: 'Test', seed: 98 })
    rich.ship.cargo.gems = 20

    expect(pirateCargoValue(rich)).toBeGreaterThan(pirateCargoValue(poor))
    expect(pirateCargoChance(rich)).toBeGreaterThan(pirateCargoChance(poor))

    const weak = spawnPirates(poor, new Rng(17))
    const strong = spawnPirates(rich, new Rng(17))
    expect(strong.opponent.shipType).not.toBe(weak.opponent.shipType)
  })
})

describe('engagement range', () => {
  it('every ship in a group has its own range, nearest one engaged first', () => {
    const g = newGame({ commanderName: 'Test', seed: 610 })
    // Enough rolls to land at least one multi-ship ambush.
    const packs = Array.from({ length: 60 }, (_, i) => spawnPirates(g, new Rng(i + 1))).filter(
      (e) => e.fleetSize > 1
    )
    expect(packs.length).toBeGreaterThan(0)
    for (const enc of packs) {
      const all = [enc.opponent, ...enc.reserves]
      for (const o of all) {
        expect(o.distance).toBeGreaterThanOrEqual(POINT_BLANK_RANGE)
        expect(o.distance).toBeLessThanOrEqual(MAX_ENGAGEMENT_RANGE)
      }
      // The one that got close enough to hail you is the one you are fighting.
      expect(enc.opponent.distance).toBe(Math.min(...all.map((o) => o.distance)))
    }
  })

  it('range costs accuracy, and costs it to both sides alike', () => {
    const g = newGame({ commanderName: 'Test', seed: 611 })
    const near = testEncounter('pirate', { distance: POINT_BLANK_RANGE, weaponPower: 10 })
    const far = testEncounter('pirate', { distance: MAX_ENGAGEMENT_RANGE, weaponPower: 10 })

    expect(playerHitChance(g, far)).toBeLessThan(playerHitChance(g, near))
    expect(opponentHitChance(g, far)).toBeLessThan(opponentHitChance(g, near))
  })

  it('the helm closes and opens the range, and cannot pass either stop', () => {
    const g = newGame({ commanderName: 'Test', seed: 612 })
    const enc = testEncounter('pirate', { distance: 20, weaponPower: 0 })
    const rng = new Rng(7)

    resolveRound(g, enc, 'closeIn', rng)
    expect(enc.opponent.distance).toBe(20 - RANGE_MANOEUVRE_STEP)

    resolveRound(g, enc, 'openRange', rng)
    expect(enc.opponent.distance).toBe(20)

    for (let i = 0; i < 20; i++) resolveRound(g, enc, 'closeIn', rng)
    expect(enc.opponent.distance).toBe(POINT_BLANK_RANGE)
    expect(enc.messages.some((m) => m.key === 'encounter.range.atPointBlank')).toBe(true)

    for (let i = 0; i < 20; i++) resolveRound(g, enc, 'openRange', rng)
    expect(enc.opponent.distance).toBe(MAX_ENGAGEMENT_RANGE)
    expect(enc.messages.some((m) => m.key === 'encounter.range.atMax')).toBe(true)
  })
})

describe('picking a target out of a group', () => {
  it('swaps the chosen ship into the fight and keeps the damage already done', () => {
    const enc = testEncounter('pirate', { shipType: 'gnat', hull: 40, weaponPower: 0 })
    enc.fleetSize = 3
    enc.reserves = [
      { ...enc.opponent, shipType: 'ant', hull: 55, distance: 30 },
      { ...enc.opponent, shipType: 'bumblebee', hull: 70, distance: 12 }
    ]

    expect(setTarget(enc, 1)).toBe(true)
    expect(enc.opponent.shipType).toBe('bumblebee')
    // The one that was engaged goes back to the group, damage and all.
    expect(enc.reserves[1].shipType).toBe('gnat')
    expect(enc.reserves[1].hull).toBe(40)
    expect(enc.messages.some((m) => m.key === 'encounter.targetSwitched')).toBe(true)
  })

  it('refuses an index with no ship at it, and a fight already over', () => {
    const g = newGame({ commanderName: 'Test', seed: 621 })
    const enc = testEncounter('pirate', { weaponPower: 0 })
    expect(setTarget(enc, 0)).toBe(false)

    enc.reserves = [{ ...enc.opponent, shipType: 'ant' }]
    enc.status = 'oppDestroyed'
    expect(setTarget(enc, 0)).toBe(false)
    expect(g.ship.hull).toBeGreaterThan(0)
  })

  it('records what went down, not just how many', () => {
    const g = newGame({ commanderName: 'Test', seed: 622 })
    g.skills.fighter = 13
    const enc = testEncounter('pirate', { shipType: 'gnat', hull: 1, weaponPower: 0, pilot: 0 })
    enc.fleetSize = 2
    enc.reserves = [{ ...enc.opponent, shipType: 'ant', hull: 1 }]

    const rng = new Rng(31)
    for (let i = 0; i < 40 && enc.status === 'ongoing'; i++) resolveRound(g, enc, 'attack', rng)

    expect(enc.downed.length).toBe(enc.defeated)
    expect(enc.downed).toContain('gnat')
  })
})

describe('actions per round come from the crew', () => {
  it('a lone commander gets one action; a second hand buys the helm one', () => {
    const g = newGame({ commanderName: 'Test', seed: 630 })
    expect(crewCount(g)).toBe(1)
    expect(battleStations(g)).toMatchObject({ shots: 1, helm: false, actions: 1 })

    g.ship.type = 'gnat' // two berths
    g.ship.crew = ['nox'] // a gunner
    expect(battleStations(g)).toMatchObject({ shots: 1, helm: true, actions: 2 })
  })

  it('a second gunner only pays off with a second gun to work', () => {
    const g = newGame({ commanderName: 'Test', seed: 631 })
    g.ship.type = 'grasshopper'
    g.ship.crew = ['nox', 'dex'] // pilot at the helm, two hands left over
    g.ship.weapons = ['pulse']
    expect(battleStations(g)).toMatchObject({ shots: 1, actions: 2 })

    g.ship.weapons = ['pulse', 'pulse']
    expect(battleStations(g)).toMatchObject({ shots: 2, helm: true, actions: 3 })
  })

  it('the opponent waits until the whole budget is spent', () => {
    const g = newGame({ commanderName: 'Test', seed: 632 })
    g.ship.type = 'gnat'
    g.ship.crew = ['nox']
    const hullBefore = g.ship.hull
    const enc = testEncounter('pirate', { weaponPower: 40, fighter: 13, pilot: 0, hull: 9000 })
    enc.actionsLeft = 2
    enc.actionsPerRound = 2
    const rng = new Rng(33)

    // First action of the exchange: they have not had their turn yet.
    resolveRound(g, enc, 'closeIn', rng)
    expect(enc.actionsLeft).toBe(1)
    expect(g.ship.hull).toBe(hullBefore)

    // Second spends the budget, so the reply lands and the watch stands to again.
    resolveRound(g, enc, 'attack', rng)
    expect(g.ship.hull).toBeLessThan(hullBefore)
    expect(enc.actionsLeft).toBe(battleStations(g).actions)
  })

  it('ending the turn early hands the round over with actions unspent', () => {
    const g = newGame({ commanderName: 'Test', seed: 633 })
    const hullBefore = g.ship.hull
    const enc = testEncounter('pirate', { weaponPower: 40, fighter: 13, pilot: 0, hull: 9000 })
    enc.actionsLeft = 3
    enc.actionsPerRound = 3

    resolveRound(g, enc, 'endTurn', new Rng(34))
    expect(g.ship.hull).toBeLessThan(hullBefore)
  })
})

describe('standing and hired hunters', () => {
  it('smuggling builds a criminal name; aid and bounties build a defender one', () => {
    expect(QUEST_KARMA.smuggle).toBeLessThan(0)
    expect(QUEST_KARMA.relief).toBeGreaterThan(0)
    expect(QUEST_KARMA.bounty).toBeGreaterThan(0)

    const g = newGame({ commanderName: 'Test', seed: 100 })
    expect(standing(g)).toBe('citizen')
    applyKarma(g, QUEST_KARMA.smuggle * 2)
    expect(notoriety(g)).toBe(6)
    expect(standing(g)).toBe('criminal')
    applyKarma(g, 16)
    expect(notoriety(g)).toBe(0)
    expect(standing(g)).toBe('champion')
  })

  it('logs a line whenever the player crosses into a new standing tier', () => {
    const g = newGame({ commanderName: 'Test', seed: 101 })
    applyKarma(g, -6)
    const entry = g.log.find((l) => l.key === 'log.standingChanged')
    expect(entry?.params?.standing).toBe('standing.criminal')
  })

  it('handing in a smuggling run marks the record', () => {
    const g = newGame({ commanderName: 'Test', seed: 102 })
    const quest: Quest = {
      id: 'smug1',
      type: 'smuggle',
      giverSystem: g.currentSystem,
      targetSystem: (g.currentSystem + 1) % g.systems.length,
      reward: 1000,
      status: 'offered',
      good: 'narcotics',
      amount: 2
    }
    acceptQuest(g, quest)
    g.currentSystem = quest.targetSystem
    g.ship.cargo.narcotics = 2
    expect(turnInQuest(g, quest.id)).not.toBeNull()
    expect(g.record.policeRecord).toBe(QUEST_KARMA.smuggle)
    expect(notoriety(g)).toBeGreaterThan(0)
  })

  it('an unpaid loan puts hunters on a spotless record', () => {
    const g = newGame({ commanderName: 'Test', seed: 103 })
    expect(hunterChance(g)).toBe(0)
    g.debt = BANK_BOUNTY_DEBT
    expect(wantedByBank(g)).toBe(true)
    expect(hunterChance(g)).toBeGreaterThan(0)
  })

  it('a notorious captain draws hunters on the way out', () => {
    const g = newGame({ commanderName: 'Test', seed: 104 })
    g.record.policeRecord = -12
    let hunters = 0
    for (let i = 0; i < 400; i++) {
      if (rollEncounter(g, new Rng(i + 1))?.kind === 'bountyHunter') hunters++
    }
    expect(hunters).toBeGreaterThan(0)
  })

  it('a big fine buys the record clean and calls the law off', () => {
    const g = newGame({ commanderName: 'Test', seed: 105 })
    expect(payFine(g).ok).toBe(false) // nothing to clear yet

    g.record.policeRecord = -6
    const cost = fineToClear(g)
    expect(cost).toBeGreaterThan(0)

    g.credits = cost - 1
    expect(payFine(g).ok).toBe(false) // cannot afford it

    g.credits = cost
    expect(payFine(g).ok).toBe(true)
    expect(g.credits).toBe(0)
    expect(g.record.policeRecord).toBe(0)
    expect(hunterChance(g)).toBe(0)
    expect(g.log.some((entry) => entry.key === 'log.standingChanged')).toBe(true)
  })

  it('a deeper record costs more to clear and more days to serve', () => {
    const light = newGame({ commanderName: 'Test', seed: 106 })
    const heavy = newGame({ commanderName: 'Test', seed: 106 })
    light.record.policeRecord = -3
    heavy.record.policeRecord = -12
    expect(fineToClear(heavy)).toBeGreaterThan(fineToClear(light))
    expect(sentenceDays(heavy)).toBeGreaterThan(sentenceDays(light))
  })

  it('serving a sentence burns days and interest but clears the record', () => {
    const g = newGame({ commanderName: 'Test', seed: 107 })
    g.record.policeRecord = -5
    g.credits = 20000
    g.debt = 1000
    const dayBefore = g.day
    const expectedDays = sentenceDays(g)
    const served = serveSentence(g)

    expect(served.days).toBe(expectedDays)
    expect(g.day).toBe(dayBefore + served.days)
    expect(g.credits).toBeLessThan(20000) // interest was paid behind bars
    expect(g.record.policeRecord).toBe(0)
    expect(g.log.some((entry) => entry.key === 'log.standingChanged')).toBe(true)
  })

  it('a sentence served over a bank debt leaves a defender their name', () => {
    const g = newGame({ commanderName: 'Test', seed: 108 })
    // Hunters chase an unpaid loan whatever the record says, so a decorated
    // captain can end up in a cell without ever breaking a law.
    g.record.policeRecord = 8
    g.debt = BANK_BOUNTY_DEBT
    g.credits = 20000
    expect(standing(g)).toBe('defender')

    const served = serveSentence(g)

    expect(served.days).toBe(sentenceDays(g)) // no notoriety to lengthen it
    expect(g.record.policeRecord).toBe(8)
    expect(standing(g)).toBe('defender')
  })
})

describe('trader trading', () => {
  it('buys goods from a met trader: credits down, cargo up, stock down', () => {
    const g = newGame({ commanderName: 'Test', seed: 61 })
    g.credits = 10000
    const enc = testEncounter('trader', { cargo: { ...emptyCargo(), water: 5 } })
    enc.trade = { sells: { water: { price: 20, qty: 5 } }, buys: {} }
    const res = tradeBuy(g, enc, 'water', 3)
    expect(res.ok).toBe(true)
    expect(g.credits).toBe(10000 - 60)
    expect(g.ship.cargo.water).toBe(3)
    expect(enc.trade.sells.water?.qty).toBe(2)
  })

  it('sells goods to a met trader: credits up, cargo down', () => {
    const g = newGame({ commanderName: 'Test', seed: 62 })
    g.ship.cargo.furs = 4
    const before = g.credits
    const enc = testEncounter('trader')
    enc.trade = { sells: {}, buys: { furs: 200 } }
    const res = tradeSell(g, enc, 'furs', 2)
    expect(res.ok).toBe(true)
    expect(g.ship.cargo.furs).toBe(2)
    expect(g.credits).toBe(before + 400)
  })

  it('refuses to trade a good the trader is not dealing in', () => {
    const g = newGame({ commanderName: 'Test', seed: 63 })
    const enc = testEncounter('trader')
    enc.trade = { sells: {}, buys: {} }
    expect(tradeBuy(g, enc, 'water', 1).ok).toBe(false)
    expect(tradeSell(g, enc, 'water', 1).ok).toBe(false)
  })

  it('refuses a zero-amount sell with a sell error, not a buy one', () => {
    const g = newGame({ commanderName: 'Test', seed: 64 })
    g.ship.cargo.furs = 2
    const enc = testEncounter('trader')
    enc.trade = { sells: {}, buys: { furs: 200 } }
    const res = tradeSell(g, enc, 'furs', 0)
    expect(res.ok).toBe(false)
    expect(res.error).toBe('error.nothingToSell')
  })

  it('a trader never buys back what is on its own stall', () => {
    // The two lists are priced independently, so a good on both could be
    // bought at the low end and handed straight back at the high one.
    const g = newGame({ commanderName: 'Test', seed: 65 })
    let stalls = 0
    for (let seed = 1; seed <= 400; seed++) {
      const enc = spawnEncounter('trader', g, new Rng(seed))
      if (!enc.trade) continue // a caravan passes without dealing
      stalls++
      for (const id of GOOD_IDS) {
        if (enc.trade.sells[id]) expect(enc.trade.buys[id]).toBeUndefined()
      }
      // And it still wants something: the wishlist is not emptied by the rule.
      expect(Object.keys(enc.trade.buys).length).toBeGreaterThanOrEqual(2)
    }
    expect(stalls).toBeGreaterThan(100)
  })
})

describe('firing on a trader is piracy', () => {
  it('will not let the player run from a hauler nobody is fighting', () => {
    const g = newGame({ commanderName: 'Test', seed: 65 })
    const enc = testEncounter('trader')
    expect(isPeacefulTrader(enc)).toBe(true)

    resolveRound(g, enc, 'flee', new Rng(1))

    // Refused outright: no round burned, no parting shot, still a meeting.
    expect(enc.status).toBe('ongoing')
    expect(enc.round).toBe(0)
    expect(enc.messages).toEqual([])
  })

  it('the first shot puts a warrant out and opens the escape route', () => {
    const g = newGame({ commanderName: 'Test', seed: 66 })
    expect(wantedByLaw(g)).toBe(false)
    const enc = testEncounter('trader')

    resolveRound(g, enc, 'attack', new Rng(2))

    expect(enc.provoked).toBe(true)
    expect(isPeacefulTrader(enc)).toBe(false)
    expect(g.record.policeRecord).toBe(-PIRACY_KARMA)
    expect(wantedByLaw(g)).toBe(true)
    expect(hunterChance(g)).toBeGreaterThan(0)
    expect(enc.messages.some((m) => m.key === 'encounter.trader.distress')).toBe(true)

    // Now there is a fight to run from — and no strolling away from it.
    resolveRound(g, enc, 'ignore', new Rng(3))
    expect(enc.status).toBe('ongoing')
    resolveRound(g, enc, 'flee', new Rng(3))
    expect(['ongoing', 'playerFled']).toContain(enc.status)
    expect(enc.round).toBeGreaterThan(1)
  })

  it('charges the crime once, however many volleys follow', () => {
    const g = newGame({ commanderName: 'Test', seed: 67 })
    const enc = testEncounter('trader', { hull: 100000 }) // outlives the barrage
    const rng = new Rng(4)
    for (let i = 0; i < 5; i++) resolveRound(g, enc, 'attack', rng)

    expect(g.record.policeRecord).toBe(-PIRACY_KARMA)
    expect(enc.messages.filter((m) => m.key === 'encounter.trader.distress').length).toBe(1)
  })

  it('a defender who turns pirate is wanted like anyone else', () => {
    const g = newGame({ commanderName: 'Test', seed: 68 })
    g.record.policeRecord = 8
    expect(standing(g)).toBe('defender')
    const enc = testEncounter('trader')

    resolveRound(g, enc, 'attack', new Rng(5))

    // A spotless name is no shield here: the drop always lands past the warrant.
    expect(wantedByLaw(g)).toBe(true)
    expect(g.record.policeRecord).toBe(-WANTED_THRESHOLD)
  })

  it('a provoked hauler keeps firing between manoeuvres', () => {
    const g = newGame({ commanderName: 'Test', seed: 69 })
    g.ship.hull = 5000 // survive long enough to be shot at repeatedly
    const enc = testEncounter('trader', { hull: 100000, weaponPower: 40, fighter: 20 })
    const rng = new Rng(6)
    resolveRound(g, enc, 'attack', rng)
    const hullAfterFirstExchange = g.ship.hull

    // Nothing but helm work from here: an unprovoked trader would hold fire, but
    // this one has been shot at and is in the fight until it ends.
    for (let i = 0; i < 6 && enc.status === 'ongoing'; i++) {
      resolveRound(g, enc, i % 2 === 0 ? 'openRange' : 'closeIn', rng)
    }
    expect(g.ship.hull).toBeLessThan(hullAfterFirstExchange)
  })

  it('leaves a trader alone until fired on', () => {
    const g = newGame({ commanderName: 'Test', seed: 70 })
    const enc = testEncounter('trader', { weaponPower: 40, fighter: 20 })
    const hullBefore = g.ship.hull

    resolveRound(g, enc, 'closeIn', new Rng(7))
    resolveRound(g, enc, 'openRange', new Rng(8))

    expect(g.ship.hull).toBe(hullBefore)
    expect(g.record.policeRecord).toBe(0)

    resolveRound(g, enc, 'ignore', new Rng(9))
    expect(enc.status).toBe('ignored')
  })
})

describe('quest generation', () => {
  it('offers the full range of quest types over many rolls', () => {
    const g = newGame({ commanderName: 'Test', seed: 999 })
    g.ship.type = 'bumblebee' // spare quarters so passenger quests can appear
    const seen = new Set<string>()
    for (let i = 0; i < 800; i++) {
      g.quests = []
      const q = generateQuestOffer(g, new Rng((i * 2654435761 + 1) >>> 0))
      if (q) {
        expect(q.targetSystem).toBeGreaterThanOrEqual(0)
        expect(q.reward).toBeGreaterThan(0)
        seen.add(q.type)
      }
    }
    for (const type of ['delivery', 'smuggle', 'passenger', 'bounty', 'fetch']) {
      expect(seen).toContain(type)
    }
  })
})

describe('daily tick', () => {
  it('advanceDay charges loan interest and crew wages', () => {
    const g = newGame({ commanderName: 'Test', seed: 86 })
    g.credits = 10000
    g.debt = 1000
    const dayBefore = g.day
    advanceDay(g)
    expect(g.day).toBe(dayBefore + 1)
    // 10% interest is paid from credits when available, leaving debt unchanged.
    expect(g.debt).toBe(1000)
    expect(g.credits).toBe(9900)
  })

  it('advanceDay adds unpaid interest to debt when credits are insufficient', () => {
    const g = newGame({ commanderName: 'Test', seed: 86 })
    g.credits = 0
    g.debt = 1000
    advanceDay(g)
    // Unpaid 100 cr interest compounds onto debt.
    expect(g.debt).toBe(1100)
    expect(g.credits).toBe(0)

    // Partial credits test
    g.credits = 40
    g.debt = 1000
    advanceDay(g)
    // 40 cr paid from credits, remaining 60 cr added to debt.
    expect(g.credits).toBe(0)
    expect(g.debt).toBe(1060)
  })
})

describe('mining', () => {
  it('extracts a unit of cargo and advances a day', () => {
    const g = newGame({ commanderName: 'Test', seed: 82 })
    g.systems[g.currentSystem].mineSite = { kind: 'asteroidField', resource: 'ore', richness: 10 }
    const dayBefore = g.day
    const oreBefore = g.ship.cargo.ore
    const res = mineOnce(g, new Rng(1))
    expect(res.ok).toBe(true)
    expect(g.day).toBe(dayBefore + 1)
    expect(g.ship.cargo.ore).toBe(oreBefore + 1)
  })

  it('scoops fuel at a gas giant when the tank has room', () => {
    const g = newGame({ commanderName: 'Test', seed: 82 })
    g.systems[g.currentSystem].mineSite = { kind: 'gasGiant', resource: 'fuel', richness: 10 }
    g.ship.fuel = 0
    const res = mineOnce(g, new Rng(1))
    expect(res.ok).toBe(true)
    expect(g.ship.fuel).toBe(1)
  })

  it('cannot mine where there is no site', () => {
    const g = newGame({ commanderName: 'Test', seed: 83 })
    g.systems[g.currentSystem].mineSite = null
    expect(mineOnce(g, new Rng(1)).ok).toBe(false)
  })

  it('logs the amount actually extracted, not a fixed one', () => {
    // An industrial hull pulls INDUSTRIAL_MINING_YIELD units a day; the log
    // line the UI quotes must carry that figure rather than a hard-coded 1.
    const g = newGame({ commanderName: 'Test', seed: 83 })
    g.ship.type = 'ant' // industrial
    g.systems[g.currentSystem].mineSite = { kind: 'iceField', resource: 'water', richness: 5 }
    const res = mineOnce(g, new Rng(1))
    expect(res.ok).toBe(true)
    const entry = g.log.find((l) => l.key === 'log.mined')
    expect(entry?.params?.amount).toBe(INDUSTRIAL_MINING_YIELD)
  })
})

describe('ship class perks', () => {
  it('explorer hulls get extra warp range', () => {
    const g = newGame({ commanderName: 'Test', seed: 84 })
    g.ship.type = 'dragonfly' // explorer
    expect(maxFuel(g.ship)).toBe(SHIP_TYPES.dragonfly.fuelTanks + EXPLORER_RANGE_BONUS)
    g.ship.type = 'flea' // trade: no bonus
    expect(maxFuel(g.ship)).toBe(SHIP_TYPES.flea.fuelTanks)
  })

  it('military hulls amplify weapon damage', () => {
    const g = newGame({ commanderName: 'Test', seed: 84 })
    g.ship.weapons = ['pulse', 'pulse']
    g.ship.type = 'gnat' // civilian: raw power
    const raw = weaponPower(g.ship)
    g.ship.type = 'ladybird' // military: boosted
    expect(weaponPower(g.ship)).toBeGreaterThan(raw)
  })

  it('industrial hulls mine several units per day', () => {
    const g = newGame({ commanderName: 'Test', seed: 84 })
    g.ship.type = 'ant' // industrial
    g.systems[g.currentSystem].mineSite = { kind: 'iceField', resource: 'water', richness: 5 }
    const before = g.ship.cargo.water
    const res = mineOnce(g, new Rng(1))
    expect(res.ok).toBe(true)
    expect(g.ship.cargo.water).toBe(before + INDUSTRIAL_MINING_YIELD)
  })
})

describe('travel and warp', () => {
  /** Nearest other system to the current one (always exists in a full galaxy). */
  const nearestTo = (g: ReturnType<typeof newGame>, fromId: number): number =>
    g.systems
      .filter((s) => s.id !== fromId)
      .reduce((a, b) =>
        systemDistance(g.systems[fromId], b) < systemDistance(g.systems[fromId], a) ? b : a
      ).id

  it('warp to a reachable system advances the day and consumes fuel', () => {
    const g = newGame({ commanderName: 'Test', seed: 11 })
    const target = nearestTo(g, g.currentSystem)
    g.ship.fuel = 999 // ample range to reach the nearest neighbour
    const fuelBefore = g.ship.fuel
    const dayBefore = g.day
    const res = warp(g, target)
    expect(res.ok).toBe(true)
    // A jump costs a day — plus whatever a singularity stole on the way, if the
    // leg happened to find one.
    expect(g.day).toBe(dayBefore + 1 + (res.blackHole?.daysLost ?? 0))
    expect(g.ship.fuel).toBeLessThan(fuelBefore)
    expect(g.currentSystem).toBe(target)
  })

  it('a leg can turn up several meetings, and always reports a list', () => {
    const g = newGame({ commanderName: 'Test', seed: 500 })
    const target = nearestTo(g, g.currentSystem)
    g.ship.fuel = 999
    const res = warp(g, target)
    expect(res.ok).toBe(true)
    expect(Array.isArray(res.encounters)).toBe(true)

    // Over many jumps in pirate country, more than one meeting does happen.
    let most = 0
    for (let seed = 1; seed < 120 && most < 2; seed++) {
      const run = newGame({ commanderName: 'Test', seed })
      run.ship.fuel = 999
      run.record.policeRecord = -12 // wanted: hunters are drawn in too
      const to = nearestTo(run, run.currentSystem)
      most = Math.max(most, warp(run, to).encounters?.length ?? 0)
    }
    expect(most).toBeGreaterThanOrEqual(2)
  })

  it('longer hauls get more chances to run into somebody', () => {
    expect(encounterRolls(0)).toBe(1) // a wormhole hop is one roll
    expect(encounterRolls(2)).toBe(1)
    expect(encounterRolls(12)).toBeGreaterThan(encounterRolls(2))
    // However far you go, the leg is capped so it never becomes a gauntlet.
    expect(encounterRolls(999)).toBe(3)
  })

  it('events and offers only happen on a leg where nobody turned up', () => {
    for (let seed = 1; seed < 60; seed++) {
      const g = newGame({ commanderName: 'Test', seed })
      g.ship.fuel = 999
      const res = warp(g, nearestTo(g, g.currentSystem))
      if (res.encounters?.length) {
        expect(res.event).toBeNull()
        expect(res.questOffer).toBeNull()
      }
    }
  })

  it('auto-refuel tops the tank back up on arrival when enabled', () => {
    const g = newGame({ commanderName: 'Test', seed: 12 })
    g.autoRefuel = true
    g.credits = 100000
    // Find a system pair within tank range and start the jump from there.
    const cap = maxFuel(g.ship)
    let fromId = -1
    let toId = -1
    for (const a of g.systems) {
      const near = g.systems.find((b) => b.id !== a.id && systemDistance(a, b) <= cap)
      if (near) {
        fromId = a.id
        toId = near.id
        break
      }
    }
    expect(fromId).toBeGreaterThanOrEqual(0)
    g.currentSystem = fromId
    g.ship.fuel = cap
    const res = warp(g, toId)
    expect(res.ok).toBe(true)
    // The jump burned fuel, but auto-refuel refilled the tank on arrival.
    expect(g.ship.fuel).toBe(maxFuel(g.ship))
  })
})

// --- Regression tests for reviewed defects ----------------------------------
describe('selling below a good\'s production tech', () => {
  /** A planet that can use a good but is too primitive to make it. */
  function consumerWorld(techLevel: TechLevel): ReturnType<typeof generateGalaxy>[number] {
    const sys = generateGalaxy(4242)[0]
    sys.techLevel = techLevel
    sys.politics = 'anarchy' // forbids nothing, so only tech gates the sale
    sys.specialResource = 'none'
    sys.status = 'uneventful'
    return sys
  }

  it('pays for goods it can use but not produce', () => {
    // Narcotics are made from tech 5 up and usable from tech 0: hauling them
    // down the tech ladder is the trade. This returned 0 before the fix, so
    // contraband could only be sold where it was also produced.
    const sys = consumerWorld(2)
    refreshMarket(sys, new Rng(7))
    expect(sys.buyPrice.narcotics).toBe(0)
    expect(sys.sellPrice.narcotics).toBeGreaterThan(0)
  })

  it('still refuses goods the planet is too primitive to use', () => {
    // Robots need tech 4 to use; tech 3 must not buy them at any price.
    const sys = consumerWorld(3)
    refreshMarket(sys, new Rng(7))
    expect(sys.sellPrice.robots).toBe(0)
  })

  it('still refuses goods the government bans', () => {
    const sys = consumerWorld(2)
    sys.politics = 'theocracy' // bans firearms and narcotics
    refreshMarket(sys, new Rng(7))
    expect(sys.sellPrice.narcotics).toBe(0)
  })

  it('leaves the produced-here case alone', () => {
    const sys = consumerWorld(6)
    refreshMarket(sys, new Rng(7))
    expect(sys.buyPrice.narcotics).toBeGreaterThan(0)
    expect(sys.sellPrice.narcotics).toBeGreaterThan(0)
  })
})

describe('local sourcing follows cargo out of the hold', () => {
  it('selling locally-bought goods does not strand hauled-in cargo', () => {
    const g = newGame({ commanderName: 'T', seed: 99 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.sellPrice.water = 8
    sys.qty.water = 100
    g.credits = 10000
    // Four units flown in, so all four may settle a contract here. (The Flea
    // holds ten bays, so this leaves room to buy more.)
    g.ship.cargo.water = 4
    expect(deliverableUnits(g, 'water')).toBe(4)

    buyGood(g, 'water', 3) // three bought here — those three may not
    expect(g.ship.cargo.water).toBe(7)
    expect(deliverableUnits(g, 'water')).toBe(4)

    // Selling the three back must not eat into the hauled-in four.
    sellGood(g, 'water', 3)
    expect(g.ship.cargo.water).toBe(4)
    expect(deliverableUnits(g, 'water')).toBe(4)
  })

  it('dumping locally-bought goods behaves the same way', () => {
    const g = newGame({ commanderName: 'T', seed: 99 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.qty.water = 100
    g.credits = 10000
    g.ship.cargo.water = 4
    buyGood(g, 'water', 3)
    dumpGood(g, 'water', 3)
    expect(deliverableUnits(g, 'water')).toBe(4)
  })
})

describe('contraband seizure at an inspection', () => {
  it('clears the price paid along with the cargo', () => {
    const g = newGame({ commanderName: 'T', seed: 5 })
    g.ship.cargo.narcotics = 4
    g.buyingPrice.narcotics = 900
    noteLocalSourcing(g, 'narcotics', 4)

    const enc = testEncounter('police')
    resolveRound(g, enc, 'submit', new Rng(3))

    expect(g.ship.cargo.narcotics).toBe(0)
    // Left stale, the market screen kept quoting a cost for goods long gone.
    expect(g.buyingPrice.narcotics).toBe(0)
    expect(g.sourcedHere?.narcotics ?? 0).toBe(0)
  })
})

describe('quoted market price', () => {
  it('matches what buying actually costs', () => {
    const g = newGame({ commanderName: 'T', seed: 11 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 100
    sys.qty.water = 50
    g.credits = 100000
    // A trained trader pays under the shelf price; the screen must quote that.
    g.skills.trader = 10

    const quoted = marketBuyPrice(g, 'water')
    expect(quoted).toBeLessThan(sys.buyPrice.water)

    const before = g.credits
    buyGood(g, 'water', 3)
    expect(before - g.credits).toBe(quoted * 3)
  })

  it('never lets a planet buy a good back for more than it charges', () => {
    // The best negotiator there is, at every market in a spread of galaxies:
    // buying the whole shelf and selling it straight back must not pay.
    let checked = 0
    for (let seed = 1; seed <= 25; seed++) {
      const g = newGame({ commanderName: 'T', seed })
      g.skills.trader = 10
      for (const sys of g.systems) {
        g.currentSystem = sys.id
        for (const id of GOOD_IDS) {
          if (sys.buyPrice[id] <= 0 || sys.sellPrice[id] <= 0) continue
          checked++
          expect(sys.sellPrice[id]).toBeLessThanOrEqual(marketBuyPrice(g, id))
        }
      }
    }
    expect(checked).toBeGreaterThan(1000)
  })

  it('still buys goods a planet cannot make at their full local value', () => {
    // The cap only bites where the planet sells the good itself. A world below
    // a good's production tech has no shelf price to be capped against.
    const g = newGame({ commanderName: 'T', seed: 11 })
    const importer = g.systems.find(
      (s) => s.buyPrice.robots === 0 && s.sellPrice.robots > 0
    )
    expect(importer).toBeDefined()
    expect(importer!.sellPrice.robots).toBeGreaterThan(TRADE_GOODS.robots.minPrice / 2)
  })
})

describe('determinism and per-encounter dice', () => {
  it('gives each encounter its own seed', () => {
    // Two fights on one leg used to share (seed, day, round) and so rolled an
    // identical sequence round for round.
    const g = newGame({ commanderName: 'T', seed: 77 })
    const rng = new Rng(4242)
    const a = spawnPirates(g, rng)
    const b = spawnPirates(g, rng)
    expect(a.seed).not.toBe(b.seed)
  })

  it('replays a seeded game identically', () => {
    // Quest ids came off the wall clock, so the same seed produced different
    // ids on every run.
    const run = (): string[] => {
      const g = newGame({ commanderName: 'T', seed: 2024 })
      return generateQuestBoard(g, new Rng(9)).map((q) => q.id)
    }
    expect(run()).toEqual(run())
  })

  it('never reuses a quest id across boards', () => {
    const g = newGame({ commanderName: 'T', seed: 5 })
    const ids = [
      ...generateQuestBoard(g, new Rng(1)).map((q) => q.id),
      ...generateQuestBoard(g, new Rng(2)).map((q) => q.id),
      ...generateQuestBoard(g, new Rng(3)).map((q) => q.id)
    ]
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('board postings the ship cannot take', () => {
  function boardWith(g: ReturnType<typeof newGame>, quest: Quest): void {
    g.systems[g.currentSystem].questBoard = [quest]
  }

  it('refuses freight that would never fit the hold', () => {
    const g = newGame({ commanderName: 'T', seed: 3 })
    // The Flea holds ten bays; a bulk contract is simply beyond it.
    const bulk: Quest = {
      id: 'bulk',
      type: 'fetch',
      giverSystem: g.currentSystem,
      targetSystem: g.currentSystem,
      reward: 50000,
      status: 'offered',
      good: 'ore',
      amount: 70
    }
    boardWith(g, bulk)
    expect(boardQuestProblem(g, bulk)).toBe('error.holdTooSmall')
    const res = acceptBoardQuest(g, 'bulk')
    expect(res.ok).toBe(false)
    expect(res.error).toBe('error.holdTooSmall')
    expect(activeQuests(g)).toHaveLength(0)
  })

  it('still takes a contract the hold can carry', () => {
    const g = newGame({ commanderName: 'T', seed: 3 })
    const small: Quest = {
      id: 'small',
      type: 'fetch',
      giverSystem: g.currentSystem,
      targetSystem: g.currentSystem,
      reward: 900,
      status: 'offered',
      good: 'ore',
      amount: 6
    }
    boardWith(g, small)
    expect(boardQuestProblem(g, small)).toBeNull()
    expect(acceptBoardQuest(g, 'small').ok).toBe(true)
    expect(activeQuests(g)).toHaveLength(1)
  })
})

describe('cargo burnt in an electrical fire', () => {
  it('comes off the local-sourcing ledger too', () => {
    const g = newGame({ commanderName: 'T', seed: 405 })
    g.ship.type = 'atlas' // seven hands needed, flying with one
    g.skills = { pilot: 1, fighter: 1, trader: 1, engineer: 1, electrician: 1 }
    // Every unit aboard was mined right here, so the ledger starts equal to the
    // hold and must stay that way however much of it burns.
    g.ship.cargo.ore = 40
    noteLocalSourcing(g, 'ore', 40)

    const rng = new Rng(5)
    let fire: ReturnType<typeof rollCrewIncident> = null
    for (let i = 0; i < 500 && !fire; i++) {
      g.ship.hull = 400 // keep her flyable so incidents keep rolling
      const incident = rollCrewIncident(g, rng)
      if (incident?.role === 'electrician') fire = incident
    }

    expect(fire).not.toBeNull()
    expect(g.ship.cargo.ore).toBeLessThan(40) // something did burn
    // Left unreleased, the ledger kept holding back goods that no longer exist.
    expect(g.sourcedHere?.ore).toBe(g.ship.cargo.ore)
    expect(deliverableUnits(g, 'ore')).toBe(0)
  })
})

describe('a planet awaiting a delivery has none to sell', () => {
  /** Accept a relief contract for `good`, due at the current system. */
  function contractDueHere(g: ReturnType<typeof newGame>, good: GoodId): Quest {
    const q: Quest = {
      id: `due-${good}`,
      type: 'relief',
      giverSystem: (g.currentSystem + 1) % g.systems.length,
      targetSystem: g.currentSystem,
      reward: 1000,
      status: 'offered',
      good,
      amount: 5
    }
    acceptQuest(g, q)
    return q
  }

  function stockedGame(): ReturnType<typeof newGame> {
    const g = newGame({ commanderName: 'Test', seed: 310 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.qty.water = 50
    sys.buyPrice.food = 20
    sys.qty.food = 50
    g.credits = 10000
    return g
  }

  it('takes the contracted good off the shelf', () => {
    const g = stockedGame()
    expect(marketBuyPrice(g, 'water')).toBeGreaterThan(0)

    contractDueHere(g, 'water')

    expect(isContractEmbargoed(g, 'water')).toBe(true)
    expect(marketBuyPrice(g, 'water')).toBe(0)
    const res = buyGood(g, 'water', 5)
    expect(res.ok).toBe(false)
    // Its own reason, not a bare "not sold" — the player needs to know why.
    expect(res.error).toBe('error.contractEmbargo')
    expect(g.ship.cargo.water).toBe(0)
  })

  it('leaves every other commodity alone', () => {
    const g = stockedGame()
    contractDueHere(g, 'water')
    expect(isContractEmbargoed(g, 'food')).toBe(false)
    expect(buyGood(g, 'food', 3).ok).toBe(true)
    expect(g.ship.cargo.food).toBe(3)
  })

  it('does not touch a planet that is not the destination', () => {
    const g = stockedGame()
    const q = contractDueHere(g, 'water')
    q.targetSystem = (g.currentSystem + 1) % g.systems.length
    expect(isContractEmbargoed(g, 'water')).toBe(false)
    expect(buyGood(g, 'water', 2).ok).toBe(true)
  })

  it('lifts once the contract is settled', () => {
    const g = stockedGame()
    const q = contractDueHere(g, 'water')
    g.ship.cargo.water = 5 // hauled in
    expect(turnInQuest(g, q.id)).not.toBeNull()
    expect(isContractEmbargoed(g, 'water')).toBe(false)
    expect(marketBuyPrice(g, 'water')).toBeGreaterThan(0)
  })
})

describe('star systems have insides', () => {
  it('gives every system a star and somewhere to dock', () => {
    const systems = generateGalaxy(4242)
    for (const sys of systems) {
      const bodies = systemBodies(sys)
      expect(bodies.length).toBeGreaterThanOrEqual(2)
      expect(bodies.length).toBeLessThanOrEqual(MAX_SYSTEM_BODIES)
      // Index 0 is always the settled world — that is where a ship makes port.
      expect(bodies[0].kind).toBe('planet')
      expect(bodies.filter((b) => b.kind === 'planet').length).toBe(1)
      expect(sys.starClass).toBeTruthy()
      // Ids match position, so `currentBody` can index straight in.
      bodies.forEach((b, i) => expect(b.id).toBe(i))
    }
  })

  it('puts uninhabited worlds and the odd station in among the planets', () => {
    const systems = generateGalaxy(77)
    const barren = systems.flatMap((s) => systemBodies(s).filter((b) => b.kind === 'barren'))
    const stations = systems.flatMap((s) => systemBodies(s).filter((b) => b.kind === 'station'))
    expect(barren.length).toBeGreaterThan(systems.length) // more dead rocks than systems
    expect(stations.length).toBeGreaterThan(5)
    // No system gets two stations — they are meant to be worth crossing to.
    for (const sys of systems) {
      expect(systemBodies(sys).filter((b) => b.kind === 'station').length).toBeLessThanOrEqual(1)
    }
    // Every station advertises which of the three trades it plies.
    for (const st of stations) expect(STATION_KINDS).toContain(st.station)
  })

  it('grows bodies for a save written before systems had any', () => {
    const g = newGame({ commanderName: 'Test', seed: 8 })
    for (const sys of g.systems) delete sys.bodies
    ensureBodies(g.seed, g.systems)
    for (const sys of g.systems) expect(systemBodies(sys).length).toBeGreaterThanOrEqual(2)
    // Deterministic: the same save always grows the same worlds.
    const again = newGame({ commanderName: 'Test', seed: 8 })
    for (const sys of again.systems) delete sys.bodies
    ensureBodies(again.seed, again.systems)
    expect(g.systems.map((s) => s.bodies?.map((b) => [b.kind, b.orbit]))).toEqual(
      again.systems.map((s) => s.bodies?.map((b) => [b.kind, b.orbit]))
    )
  })
})

describe('crossing a system on impulse', () => {
  /** A game parked at a system with somewhere else to fly to. */
  const withBodies = (seed = 21): ReturnType<typeof newGame> => {
    const g = newGame({ commanderName: 'Test', seed })
    // Guarantee a second body so the test never depends on generation luck.
    const sys = g.systems[g.currentSystem]
    sys.bodies = [
      { id: 0, kind: 'planet', orbit: 1, angle: 0, mineSite: null },
      { id: 1, kind: 'barren', orbit: 4, angle: 0.3, terrain: 'asteroidBelt', mineSite: { kind: 'asteroidField', resource: 'ore', richness: 10 } },
      { id: 2, kind: 'station', orbit: 6, angle: 0.7, station: 'engineering', mineSite: null }
    ]
    g.currentBody = 0
    return g
  }

  it('costs days rather than fuel, and moves the ship', () => {
    const g = withBodies()
    const dayBefore = g.day
    const fuelBefore = g.ship.fuel
    const res = travelToBody(g, 1, new Rng(5))
    expect(res.ok).toBe(true)
    expect(res.days).toBeGreaterThanOrEqual(1)
    expect(g.currentBody).toBe(1)
    // Impulse burns no tank fuel — otherwise a dry ship could strand itself on
    // a dead rock with no way back to the only place selling any.
    expect(g.ship.fuel).toBe(fuelBefore)
    expect(g.day).toBeGreaterThanOrEqual(dayBefore + res.days!)
  })

  it('refuses a course to where the ship already is', () => {
    const g = withBodies()
    expect(travelToBody(g, 0, new Rng(1)).ok).toBe(false)
    expect(bodyTravelProblem(g, 0)).toBe('error.alreadyHere')
    expect(bodyTravelProblem(g, 99)).toBe('error.invalidTarget')
  })

  it('does not launder locally-bought cargo into hauled-in cargo', () => {
    const g = withBodies()
    // Buy at the planet, fly out to the belt and back: the goods were still
    // bought here, so they must not settle a contract due here.
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.qty.water = 50
    g.credits = 10000
    expect(buyGood(g, 'water', 5).ok).toBe(true)
    expect(deliverableUnits(g, 'water')).toBe(0)
    travelToBody(g, 1, new Rng(2))
    travelToBody(g, 0, new Rng(3))
    expect(deliverableUnits(g, 'water')).toBe(0)
  })

  it('takes the port with it: no market, bank or hall away from the planet', () => {
    const g = withBodies()
    g.currentBody = 1
    expect(atCapital(g)).toBe(false)
    expect(hasShipyard(g)).toBe(false)
    expect(buyGood(g, 'water', 1).error).toBe('error.noMarketHere')
    expect(sellGood(g, 'water', 1).error).toBe('error.noMarketHere')
    expect(getLoan(g, 100).error).toBe('error.noBankHere')
    expect(refuel(g, 1).error).toBe('error.noShipyardHere')
    expect(hireMercenary(g, MERCENARY_IDS[0]).error).toBe('error.noHiringHallHere')
  })

  it('mines the site of the body the ship is actually at', () => {
    const g = withBodies()
    g.systems[g.currentSystem].mineSite = null // nothing at the planet itself
    expect(currentMineSite(g)).toBeNull()
    expect(mineOnce(g, new Rng(1)).ok).toBe(false)
    g.currentBody = 1 // out at the belt
    expect(currentMineSite(g)?.resource).toBe('ore')
    expect(mineOnce(g, new Rng(1)).ok).toBe(true)
  })

  it('counts resources mined at another body as hauled to the capital', () => {
    const g = withBodies()
    const quest: Quest = {
      id: 'body-mining-relief',
      type: 'relief',
      giverSystem: 1,
      targetSystem: g.currentSystem,
      reward: 500,
      status: 'offered',
      good: 'ore',
      amount: 1
    }
    acceptQuest(g, quest)
    g.systems[g.currentSystem].mineSite = null
    g.currentBody = 1

    expect(mineOnce(g, new Rng(1)).ok).toBe(true)
    expect(g.ship.cargo.ore).toBe(1)
    expect(canTurnIn(g, quest)).toBe(false)

    travelToBody(g, 0, new Rng(2))
    expect(deliverableUnits(g, 'ore')).toBe(1)
    expect(canTurnIn(g, quest)).toBe(true)
    expect(turnInQuest(g, quest.id)?.id).toBe(quest.id)
  })
})

describe('orbital stations', () => {
  const atStation = (kind: 'science' | 'military' | 'engineering'): ReturnType<typeof newGame> => {
    const g = newGame({ commanderName: 'Test', seed: 33 })
    g.systems[g.currentSystem].bodies = [
      { id: 0, kind: 'planet', orbit: 1, angle: 0, mineSite: null },
      { id: 1, kind: 'station', orbit: 3, angle: 0.4, station: kind, mineSite: null }
    ]
    g.currentBody = 1
    g.credits = 2_000_000
    return g
  }

  it('sells gear no planetary yard stocks, and no ordinary gear at all', () => {
    const g = atStation('military')
    expect(currentStation(g)).toBe('military')
    expect(weaponsForSale(g)).toContain('singularity')
    expect(weaponsForSale(g)).not.toContain('pulse')
    // A planet never stocks the station-built kit, however advanced it is.
    const planet = newGame({ commanderName: 'Test', seed: 33 })
    planet.systems[planet.currentSystem].techLevel = 7
    expect(weaponsForSale(planet)).toContain('fusion')
    expect(weaponsForSale(planet)).not.toContain('singularity')
    expect(shieldsForSale(planet)).not.toContain('barrier')
  })

  it('station ordnance is a clear step above anything a planet builds', () => {
    const bestPlanetGun = Math.max(
      ...WEAPON_IDS.filter((id) => !WEAPONS[id].stationOnly).map((id) => WEAPONS[id].power)
    )
    expect(WEAPONS.singularity.power).toBeGreaterThan(bestPlanetGun * 2)
    const bestPlanetShield = Math.max(
      ...SHIELD_IDS.filter((id) => !SHIELDS[id].stationOnly).map((id) => SHIELDS[id].power)
    )
    expect(SHIELDS.barrier.power).toBeGreaterThan(bestPlanetShield * 2)
  })

  it('refuses to sell what this yard does not build', () => {
    const g = atStation('engineering')
    expect(buyWeapon(g, 'pulse').error).toBe('error.notStockedHere')
    expect(buyShield(g, 'barrier').error).toBe('error.notStockedHere')
    expect(buyGadget(g, 'nanoHold').ok).toBe(true)
  })

  it('sells no hulls — that is what the planet below is for', () => {
    const g = atStation('science')
    expect(shipsForSale(g)).toEqual([])
    expect(buyShip(g, 'gnat').error).toBe('error.noShipyardHere')
  })

  it('fabrication yards reinforce hulls past a planetary dry dock, and cheaper', () => {
    const g = atStation('engineering')
    // A hull whose repair bill is big enough for a discount to show (the Flea's
    // is one credit a point, and nothing goes below that).
    g.ship.type = 'goliath'
    expect(maxHullUpgradesHere(g)).toBeGreaterThan(MAX_HULL_UPGRADES)
    expect(repairPricePerUnit(g)).toBeLessThan(SHIP_TYPES[g.ship.type].repairCostPerUnit)
    for (let i = 0; i < MAX_HULL_UPGRADES + 1; i++) {
      expect(buyHullUpgrade(g).ok).toBe(true)
    }
    expect(g.ship.hullUpgrades).toBe(MAX_HULL_UPGRADES + 1)
  })

  it('a nanofolded hold is worth far more than a bolt-on bay', () => {
    const g = atStation('engineering')
    const before = totalCargoBays(g.ship)
    expect(buyGadget(g, 'nanoHold').ok).toBe(true)
    expect(totalCargoBays(g.ship) - before).toBe(EXTRA_CARGO_BAYS_ADVANCED)
    expect(EXTRA_CARGO_BAYS_ADVANCED).toBeGreaterThan(EXTRA_CARGO_BAYS)
  })
})

describe('planetary news', () => {
  it('a world in crisis leads with the crisis', () => {
    const g = newGame({ commanderName: 'Test', seed: 3 })
    const sys = g.systems[g.currentSystem]
    sys.status = 'drought'
    sys.politics = 'dictatorship'
    sys.economyType = 'agricultural'
    const items = generateNews(sys, new Rng(9))
    expect(items.length).toBeGreaterThanOrEqual(NEWS_MIN)
    expect(items.length).toBeLessThanOrEqual(NEWS_MAX + 1)
    // The drought is the story of the day, whatever else is running.
    expect(items[0].id.startsWith('drought')).toBe(true)
    // Every story resolves to real dictionary entries, in both locales.
    for (const item of items) {
      expect(item.headlineKey).toBe(`news.${item.id}.headline`)
      expect(t(item.headlineKey)).not.toBe(item.headlineKey)
      expect(t(item.bodyKey)).not.toBe(item.bodyKey)
    }
  })

  it('never runs the same story twice in one bulletin', () => {
    const g = newGame({ commanderName: 'Test', seed: 4 })
    for (let seed = 1; seed < 40; seed++) {
      const items = generateNews(g.systems[seed % g.systems.length], new Rng(seed))
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    }
  })

  it('is themed on the planet, not picked at random from the whole pool', () => {
    const g = newGame({ commanderName: 'Test', seed: 5 })
    const sys = g.systems[g.currentSystem]
    sys.status = 'uneventful'
    sys.politics = 'anarchy'
    sys.specialResource = 'none'
    sys.economyType = 'mining'
    const ids = new Set<string>()
    for (let seed = 1; seed < 60; seed++) {
      for (const item of generateNews(sys, new Rng(seed))) ids.add(item.id)
    }
    // Anarchy and a mining economy show up; a theocracy's fast never can.
    expect(ids.has('piracyRife')).toBe(true)
    expect(ids.has('oreStrike')).toBe(true)
    expect(ids.has('templeFast')).toBe(false)
    expect(ids.has('resortSeason')).toBe(false)
  })

  it('is refreshed on arrival', () => {
    const g = newGame({ commanderName: 'Test', seed: 6 })
    const target = g.systems.find((s) => s.id !== g.currentSystem)!.id
    g.ship.fuel = 999
    warp(g, target)
    expect(systemNews(g.systems[target]).length).toBeGreaterThan(0)
  })
})

describe('wormholes', () => {
  it('the galaxy has both surveyed pairs and unmapped holes', () => {
    const systems = generateGalaxy(1234)
    const paired = systems.filter((s) => s.wormholeTo !== null)
    expect(paired.length).toBe(WORMHOLE_PAIRS * 2)
    // Both ends agree with each other.
    for (const s of paired) expect(systems[s.wormholeTo!].wormholeTo).toBe(s.id)
    const unstable = systems.filter((s) => s.unstableWormhole)
    expect(unstable.length).toBe(UNSTABLE_WORMHOLES)
    // An unmapped hole never shares a sky with a surveyed one.
    for (const s of unstable) expect(s.wormholeTo).toBeNull()
  })

  it('an unmapped wormhole drops you somewhere else, free of charge', () => {
    const g = newGame({ commanderName: 'Test', seed: 90 })
    const from = g.currentSystem
    g.systems[from].unstableWormhole = true
    g.ship.fuel = 4
    const creditsBefore = g.credits
    const res = enterUnstableWormhole(g)
    expect(res.ok).toBe(true)
    expect(g.currentSystem).not.toBe(from)
    expect(res.arrivedAt).toBe(g.currentSystem)
    // No tax, no fuel: it is a hole in the floor, not a road.
    expect(g.credits).toBe(creditsBefore)
    expect(g.ship.fuel).toBe(4)
    // And it puts you down at the far system's capital, properly docked.
    expect(g.currentBody).toBe(0)
    expect(g.systems[g.currentSystem].visited).toBe(true)
  })

  it('throws you anywhere on the chart, not just next door', () => {
    const destinations = new Set<number>()
    for (let seed = 1; seed < 40; seed++) {
      const g = newGame({ commanderName: 'Test', seed })
      g.systems[g.currentSystem].unstableWormhole = true
      const res = enterUnstableWormhole(g)
      if (res.ok) destinations.add(g.currentSystem)
    }
    // Wildly different landing spots across runs — it is not a fixed link.
    expect(destinations.size).toBeGreaterThan(15)
  })

  it('refuses when there is no hole to fall into', () => {
    const g = newGame({ commanderName: 'Test', seed: 91 })
    g.systems[g.currentSystem].unstableWormhole = false
    expect(enterUnstableWormhole(g).error).toBe('error.noWormholeHere')
  })
})

describe('black holes', () => {
  it('a better pilot in a sound hull has better odds of pulling clear', () => {
    const weak = newGame({ commanderName: 'Test', seed: 12 })
    weak.skills.pilot = 1
    weak.ship.hull = 1
    const strong = newGame({ commanderName: 'Test', seed: 12 })
    strong.skills.pilot = 10
    expect(blackHoleEscapeChance(strong)).toBeGreaterThan(blackHoleEscapeChance(weak))
    // Never a certainty, and never hopeless.
    expect(blackHoleEscapeChance(strong)).toBeLessThan(1)
    expect(blackHoleEscapeChance(weak)).toBeGreaterThan(0)
  })

  it('a longer haul is more likely to find one, up to a ceiling', () => {
    expect(blackHoleChance(30)).toBeGreaterThan(blackHoleChance(2))
    expect(blackHoleChance(100000)).toBeLessThanOrEqual(BLACK_HOLE_CHANCE_MAX)
  })

  it('turns up over a run of jumps, and can be fatal', () => {
    let met = 0
    let killed = 0
    for (let seed = 1; seed < 400 && killed === 0; seed++) {
      const g = newGame({ commanderName: 'Test', seed })
      g.ship.fuel = 999
      g.skills.pilot = 1 // a poor helmsman: the well keeps some of them
      const target = g.systems.find((s) => s.id !== g.currentSystem)!.id
      const res = warp(g, target)
      if (!res.blackHole) continue
      met++
      expect(res.blackHole.daysLost).toBeGreaterThan(0)
      if (!res.blackHole.survived) {
        killed++
        // Nothing left of the ship for the caller to salvage.
        expect(g.ship.hull).toBe(0)
      }
    }
    expect(met).toBeGreaterThan(0)
    expect(killed).toBe(1)
  })

  it('a ship lost to one meets nobody else on that leg', () => {
    // A hold full of robots draws pirates on most legs, so a fatal leg that
    // still carried its encounters would show up well inside this many deaths.
    // One galaxy flown on many different days: a leg's dice come from the seed
    // and the date together, and a new galaxy per leg is most of the running time.
    const g = newGame({ commanderName: 'Test', seed: 1 })
    g.skills.pilot = 1
    const target = g.systems.find((s) => s.id !== g.currentSystem)!.id
    const home = g.currentSystem
    let killed = 0
    for (let day = 1; day < 12000 && killed < 12; day++) {
      g.day = day
      g.currentSystem = home
      g.ship.hull = 60
      g.ship.fuel = 999
      g.ship.cargo.robots = 10
      const res = warp(g, target)
      if (!res.blackHole || res.blackHole.survived) continue
      killed++
      expect(res.encounters).toEqual([])
    }
    expect(killed).toBe(12)
  })

  it('reads back as an event the UI can show either way', () => {
    const survived = blackHoleEvent({ survived: true, damage: 12, daysLost: 2, escapeChance: 0.5 })
    expect(survived.bodyKey).toBe('event.blackHole.bodySurvived')
    expect(survived.params?.chance).toBe(50)
    const lost = blackHoleEvent({ survived: false, damage: 40, daysLost: 3, escapeChance: 0.2 })
    expect(lost.bodyKey).toBe('event.blackHole.bodyLost')
  })
})

// Everything below was found by the whole-game bot in `playthrough.test.ts`,
// then pinned here so each rule has a test that names it.
describe('systems a ship could never leave', () => {
  /**
   * Strand the current system: everything else is moved out of reach, bar one
   * neighbour placed exactly `gap` parsecs away, and the wormholes are closed.
   */
  function isolate(g: ReturnType<typeof newGame>, gap: number): void {
    const here = g.systems[g.currentSystem]
    g.systems.forEach((s, i) => {
      s.x = 100000 + i * 1000
      s.y = 100000
    })
    here.x = 0
    here.y = 0
    here.wormholeTo = null
    here.unstableWormhole = false
    const neighbour = g.systems.find((s) => s.id !== here.id)!
    neighbour.x = gap
    neighbour.y = 0
  }

  it('the yard will not sell a hull whose tank cannot reach the nearest star', () => {
    const g = newGame({ commanderName: 'Test', seed: 7 })
    g.credits = 1000000
    g.systems[g.currentSystem].techLevel = 7
    isolate(g, 15)

    // A Gnat flies 14 parsecs: one short, for ever.
    expect(hullRange('gnat')).toBe(14)
    expect(canLeaveSystem(g, 14)).toBe(false)
    expect(shipPurchaseProblem(g, 'gnat')).toBe('error.rangeTooShort')
    const refused = buyShip(g, 'gnat')
    expect(refused.error).toBe('error.rangeTooShort')
    expect(g.ship.type).toBe('flea')
    expect(g.credits).toBe(1000000)

    // A Firefly flies 17 and may be bought.
    expect(shipPurchaseProblem(g, 'firefly')).toBeNull()
    expect(buyShip(g, 'firefly').ok).toBe(true)
  })

  it('a wormhole of either kind counts as a way out', () => {
    const g = newGame({ commanderName: 'Test', seed: 7 })
    isolate(g, 500)
    expect(canLeaveSystem(g, 20)).toBe(false)
    g.systems[g.currentSystem].unstableWormhole = true
    expect(canLeaveSystem(g, 20)).toBe(true)
    g.systems[g.currentSystem].unstableWormhole = false
    g.systems[g.currentSystem].wormholeTo = g.systems.find((s) => s.id !== g.currentSystem)!.id
    expect(canLeaveSystem(g, 20)).toBe(true)
  })

  it('a tank extension is not unbolted where only it can get the ship out', () => {
    const g = newGame({ commanderName: 'Test', seed: 8 })
    g.ship.gadgets = ['fuelCompactor']
    g.ship.fuel = maxFuel(g.ship) // 23: the compactor's three on top of twenty
    isolate(g, 22)
    expect(sellGadget(g, 0).error).toBe('error.rangeTooShort')
    expect(g.ship.gadgets).toEqual(['fuelCompactor'])

    // With a star inside the plain tank's reach it comes off — and the fuel the
    // smaller tank cannot hold goes with it, rather than reading 23/20.
    isolate(g, 12)
    expect(sellGadget(g, 0).ok).toBe(true)
    expect(g.ship.fuel).toBe(maxFuel(g.ship))
  })

  it('an unmapped wormhole never spits a ship out where it cannot fly on', () => {
    // The shortest tank in the catalogue, through every hole in forty galaxies.
    let falls = 0
    for (let seed = 1; seed <= 40; seed++) {
      const base = newGame({ commanderName: 'Test', seed })
      for (const hole of base.systems.filter((s) => s.unstableWormhole)) {
        const g = newGame({ commanderName: 'Test', seed })
        g.ship.type = 'goliath'
        g.currentSystem = hole.id
        g.day = 1 + hole.id // the far end is drawn off the day
        const res = enterUnstableWormhole(g)
        expect(res.ok).toBe(true)
        falls++
        expect(canLeaveSystem(g, maxFuel(g.ship))).toBe(true)
      }
    }
    expect(falls).toBeGreaterThan(300)
  })

  it('no contract is posted to, and no convoy run to, a system the ship could not return from', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = newGame({ commanderName: 'Test', seed })
      g.ship.type = 'goliath'
      for (const q of generateQuestBoard(g, new Rng(seed))) {
        if (q.targetSystem === g.currentSystem) continue // a fetch comes back here
        expect(canLeaveSystem(g, maxFuel(g.ship), q.targetSystem)).toBe(true)
      }
    }

    // And a convoy signed for in one hull is refused in a shorter-legged one.
    const g = newGame({ commanderName: 'Test', seed: 300 })
    g.ship.type = 'mosquito'
    g.ship.weapons = ['pulse', 'pulse']
    g.ship.shields = ['energy']
    g.ship.shieldPoints = [100]
    const target = g.systems.find((s) => s.id !== g.currentSystem)!
    const q: Quest = {
      id: 'far',
      type: 'escort',
      giverSystem: g.currentSystem,
      targetSystem: target.id,
      reward: 5000,
      status: 'offered'
    }
    acceptQuest(g, q)
    // Maroon the destination: nothing within any tank, and no wormhole.
    target.x = -50000
    target.y = -50000
    target.wormholeTo = null
    target.unstableWormhole = false
    const res = runEscort(g, q.id, new Rng(1))
    expect(res.error).toBe('error.escortTooFar')
    expect(g.currentSystem).toBe(q.giverSystem)
  })
})

describe('a wormhole pair within drive range', () => {
  function pair(gap: number): ReturnType<typeof newGame> {
    const g = newGame({ commanderName: 'Test', seed: 21 })
    const here = g.systems[g.currentSystem]
    const far = g.systems.find((s) => s.id !== here.id)!
    far.x = here.x + gap
    far.y = here.y
    here.wormholeTo = far.id
    far.wormholeTo = here.id
    return g
  }

  it('is flown on the drive when the toll cannot be paid', () => {
    const g = pair(10)
    const far = g.systems[g.currentSystem].wormholeTo!
    g.credits = 0
    expect(warpRoute(g, far)).toBe('drive')
    expect(warp(g, far).ok).toBe(true)
    expect(g.currentSystem).toBe(far)
    expect(g.log.some((l) => l.key === 'log.wormhole')).toBe(false)
  })

  it('goes through the hole, for the toll, when it can be paid', () => {
    const g = pair(10)
    const far = g.systems[g.currentSystem].wormholeTo!
    g.credits = 5000
    expect(warpRoute(g, far)).toBe('wormhole')
    expect(warp(g, far).ok).toBe(true)
    expect(g.currentSystem).toBe(far)
    expect(g.log.some((l) => l.key === 'log.wormhole')).toBe(true)
  })

  it('is refused only when neither the purse nor the tank will do', () => {
    const g = pair(200)
    const far = g.systems[g.currentSystem].wormholeTo!
    g.credits = 0
    expect(warpRoute(g, far)).toBeNull()
    expect(warp(g, far).error).toBe('error.cannotAffordWormhole')
    expect(wormholeTax(g)).toBeGreaterThan(0)
  })
})

describe('rules the combat screen used to keep for the engine', () => {
  it('only a hauler nobody has fired on can be waved away', () => {
    const g = newGame({ commanderName: 'Test', seed: 30 })
    for (const kind of ['pirate', 'police', 'bountyHunter', 'alien'] as EncounterKind[]) {
      const enc = testEncounter(kind)
      resolveRound(g, enc, 'ignore', new Rng(1))
      expect(enc.status).toBe('ongoing')
      expect(enc.round).toBe(0) // refused outright: nothing was spent on it
    }
    const hauler = testEncounter('trader')
    resolveRound(g, hauler, 'ignore', new Rng(1))
    expect(hauler.status).toBe('ignored')
  })

  it('amounts are whole units, whatever was typed', () => {
    const g = newGame({ commanderName: 'Test', seed: 31 })
    const sys = g.systems[g.currentSystem]
    sys.buyPrice.water = 10
    sys.sellPrice.water = 9
    sys.qty.water = 50
    g.skills.trader = 0

    expect(buyGood(g, 'water', 2.7).ok).toBe(true)
    expect(g.ship.cargo.water).toBe(2)
    expect(g.credits).toBe(1000 - 20)
    expect(sellGood(g, 'water', 1.9).ok).toBe(true)
    expect(g.ship.cargo.water).toBe(1)
    expect(sellGood(g, 'water', 0.9).ok).toBe(false) // less than one unit is none

    expect(getLoan(g, 100.5).ok).toBe(true)
    expect(g.debt).toBe(100)
    expect(payDebt(g, 50.99).ok).toBe(true)
    expect(g.debt).toBe(50)
    for (const junk of [NaN, Infinity, -Infinity, -5]) {
      expect(getLoan(g, junk).ok).toBe(false)
      expect(payDebt(g, junk).ok).toBe(false)
      expect(buyGood(g, 'water', junk).ok).toBe(false)
    }
    expect(Number.isInteger(g.credits)).toBe(true)
    expect(Number.isInteger(g.debt)).toBe(true)
  })
})

describe('two contracts for the same cargo', () => {
  it('count as ready only as far as the hold will actually stretch', () => {
    const g = newGame({ commanderName: 'Test', seed: 40 })
    const fetch = (id: string): Quest => ({
      id,
      type: 'fetch',
      giverSystem: g.currentSystem,
      targetSystem: g.currentSystem,
      reward: 1000,
      status: 'offered',
      good: 'ore',
      amount: 5
    })
    acceptQuest(g, fetch('a'))
    acceptQuest(g, fetch('b'))

    g.ship.cargo.ore = 5 // hauled in: nothing on the local ledger
    // Either could be handed in, taken alone…
    expect(activeQuests(g).every((q) => canTurnIn(g, q))).toBe(true)
    // …but not both, and the badge must say so.
    expect(questsReadyToTurnIn(g).map((q) => q.id)).toEqual(['a'])

    g.ship.cargo.ore = 10
    expect(questsReadyToTurnIn(g).map((q) => q.id)).toEqual(['a', 'b'])
    for (const q of questsReadyToTurnIn(g)) expect(turnInQuest(g, q.id)).not.toBeNull()
    expect(g.ship.cargo.ore).toBe(0)
  })
})

describe('losing the ship', () => {
  it('with a pod: a bare Flea, the insurer pays for the hull lost, the books are cleared', () => {
    const g = newGame({ commanderName: 'Test', seed: 50 })
    g.ship.type = 'firefly'
    g.ship.weapons = ['beam']
    g.ship.escapePod = true
    g.ship.crew = ['pax']
    g.insurance = true
    g.noClaim = 30
    g.ship.cargo.ore = 6
    g.buyingPrice.ore = 80
    noteLocalSourcing(g, 'ore', 6)
    const worth = shipValue(g.ship)
    const before = g.credits

    expect(abandonShip(g)).toBe(true)
    expect(g.ship.type).toBe('flea')
    expect(g.ship.hull).toBe(maxHull(g.ship))
    expect(g.ship.escapePod).toBe(false)
    expect(g.ship.crew).toEqual([])
    expect(usedCargoBays(g.ship)).toBe(0)
    expect(g.buyingPrice.ore).toBe(0)
    expect(g.sourcedHere?.ore).toBe(0)
    // Paid on the Firefly that was lost, not on the Flea handed over.
    expect(g.credits).toBe(before + worth)
    expect(g.insurance).toBe(false)
    expect(g.noClaim).toBe(0)
  })

  it('without one: nothing changes, and the caller is told the run is over', () => {
    const g = newGame({ commanderName: 'Test', seed: 51 })
    g.ship.hull = 0
    const snapshot = JSON.stringify(g)
    expect(abandonShip(g)).toBe(false)
    expect(JSON.stringify(g)).toBe(snapshot)
  })

  it('a passenger does not ride in a one-man pod: the contract lapses', () => {
    const g = newGame({ commanderName: 'Test', seed: 52 })
    g.ship.type = 'firefly'
    g.ship.escapePod = true
    acceptQuest(g, {
      id: 'vip',
      type: 'passenger',
      giverSystem: g.currentSystem,
      targetSystem: g.systems.find((s) => s.id !== g.currentSystem)!.id,
      reward: 900,
      status: 'offered',
      passengerName: 'Envoy Sarn'
    })
    expect(passengersAboard(g)).toBe(1)
    expect(abandonShip(g)).toBe(true)
    expect(passengersAboard(g)).toBe(0)
    expect(activeQuests(g)).toEqual([])
    expect(g.log.some((l) => l.key === 'quest.passengerLost')).toBe(true)
    // The Flea has no cabin to have double-booked.
    expect(freeBerths(g)).toBe(0)
  })
})

describe('alien raiders hunt ships worth hunting', () => {
  it('take no interest in a commander with nothing, and full interest in a rich one', () => {
    const g = newGame({ commanderName: 'Test', seed: 60 })
    expect(alienChance(g)).toBe(0)

    g.credits = ALIEN_NOTICE_WORTH // plus the Flea: just over the line
    expect(alienChance(g)).toBeGreaterThan(0)
    expect(alienChance(g)).toBeLessThan(ALIEN_CHANCE * 0.05)

    const middling = alienChance({ ...g, credits: (ALIEN_NOTICE_WORTH + ALIEN_FULL_WORTH) / 2 })
    expect(middling).toBeGreaterThan(ALIEN_CHANCE * 0.4)
    expect(middling).toBeLessThan(ALIEN_CHANCE * 0.6)

    g.credits = ALIEN_FULL_WORTH * 10
    expect(alienChance(g)).toBe(ALIEN_CHANCE)
  })

  it('never jump a new commander, and do jump a wealthy one', () => {
    let poorAliens = 0
    let richAliens = 0
    // Rolling for an encounter reads the state and changes nothing in it, so
    // the two commanders can be met four thousand times each.
    const poor = newGame({ commanderName: 'Test', seed: 61 })
    const rich = newGame({ commanderName: 'Test', seed: 61 })
    rich.credits = ALIEN_FULL_WORTH * 2
    for (let seed = 1; seed <= 4000; seed++) {
      if (rollEncounter(poor, new Rng(seed))?.kind === 'alien') poorAliens++
      if (rollEncounter(rich, new Rng(seed))?.kind === 'alien') richAliens++
    }
    expect(poorAliens).toBe(0)
    // 1.5% of 4000 is 60; anything in the neighbourhood proves they still come.
    expect(richAliens).toBeGreaterThan(30)
    expect(richAliens).toBeLessThan(100)
  })
})

describe('what draws pirates is what the hold is worth', () => {
  it('a hold full of water adds almost nothing; a hold of gems adds a lot, to a ceiling', () => {
    const water = newGame({ commanderName: 'Test', seed: 70 })
    water.ship.cargo.water = totalCargoBays(water.ship)
    expect(pirateCargoChance(water)).toBeGreaterThan(0)
    expect(pirateCargoChance(water)).toBeLessThanOrEqual(PIRATE_BULK_RISK + 0.005)

    const gems = newGame({ commanderName: 'Test', seed: 70 })
    gems.ship.cargo.gems = totalCargoBays(gems.ship)
    // Ten bays of water are worth 300 credits; ten of gems, thousands.
    expect(pirateCargoValue(gems)).toBeGreaterThan(pirateCargoValue(water) * 10)
    expect(pirateCargoChance(gems)).toBeGreaterThan(pirateCargoChance(water) + 0.01)

    gems.ship.cargo.gems = 100000 // more loot than any hold: the cap, not a certainty
    expect(pirateCargoChance(gems)).toBeCloseTo(PIRATE_BULK_RISK + PIRATE_VALUE_RISK, 10)
    expect(pirateCargoChance(gems)).toBeLessThan(0.2)
  })
})

describe('a ship with no money and no fuel', () => {
  /** Park the ship `gap` parsecs from its only neighbour, wormholes closed. */
  function maroon(g: ReturnType<typeof newGame>, gap: number): void {
    const here = g.systems[g.currentSystem]
    g.systems.forEach((s, i) => {
      s.x = 100000 + i * 1000
      s.y = 100000
    })
    here.x = 0
    here.y = 0
    here.wormholeTo = null
    here.unstableWormhole = false
    const neighbour = g.systems.find((s) => s.id !== here.id)!
    neighbour.x = gap
    neighbour.y = 0
  }

  it('is offered just enough fuel to reach the nearest star, on account', () => {
    const g = newGame({ commanderName: 'Test', seed: 80 })
    maroon(g, 12)
    g.ship.fuel = 4
    g.credits = 3
    const pump = fuelPricePerParsec(g)

    const offer = emergencyFuelOffer(g)
    expect(offer).toEqual({ parsecs: 8, cost: 8 * pump * EMERGENCY_FUEL_MARKUP })

    const res = takeEmergencyFuel(g)
    expect(res.ok).toBe(true)
    expect(g.ship.fuel).toBe(12)
    // The purse goes towards it first; the rest is debt.
    expect(g.credits).toBe(0)
    expect(g.debt).toBe(offer!.cost - 3)
    expect(g.log[0].key).toBe('log.emergencyFuel')
    // And the jump it was for can now be made.
    const neighbour = g.systems.find((s) => s.id !== g.currentSystem)!
    expect(warpRoute(g, neighbour.id)).toBe('drive')

    // It is a way out, not a pump: once the star is in reach there is no more.
    expect(emergencyFuelOffer(g)).toBeNull()
    expect(takeEmergencyFuel(g).error).toBe('error.notStranded')
  })

  it('is advanced the fuel even past the bank\'s loan limit', () => {
    const g = newGame({ commanderName: 'Test', seed: 81 })
    maroon(g, 12)
    g.ship.fuel = 0
    g.credits = 0
    g.debt = 50000 // far beyond anything the bank would lend
    expect(getLoan(g, 100).ok).toBe(false)
    expect(takeEmergencyFuel(g).ok).toBe(true)
    expect(g.ship.fuel).toBe(12)
    expect(g.debt).toBeGreaterThan(50000)
  })

  it('is not offered it while there is any ordinary way to leave', () => {
    const g = newGame({ commanderName: 'Test', seed: 82 })
    maroon(g, 12)

    g.ship.fuel = 12 // the tank already reaches
    g.credits = 0
    expect(emergencyFuelOffer(g)).toBeNull()

    g.ship.fuel = 4 // short, but the pump price can be paid
    g.credits = 8 * fuelPricePerParsec(g)
    expect(emergencyFuelOffer(g)).toBeNull()

    g.credits = 0
    expect(emergencyFuelOffer(g)).not.toBeNull()
    maroon(g, 500) // nothing within a full tank: fuel is not what is missing
    expect(emergencyFuelOffer(g)).toBeNull()
  })

  it('is passed through a wormhole on account when that is the only way out', () => {
    const g = newGame({ commanderName: 'Test', seed: 83 })
    maroon(g, 500)
    const here = g.systems[g.currentSystem]
    const far = g.systems.find((s) => s.id !== here.id)!
    here.wormholeTo = far.id
    far.wormholeTo = here.id
    g.credits = 5
    const tax = wormholeTax(g)
    expect(tax).toBeGreaterThan(5)

    expect(tollOnAccount(g)).toBe(true)
    expect(warpRoute(g, far.id)).toBe('wormhole')
    expect(warp(g, far.id).ok).toBe(true)
    expect(g.currentSystem).toBe(far.id)
    expect(g.log.some((l) => l.key === 'log.tollOnAccount')).toBe(true)
    expect(g.debt).toBeGreaterThanOrEqual((tax - 5) * EMERGENCY_FUEL_MARKUP)
  })

  it('is not passed through on account while another way out exists', () => {
    const g = newGame({ commanderName: 'Test', seed: 84 })
    maroon(g, 500)
    const here = g.systems[g.currentSystem]
    const far = g.systems.find((s) => s.id !== here.id)!
    here.wormholeTo = far.id
    g.credits = 0

    here.unstableWormhole = true // a free hole to fall into
    expect(tollOnAccount(g)).toBe(false)
    expect(warpRoute(g, far.id)).toBeNull()

    here.unstableWormhole = false
    maroon(g, 12) // a star within the tank
    here.wormholeTo = far.id
    expect(tollOnAccount(g)).toBe(false)
  })
})

describe('passengers take a berth', () => {
  function passenger(g: ReturnType<typeof newGame>, id: string): Quest {
    return {
      id,
      type: 'passenger',
      giverSystem: g.currentSystem,
      targetSystem: g.systems.find((s) => s.id !== g.currentSystem)!.id,
      reward: 900,
      status: 'offered',
      passengerName: 'Lady Perrin'
    }
  }

  /** A medium hull: four berths, so three beyond the commander's own. */
  function fourBerthShip(g: ReturnType<typeof newGame>): void {
    const hull = SHIP_TYPE_IDS.find((id) => SHIP_TYPES[id].crewQuarters === 4)!
    g.ship.type = hull
    g.ship.crew = []
    g.ship.robots = []
  }

  it('one cabin, one passenger: the second posting is refused', () => {
    const g = newGame({ commanderName: 'Test', seed: 90 })
    fourBerthShip(g)
    g.ship.crew = ['pax', 'mira'] // two of the three spare berths are hands'
    expect(freeBerths(g)).toBe(1)

    const first = passenger(g, 'p1')
    expect(boardQuestProblem(g, first)).toBeNull()
    acceptQuest(g, first)
    expect(passengersAboard(g)).toBe(1)
    expect(freeBerths(g)).toBe(0)

    // It used to pass: only an empty berth was checked for, never taken.
    expect(boardQuestProblem(g, passenger(g, 'p2'))).toBe('error.noQuarters')
  })

  it('a hand cannot be hired, nor a robot bought, into a passenger\'s cabin', () => {
    const g = newGame({ commanderName: 'Test', seed: 91 })
    fourBerthShip(g)
    g.credits = 1000000
    const sys = g.systems[g.currentSystem]
    sys.techLevel = 7
    sys.mercenaryIds = ['pax', 'mira']
    for (const id of ['p1', 'p2', 'p3']) acceptQuest(g, passenger(g, id))
    expect(freeQuarters(g.ship)).toBe(3) // the bunks are physically empty…
    expect(freeBerths(g)).toBe(0) // …and all three spoken for

    expect(hireMercenary(g, 'pax').error).toBe('error.noQuarters')
    expect(buyRobot(g, Object.keys(ROBOTS)[0]).error).toBe('error.noQuarters')

    // Deliver one, and the cabin is free again.
    g.quests[0].status = 'completed'
    expect(freeBerths(g)).toBe(1)
    expect(hireMercenary(g, 'pax').ok).toBe(true)
  })

  it('a new hull must have a cabin for everyone already aboard', () => {
    const g = newGame({ commanderName: 'Test', seed: 92 })
    fourBerthShip(g)
    g.credits = 10000000
    g.systems[g.currentSystem].techLevel = 7
    g.ship.crew = ['pax']
    acceptQuest(g, passenger(g, 'p1'))

    // A Flea has the commander's seat and nothing else.
    expect(shipPurchaseProblem(g, 'flea')).toBe('error.passengersNeedBerths')
    expect(buyShip(g, 'flea').error).toBe('error.passengersNeedBerths')

    // A two-berth hull takes the passenger — and has no bunk left for the hand.
    const twoBerth = SHIP_TYPE_IDS.find(
      (id) => SHIP_TYPES[id].crewQuarters === 2 && shipPurchaseProblem(g, id) === null
    )!
    expect(buyShip(g, twoBerth).ok).toBe(true)
    expect(g.ship.crew).toEqual([])
    expect(freeBerths(g)).toBe(0)
    expect(passengersAboard(g)).toBe(1)
  })
})

describe('a galaxy that moves on', () => {
  it('ends crises and starts new ones, without emptying or flooding the chart', () => {
    const g = newGame({ commanderName: 'T', seed: 77 })
    const before = g.systems.map((s) => s.status)
    for (let i = 0; i < 200; i++) advanceDay(g)
    const after = g.systems.map((s) => s.status)
    expect(after).not.toEqual(before)
    const troubled = after.filter((s) => s !== 'uneventful').length / after.length
    expect(troubled).toBeGreaterThan(0.2)
    expect(troubled).toBeLessThan(0.65)
  })

  it('is replayed identically from the same seed', () => {
    const run = (): string[] => {
      const g = newGame({ commanderName: 'T', seed: 78 })
      for (let i = 0; i < 50; i++) advanceDay(g)
      return g.systems.map((s) => s.status)
    }
    expect(run()).toEqual(run())
  })

  it('leaves alone the port the ship is in and the crisis a relief run is bound for', () => {
    const g = newGame({ commanderName: 'T', seed: 79 })
    const target = g.systems.find((s) => s.id !== g.currentSystem)!
    target.status = 'plague'
    g.systems[g.currentSystem].status = 'drought'
    acceptQuest(g, {
      id: 'r1', type: 'relief', giverSystem: g.currentSystem, targetSystem: target.id,
      reward: 1, status: 'offered', good: 'medicine', amount: 1
    })
    for (let i = 0; i < 300; i++) advanceDay(g)
    expect(target.status).toBe('plague')
    expect(g.systems[g.currentSystem].status).toBe('drought')
  })
})

describe('firing on the police', () => {
  it('is a crime on the first shot, once, and ends the inspection', () => {
    const g = newGame({ commanderName: 'T', seed: 80 })
    const enc = testEncounter('police', { hull: 5000, maxHull: 5000 })
    enc.bribeCost = 100
    resolveRound(g, enc, 'attack', new Rng(1))
    expect(g.record.policeRecord).toBe(-POLICE_ASSAULT_KARMA)
    resolveRound(g, enc, 'attack', new Rng(2))
    expect(g.record.policeRecord).toBe(-POLICE_ASSAULT_KARMA)

    // Submitting used to wave the shooter on with a better record than before.
    const { round } = enc
    resolveRound(g, enc, 'submit', new Rng(3))
    resolveRound(g, enc, 'bribe', new Rng(4))
    expect(enc.status).toBe('ongoing')
    expect(enc.round).toBe(round)
    expect(g.credits).toBe(1000)
  })

  it('needs a gun: an unarmed ship commits nothing', () => {
    const g = newGame({ commanderName: 'T', seed: 80 })
    g.ship.weapons = []
    const enc = testEncounter('police')
    resolveRound(g, enc, 'attack', new Rng(1))
    expect(g.record.policeRecord).toBe(0)
    resolveRound(g, enc, 'submit', new Rng(2))
    expect(enc.status).toBe('inspected')
  })
})

describe('a bounty target that gives up', () => {
  it('settles the contract just as a wreck does', () => {
    const g = newGame({ commanderName: 'T', seed: 81 })
    acceptQuest(g, {
      id: 'b1', type: 'bounty', giverSystem: g.currentSystem, targetSystem: g.currentSystem,
      reward: 3000, status: 'offered', bountyName: 'Vex'
    })
    let surrendered = false
    for (let seed = 1; seed < 500 && !surrendered; seed++) {
      const enc = testEncounter('pirate', { hull: 25, maxHull: 1000 })
      enc.bountyQuestId = 'b1'
      enc.bountyName = 'Vex'
      g.ship.weapons = ['pulse']
      // Too tough to kill in one volley, too hurt to be sure of fighting on.
      enc.opponent.shieldPoints = 20
      resolveRound(g, enc, 'attack', new Rng(seed))
      if (enc.status !== 'oppSurrendered') continue
      surrendered = true
      expect(g.credits).toBe(1000 + 3000)
      expect(g.quests.find((q) => q.id === 'b1')?.status).toBe('completed')
      expect(enc.messages.map((m) => m.key)).toContain('encounter.bounty.done')
    }
    expect(surrendered).toBe(true)
  })
})

describe('the job board', () => {
  it('always posts something a starting ship can take on', () => {
    const g = newGame({ commanderName: 'T', seed: 82 })
    for (let seed = 1; seed <= 300; seed++) {
      const board = generateQuestBoard(g, new Rng(seed))
      expect(board.some((q) => boardQuestProblem(g, q) === null)).toBe(true)
    }
  })

  it('sends relief to several nearby crises, not to one star for the whole galaxy', () => {
    const g = newGame({ commanderName: 'T', seed: 83 })
    const targets = new Set<number>()
    for (let seed = 1; seed <= 200; seed++) {
      for (const q of generateQuestBoard(g, new Rng(seed))) {
        if (q.type === 'relief') targets.add(q.targetSystem)
      }
    }
    expect(targets.size).toBeGreaterThan(1)
  })
})

describe('the best buyer the captain knows of', () => {
  it('is the dearest visited market in range, and only if it beats this one', () => {
    const g = newGame({ commanderName: 'T', seed: 84 })
    const here = g.systems[g.currentSystem]
    const others = g.systems.filter((s) => s.id !== here.id)
    const near = others
      .filter((s) => systemDistance(here, s) <= maxFuel(g.ship))
      .sort((a, b) => a.id - b.id)[0]
    const far = others.find((s) => systemDistance(here, s) > maxFuel(g.ship))!
    here.buyPrice.water = 40
    here.sellPrice.water = 36
    near.sellPrice.water = 90
    far.sellPrice.water = 500

    // Prices nobody has seen are not the player's to know.
    expect(bestKnownBuyer(g, 'water')).toBeNull()
    near.visited = true
    far.visited = true
    expect(bestKnownBuyer(g, 'water')).toEqual({
      systemId: near.id, price: 90, distance: systemDistance(here, near)
    })
    near.sellPrice.water = 30
    expect(bestKnownBuyer(g, 'water')).toBeNull()
  })
})

describe('crew, androids and the purse', () => {
  const POSTS = ['pilot', 'fighter', 'engineer', 'electrician'] as const
  /** A ship big enough for a crew, with money to pay it. */
  function crewed(crew: string[] = [], type: ShipTypeId = 'atlas') {
    const g = newGame({ commanderName: 'T', seed: 7 })
    g.ship.type = type
    g.ship.hull = 100
    g.ship.crew = crew
    g.credits = 1_000_000
    currentSystem(g).techLevel = 7
    return g
  }

  it('another pair of hands never makes a post worse', () => {
    const ids = Object.keys(MERCENARIES)
    for (const type of ['firefly', 'hornet', 'atlas'] as ShipTypeId[]) {
      const g = crewed([], type)
      for (const a of ids) {
        g.ship.crew = [a]
        const before = effectiveSkills(g)
        for (const b of ids) {
          if (a === b) continue
          g.ship.crew = [a, b]
          const after = effectiveSkills(g)
          for (const p of POSTS) {
            if (after[p] < before[p]) throw new Error(`${type}: ${b} joining ${a} cost ${p}`)
          }
        }
      }
    }
  })

  it('a dismissed hand is listed once in a hall that already had them', () => {
    const g = crewed(['alyssa'])
    currentSystem(g).mercenaryIds = ['alyssa', 'bran']
    expect(fireMercenary(g, 'alyssa').ok).toBe(true)
    expect(currentSystem(g).mercenaryIds).toEqual(['alyssa', 'bran'])
  })

  it('a smaller hull trades in the androids and leaves the hands at the hall', () => {
    const g = crewed(['alyssa', 'bran'])
    g.ship.robots = ['helm']
    currentSystem(g).mercenaryIds = []
    const net = shipNetPrice(g, 'gnat')
    const moved = crewTransfer(g, 'gnat')
    expect(moved).toMatchObject({ crew: ['alyssa'], crewLeft: ['bran'], robotsSold: ['helm'] })
    expect(moved.robotCredit).toBe(58500)
    const purse = g.credits
    // The seed's capital may be out of a Gnat's range; that is another rule.
    currentSystem(g).unstableWormhole = true
    expect(buyShip(g, 'gnat').ok).toBe(true)
    expect(g.credits).toBe(purse - net)
    expect(g.ship.crew).toEqual(['alyssa'])
    expect(g.ship.robots).toEqual([])
    expect(currentSystem(g).mercenaryIds).toEqual(['bran'])
  })

  it('a hull with room keeps everyone', () => {
    const g = crewed(['alyssa'], 'firefly')
    g.ship.robots = ['helm']
    expect(crewTransfer(g, 'atlas')).toEqual({
      crew: ['alyssa'], robots: ['helm'], crewLeft: [], robotsSold: [], robotCredit: 0
    })
  })

  it('an unpaid crew walks out, and the player is told', () => {
    const g = crewed(['alyssa', 'bran'])
    g.credits = 109
    const told = advanceDay(g)
    expect(g.ship.crew).toEqual([])
    expect(told).toMatchObject({ role: null, params: { count: 2, wages: 110 } })
    const paid = crewed(['alyssa', 'bran'])
    paid.credits = 110
    expect(advanceDay(paid)).toBeNull()
    expect(paid.ship.crew).toHaveLength(2)
    expect(paid.credits).toBe(0)
  })

  it('the premium quoted is the premium charged', () => {
    const g = crewed()
    g.insurance = true
    g.noClaim = 20
    const { credits } = g
    const premium = insurancePremium(g)
    advanceDay(g)
    expect(credits - g.credits).toBe(premium)
  })

  it('the day a fire costs is charged like any other', () => {
    let seen = 0
    for (let seed = 1; seed < 400 && seen === 0; seed++) {
      const g = crewed(['pax'])
      g.skills = { pilot: 1, fighter: 1, trader: 1, engineer: 1, electrician: 1 }
      const { day, credits } = g
      const incident = advanceDay(g, new Rng(seed))
      if (incident?.role !== 'electrician') continue
      seen++
      expect(g.day).toBe(day + 2)
      expect(credits - g.credits).toBe(2 * MERCENARIES.pax.wage)
    }
    expect(seen).toBe(1)
  })

  it('a pod is towed out of a system its Flea could never leave', () => {
    const g = crewed()
    const lost = currentSystem(g)
    lost.wormholeTo = null
    lost.unstableWormhole = false
    lost.x = 5000
    g.ship.escapePod = true
    g.currentBody = 1
    expect(abandonShip(g)).toBe(true)
    expect(g.currentSystem).not.toBe(lost.id)
    expect(g.currentBody).toBe(0)
    expect(canLeaveSystem(g, hullRange('flea'))).toBe(true)

    const near = crewed()
    near.ship.escapePod = true
    const at = near.currentSystem
    currentSystem(near).unstableWormhole = true
    abandonShip(near)
    expect(near.currentSystem).toBe(at)
  })
})
