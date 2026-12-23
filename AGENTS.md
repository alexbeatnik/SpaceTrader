# AGENTS.md

Guidance for AI coding agents working in the **Space Trader** repository.

## What this project is

A modern remake of the classic *Space Trader* game, built with **React +
TypeScript** and shipped to two hosts from one renderer: a **desktop** app
(Electron, bundled with electron-vite) and an **Android** app (Capacitor,
bundled with Vite). See `README.md` for the feature overview and `src/` layout,
and "Two hosts" below before touching anything platform-shaped.

## Golden rules

1. **All code comments and documentation are written in English.** UI text is
   the only exception — it is localized and lives exclusively in
   `src/i18n/locales/`.
2. **Never hard-code user-facing strings in the engine or components.** The
   engine emits stable ids + params; the UI resolves them via `@i18n/index`
   (`t`, `renderMessage`, and the `*Name` helpers). Add new strings to **both**
   `en.ts` and `uk.ts` with matching key structure. A message param may itself
   carry an i18n key to be localized inline — `renderMessage` auto-translates
   `good`, `ship`, `name` (mercenary), and any `skill`/`status` param whose value
   starts with `skill.`/`status.`. Bounty-pirate and passenger names are proper
   nouns, not dictionary ids: pass them as `bounty`/`passenger` params (verbatim
   interpolation) — **never** as `name`, which is reserved for mercenary ids.
3. **Keep the engine pure.** Everything under `src/game/` must have **no imports
   from React, Electron, the DOM, or the renderer.** The engine takes and mutates
   a plain `GameState` and returns typed `ActionResult`s. This keeps it testable
   and portable (a web build could reuse it verbatim).
4. **Determinism matters.** Galaxy generation and any world logic use the seeded
   `Rng` (`src/game/engine/rng.ts`), never `Math.random` **and never the wall
   clock** — `Date.now()` breaks a seeded replay just as thoroughly. Anything
   needing a unique id counts up in the save instead (see `nextQuestId`, which
   keeps its sequence in `state.flags.questSeq`).
   Per-fight dice come from `Encounter.seed`, drawn once when the encounter is
   built; rounds resolve on `seed ^ round`. Deriving them from the calendar
   instead made two fights on one leg roll an identical sequence.
5. **Never put layout in an inline `style`.** An inline style outranks every
   media query, so anything written that way is frozen at its desktop value on a
   phone. This has bitten five times — `grid-template-columns` on both maps,
   `justify-content` on the market's buttons, `display: flex` on combat's, and a
   `maxHeight` on the escort log — each one invisible to `tsc` and to every test.
   Use a class. Inline styles are fine for values that are genuinely per-instance
   and not layout (a computed meter width, a per-good colour).

## Architecture

- `src/game/data/` — static tables (goods, ships, equipment, stations,
  governments, economies, mercenaries, names). Pure data, no logic.
- `src/game/engine/` — types, RNG, galaxy, location, market, travel, combat,
  warp, in-system travel, mining, news, events, quests, reputation, and the
  `game.ts` action layer. `src/game/index.ts` is the public barrel; import engine
  symbols through `@game/index`, not deep paths.
  `advanceDay(state)` (in `game.ts`) is the shared daily tick used by `warp`,
  `mine` and `travelToBody` — reuse it rather than re-implementing
  wages/interest/insurance.
- `src/i18n/` — locale dictionaries and helpers. **English is the primary
  locale**: the default on a fresh install, the first entry in `LOCALES` (which
  is the order the toggle offers), and the fallback for any key a translation
  is missing. `uk.ts` must mirror its key structure exactly.
- `src/renderer/src/store/gameStore.ts` — the **only** bridge between UI and
  engine. Components call store actions; the store calls engine functions,
  `structuredClone`s the mutated `GameState` to trigger React updates, and turns
  `ActionResult`s into toasts via `renderMessage`. `applyResult` **persists to
  the autosave slot on every successful action** — don't add a state-changing
  path that skips it, or the change lives only in memory until the next jump and
  is lost on quit.
- `src/main/` + `src/preload/` — Electron shell, the save-slot IPC
  (`window.api.saveGame/loadGame/listSaves/deleteSave`, all slot-addressed) and
  the self-updater (`src/main/updater.ts`). **Desktop only** — the Android build
  serves the same renderer with no preload at all, which is why
  `window.api` is typed optional.
- `src/renderer/src/platform/` — the host abstraction. See "Two hosts" below.

- `src/shared/` — code every host needs. `saves.ts` (the on-disk format),
  `saveQueue.ts` (write ordering, used by both hosts) and `updates.ts` (the
  `UpdateStatus` union). It imports nothing from the engine on purpose: main has
  to list and validate slots without understanding a `GameState`, and the mobile
  bundle has to name update states without pulling in electron-updater.

### Two hosts: Electron and Android

One renderer, two shells. `src/renderer/src/platform/` names everything that
differs and gives each host its own answer; **nothing outside that folder may
reach for `window.api`, Capacitor, or `navigator.userAgent` to decide where it
is running.**

- `getPlatform()` decides once and caches. The test is `window.api` — it exists
  only because Electron's preload script put it there, which is a fact about the
  build rather than a guess. Everything else goes through Capacitor, whose
  plugins ship web implementations, so `npm run dev:web` in a browser exercises
  the same storage code that ships in the APK.
- `platform.saves` is the only way to touch a slot. Electron proxies the preload
  bridge; Capacitor writes one JSON file per slot under `Directory.Data` with
  the same filenames and the same envelope the desktop writes, so a save copied
  between the two is readable.
- `platform.updates` is **null on Android** — the Play Store owns installing
  versions there, and a panel whose only possible answer is "not supported here"
  is worse than no panel. `<UpdatePanel>` returns null when it is absent.
- `platform.kind` is `electron | android | ios | web`; `platform.touch` is a
  separate flag because a tablet in landscape is wide but has no cursor. Prefer
  a CSS media query over either — see below.

**The write queue is shared, deliberately.** `src/shared/saveQueue.ts` holds the
ordering guarantees that used to live in `main/saveStore.ts`. Autosaves fire
without being awaited on every host, and on Android every write is an async hop
across the Capacitor bridge, so two writes racing for one slot are if anything
likelier there. Both hosts use the same queue; the desktop's `saveStore` tests
cover it through the unchanged public API.

**Android has no `before-quit`.** The system kills a backgrounded app whenever
it wants the memory, so `initPlatform()` drains the queue on `appStateChange`.
That is the last moment anything is guaranteed to run — a save queued by the
player's final action is lost without it.

`useBackButton()` maps the hardware back gesture onto the game's own idea of
back: outwards one screen at a time, and swallowed entirely while combat, a
jump, or a quest offer is on screen. Android treats an unhandled press as "leave
the app", which for a game with no browser history means one careless swipe
drops the player out of a voyage. The gesture reaches it through
`platform.onBackButton(handler)` / `platform.exitApp()`, which are no-ops on
every host without one — the hook holds the *policy* and never touches
`@capacitor/app` itself, because that import belongs inside `platform/` like
every other host-shaped thing.

`capacitor.config.ts` sets `adjustMarginsForEdgeToEdge: 'auto'`. Capacitor 7
defaults it to `'disable'`, and Android 15 forces edge-to-edge on anything
targeting SDK 35 — so the WebView ran under the system bars while
`env(safe-area-inset-*)` still reported 0 and the gesture pill sat on top of the
bottom tab labels. Related: `android/app/src/main/res/values/colors.xml` sets
the window background, because the transparent bars show the *window* through
them, not the WebView, and the inherited DayNight theme's is white.

`appId` is `com.alexbeatnik.spacetrader` — **not** the desktop's
`com.alexbeatnik.startrader` (see below for why that one is frozen). Once a
build is on Play under an id it can never be changed.

### Responsive layout

The renderer is one stylesheet serving a desktop window and a phone in both
orientations. Three rules make that work; breaking any of them shows up only on
a device.

- **Key off the scarce dimension, not the width.** Upright the side rail becomes
  a bottom tab strip (`(orientation: portrait) and (max-width: 860px)`); on its
  side it stays a rail but pairs its twelve tabs into two columns
  (`(orientation: landscape) and (max-height: 560px)`). A width-only query
  caught landscape phones too — they are ~850px wide — and spent a sixth of
  their 411px height on a bottom strip.
- **An action must never need scrolling to reach.** The market and the shipyard
  restack as one card per row below 860px (`.stacked-table`, with `data-label`
  on each cell carrying the header down beside its value) because eight and ten
  columns cannot fit 411px, and scrolling sideways to reach Buy means the thing
  the screen exists for is the thing you cannot see. Read-only tables keep a
  scrolling fallback — nothing is hidden there but a number. Combat's buttons go
  `position: sticky` in landscape, because the log grows with every shot fired
  and would otherwise push them under the fold mid-fight.
- **Centring clips.** A flex child centred in a box it overflows spills past
  *both* edges, and the half above the top cannot be scrolled back to. Use
  `margin: auto` on the child instead — it centres while there is room and
  scrolls when there is not. `.warp-overlay` and the menu both had this bug;
  `.warp-core` also needs `align-self: stretch` on its rows, or
  `align-items: center` shrinks them to their content and a `space-between` row
  has no space to put between.

Hover states live inside `@media (hover: hover)`. A touchscreen has no way to
leave an element, so the browser holds the last tapped button lit until
something else is tapped — misleading on a screen where every button spends
money. Touch targets get 44px under `(pointer: coarse)`.

**The toast sits above every overlay** (`z-index: 90`, over `.overlay` at 70 and
`.warp-overlay` at 60) and takes no pointer events. Below them it was drawn
*behind* the modal scrim and the opaque mining shell, so a refused trade in an
encounter and every "mined 1 ore" went unseen. `pointer-events: none` is the
other half of that bargain: a message must never block the button under it. In
portrait it is lifted clear of the bottom tab strip.

Destructive one-tap actions are armed in place with `.confirm-row` (the question,
then Yes/No where the button was) — overwriting a slot, abandoning a contract,
and starting a new voyage over an existing autosave all use it.

Emoji are not a safe icon set: Android has no glyph for `⏻` and draws an empty
box, exactly as Windows renders `ℹ️` as a serif "i". Check any new icon on both.

### Releases and self-update

`.github/workflows/release.yml` builds on every push to main and publishes a
GitHub Release when `package.json`'s version has no tag yet — so **shipping is
just bumping the version**. `ci.yml` is the typecheck + test gate for everything
else.

`src/main/updater.ts` reads that release through electron-updater: it downloads
in the background and installs on quit, so a jump is never interrupted. Three
things are load-bearing and easy to break:

- **`latest.yml` must be uploaded with the installer.** It is generated from
  `build.publish` in package.json (not by `--publish`, which only controls
  uploading) and is the only thing the updater reads to find a new version.
- **The artifact name must not contain a space.** GitHub rewrites spaces in
  asset names, so `Space Trader-...exe` would never resolve against the name
  recorded in `latest.yml`; hence `SpaceTrader-${version}-setup.${ext}`. The
  release job asserts the two match before publishing.
- **`appId` still reads `com.alexbeatnik.startrader`.** It predates the rename
  from *Star Trader* and is deliberately frozen: NSIS finds the previous install
  through the key derived from it, so changing it would make the next setup.exe
  install alongside the old game rather than replacing it, and every self-update
  from 0.1.x would leave the player with two copies. It is never shown to
  anyone; leave it alone.
- **`allowScripts` in package.json** approves Electron's and esbuild's install
  scripts. npm 11 skips unapproved install scripts, and without them CI never
  downloads the Electron binary.
- **The `.blockmap` goes up with the installer.** electron-updater fetches
  `<installer>.blockmap` for the installed version and the new one to download
  only the changed blocks. Releases 0.1.0–0.1.8 shipped without it, so every
  update quietly re-downloaded all 80 MB.

**macOS finds updates but cannot install them.** Squirrel.Mac replaces an app only
when both copies carry the same developer signature, and there is no certificate.
So on darwin `autoDownload` is off, a new version is reported as `manual`, and
`update:install` opens the releases page; `platform.updates.automatic` picks the
copy. The Mac build reads `latest-mac.yml`, which the release job must upload
beside the dmg.

**The Mac app must be ad-hoc signed.** electron-builder signs nothing without a
certificate, and Apple silicon will not run Electron's broken original signature.
`build/adhoc-sign.cjs` (`afterPack`) does it on the merged universal app. Keep
`hardenedRuntime` off while there is no certificate: with it, an ad-hoc signed
app may not load its own frameworks.

`setupUpdater` no-ops when `!app.isPackaged` (electron-updater throws rather
than skipping), so a dev run reports `unsupported` instead of failing.

**Applying an update installs silently** — `quitAndInstall(true, true)`. The
interactive alternative opens the assisted NSIS wizard, whose first page is
`build/installer.nsh`'s welcome page telling the player to close a game the
updater has just closed for them; players read that as the update refusing to
run because the app is open, and the old version stays installed until somebody
clicks through the rest of the wizard. `--updated` also skips that page now, so
a setup.exe run by hand mid-update behaves the same. Two things make silent
installing safe, and both are load-bearing:

- **Saves are drained before the installer is spawned.** `quitAndInstall` starts
  setup.exe and only *then* asks the app to quit, so `update:install` awaits the
  save queue first.
- **Only one copy of the game may run** (`requestSingleInstanceLock`). A second
  instance holds the program folder open, which is what NSIS reports as the
  application still running — and it would be autosaving over the first one's
  slots regardless.

### Save slots

Seven files in `userData/saves/` — `slot-auto.json` plus `slot-1..6.json`.
The **autosave** is the one the game writes itself (every `applyResult`, every
`warpTo`, every mine tick); the six **manual** slots are only ever written when
the player asks, which is what makes them snapshots. Loading a manual slot does
*not* redirect the autosave — it keeps going to `auto` — so a loaded snapshot
stays intact while you play on.

Each file is a `SaveFile` envelope: `{ format, meta, state }`, where `state` is
the serialized `GameState` and `meta` is the summary the slot list renders.
The envelope exists so `save:list` can build the menu without the main process
parsing a galaxy into anything meaningful. **Always read a slot through
`parseSaveFile`** — it also accepts the legacy pre-slots shape (a bare
`GameState`, which main migrates from `savegame.json` into the auto slot on
first launch) and returns null instead of throwing on junk.

Slot ids cross the IPC boundary from the renderer, so they are untrusted: main
validates every one with `isSaveSlotId` before it reaches a path. Writes go
through a temp file and a rename, because the autosave fires constantly and a
half-written file must never replace a good save.

**A lost ship is never autosaved.** `gameOver` lives in the store, not in the
`GameState`, so a save written with the hull at zero loads as a living wreck —
"Continue" resurrects a corpse. The autosave therefore stays at the last
checkpoint *before* the ship was lost, and the game-over screen offers it back
("Load last save"). Three paths have to hold that line, and the last two used to
miss it by saving up front: a combat kill (`combatAction` returns before
`saveGame`), a fatal black hole (`startTravel` skips its save when
`blackHole.survived` is false — `finishTravel` saves only if a pod got the
commander out), and a destroyed escort (`startEscort` skips it when
`run.destroyed`; `finishEscort` does the same). Any new way to die needs the same
treatment. `ensureBoard` lifts a zero hull to 1 on load for saves the older
builds already wrote.

`userData` is derived from package.json's `name`, which means **renaming the app
moves the save folder**. The rename from `star-trader` to `space-trader` did
exactly that, so `adoptSavesFrom` copies the old folder's slots across on first
launch (before `migrateLegacySave`, so a pre-slots file in there is still picked
up) and bails the moment anything exists under the new name. Originals are
copied, not moved, so a rollback still finds them. Any future rename of `name`
needs the same treatment.

### Star systems have insides: bodies, stations, in-system travel

A `SolarSystem` is no longer one place. It carries `bodies: SystemBody[]` —
**index 0 is always the settled capital planet**, and the rest are uninhabited
worlds and the occasional station — plus a `starClass` for the map.
`GameState.currentBody` says which one the ship is docked at (absent = 0, which
is what every pre-bodies save means).

- **`engine/location.ts`** is the "where are we" module. It imports nothing but
  the types and the station catalogue, so `game.ts` can gate its actions on
  location without a cycle. `atCapital`, `hasShipyard`, `currentStation`,
  `currentMineSite`, `maxHullUpgradesHere`, `repairCostMulHere`. `game.ts`
  re-exports the lot, so `@game/index` is unchanged.
- **Only the capital planet has a port.** Market, bank, job board and hiring hall
  all check `atCapital` and fail with `error.noMarketHere` / `noBankHere` /
  `noPortHere` / `noHiringHallHere`. `canTurnIn` checks it too, so the Quests
  badge follows for free. A shipyard is the planet **or** any station
  (`hasShipyard`).
- **`SolarSystem.mineSite` stays the capital's own site**; every other body
  carries its own in `body.mineSite`. Read either through `bodyMineSite(sys,
  body)` / `currentMineSite(state)` — never copy one into the other, or the two
  drift and setting `sys.mineSite` silently stops meaning anything.
- **`engine/system.ts` owns `travelToBody`.** It burns days (`advanceDay` per
  day, so wages, interest and crew incidents all apply), no fuel — an impulse
  drive that charged fuel could strand a dry ship on a dead rock with no way back
  to the only place selling any. It deliberately does **not** call
  `settleArrival`: hopping to a moon and back must not refresh the market,
  repost the board, or clear `sourcedHere` (that last one would launder cargo
  bought at a planet into cargo "hauled in" to it and break every contract).
- **Stations** (`data/stations.ts`) sell equipment marked `stationOnly`, and
  nothing else — `weaponsForSale`/`shieldsForSale`/`gadgetsForSale`/`shipsForSale`
  in `game.ts` are the single source for what a yard stocks; the shipyard screen
  renders whatever they return rather than filtering the tables itself.

### Travel animation (deferred encounters)

`warp()` in the engine is synchronous: it mutates `GameState` (fuel, day,
position, market) and returns a `WarpResult` bundling any encounter/event/quest
offer. To keep a jump from feeling instantaneous, the store splits this into two
phases:

- `warpTo(targetId)` runs `warp()`, stashes the result in a module-level
  `pendingWarp`, and sets a `travel: TravelAnim` descriptor **instead of**
  surfacing the encounter/event/offer.
- `<WarpTransition>` renders while `travel` is set (a timed overlay the player
  can speed up but not skip), then calls `finishTravel()`,
  which moves `pendingWarp` into the reactive `event`/`questOffer` fields and
  clears `travel`.

**A leg can hold several encounters, and they interrupt the jump rather than
waiting at the far end.** `warp()` rolls `encounterRolls(distance)` times (1–3,
longer hauls get more) and returns `WarpResult.encounters` — always a list, so
never reach for a singular `encounter`. `warpTo` gives each one a random point
along the leg (`TravelAnim.interceptPoints`, anywhere in 0…1, sorted). When the
animation reaches the next point the overlay calls `interceptTravel()`, which
shifts one encounter off `pendingWarp` and surfaces it; the flight loop tears
down, and once that fight is dismissed it picks the leg back up from
`progressRef` and flies on to the next point. `interceptTravel` returns false
when the queue is empty and the loop keeps flying on false — without that, a
mismatch between points and encounters would freeze the jump forever.
`<CombatModal>` is therefore the one modal App renders **without** a `!travel`
guard, and `.overlay` sits above `.warp-overlay` so it shows over the streaks.

Everything else (events, quest offers, the ready-to-hand-in toast) still waits
for `finishTravel`. When adding flow that runs on arrival, thread it through
`WarpResult` → `pendingWarp` → `finishTravel`, not directly out of `warpTo`.
Note: `pendingWarp` lives outside reactive state and is not persisted, so a hard
close mid-animation drops that one pending encounter (acceptable).

**Three journeys, one overlay.** `TravelAnim.mode` is `warp | wormhole |
impulse`, and `warpTo`, `enterWormhole` and `flyToBody` all funnel through the
store's `startTravel` helper. Read the destination from `WarpResult.arrivedAt`,
never from the id you asked for — an unmapped wormhole picks its own.

### Deep-space hazards: unmapped wormholes and black holes

`enterUnstableWormhole` (warp.ts) is the second kind of wormhole: no fuel, no
tax, and a destination drawn from the seeded rng at the moment of entry. It
shares `flyTo` with `warp`, so arrival is settled identically.

A black hole is rolled inside `flyTo` (`blackHoleChance(distance)`, capped) and
resolved by `resolveBlackHole`, which burns days and — on a failed
`blackHoleEscapeChance` roll — leaves the ship at **zero hull and returns
`survived: false`**. It does *not* look at the escape pod: that is the store's
job in `finishTravel`, resolved exactly as a combat kill is
(`abandonShip` + `gameOver`), so there is one death path, not two.
`abandonShip(state)` lives in the engine (`game.ts`): it swaps in the bare Flea,
pays the insurer's claim on the hull that was lost and clears the cargo books,
and returns false — changing nothing — when there was no pod.
`blackHoleEvent(bh, escapedByPod)` turns it into a `GameEvent` the modal (or the
game-over screen, via `gameOverCause`) can show.

`ChartScreen` quotes the risk and the escape odds before the jump from the same
two functions, so they cannot drift from the dice.

**A fatal singularity empties the leg's encounter queue.** The hull is already
at zero when `flyTo` returns, so anyone still queued would be fought by a wreck:
the first reply destroyed it even on a miss, the pod was spent *there*, and
`finishTravel` then found no pod and ended the run on the replacement Flea.

### Timed overlays (warp, mining)

Long real-time activities are driven by a `requestAnimationFrame` loop in an
overlay component, not by the engine. `<WarpTransition>` runs once per jump
(~10–30 s). `<MiningOverlay>` loops: every ~30 s it calls
`mineTick()`, which extracts one unit via the pure `mineOnce(state, rng)` and may
surface a pirate `Encounter` (which clears `mining` and mounts `<CombatModal>`).
Keep the extraction/economy logic in the engine (`mining.ts`); the overlay only
owns the timer, progress bar, and buttons.

Both carry `<PaceButton>`, which runs them `FAST_FORWARD` times faster
(`util/pace.ts`). The choice is a player preference kept in `localStorage`, not
in the save, and it only shortens the animation: every encounter on a leg is
still met and each mined unit still costs the same game time. A change of pace
rebuilds the loop, so progress must be read back from its ref.

### Crew: stations, manning and incidents

`crew.ts` owns everything about who is aboard. Four stations (`CREW_ROLES`:
helm, guns, engineering, power) map to skills via `ROLE_SKILL`; `Skills` gained
an `electrician` field for the fourth. `assignRoles` greedily seats the best
hand at each station and any station left over is worked **double duty** by the
best qualified person at a penalty that eases the closer the ship is to its
`minCrew` — which is why a solo Flea pilot loses nothing (the hull's minimum is
1) while a solo Atlas pilot is crippled. `effectiveSkills` now reads straight
off those station ratings, so combat and repairs reflect the watch bill; only
`trader` is still a plain best-of-crew. A manned post is never rated below what
double-duty cover would give it, so hiring somebody can never weaken a station.

An unpaid crew leaves at once: `advanceDay` returns that as an incident with
`role: null`, so the modal reports it. The day an electrical fire costs is
charged by `advanceDay` with a normal day's upkeep, not by `crew.ts`.

`crewTransfer(state, hull)` decides who fits when a ship is traded: passengers,
then hired hands, then androids. Hands left over join the local hall, androids
are bought by the yard, and `shipNetPrice` is the one price the shipyard quotes
and `buyShip` charges.

`crewLoad` (= `minCrew / crewCount`) drives `roleRisk`, and `rollCrewIncident`
turns a neglected station into a mishap — the electrical fire that costs a day,
some cargo and hull plate is the electrician's. `advanceDay(state, rng)` rolls
for one **only when given an rng**: pass it for days spent underway (warp,
mining), omit it for time that merely passes (`serveSentence`). It also applies
`crewRepairPerDay` (the engineering watch patching hull) and robot fuel draw.

Robots (`data/robots.ts`) are crew that cost like a ship, draw no wage, and
burn `ROBOT_FUEL_PER_DAY` each; on a dry tank `robotsPowered` is false and they
drop out of `crewHands` entirely while still holding their berth. Mercenaries
and robots both advertise a `profession`, and each planet's hiring hall
(`SolarSystem.mercenaryIds`, refreshed in `settleArrival` like the job board)
lists several candidates so a captain can hire the trade they are missing.

### Convoy escort contracts

`escort.ts` is the odd one out: the player makes **no** decisions during the
run. `runEscort` resolves the whole contract in one call — days, contacts,
auto-fought engagements (driving `resolveRound` with `'attack'`), arrival via
`settleArrival`, and payout via `completeEscort` — and returns an `EscortRun`
whose `legs[]` the `<EscortOverlay>` merely *replays* on a timer. Resolving
atomically (rather than per tick like mining) means a mid-run quit can never
strand the player between systems. Ship requirements live in `game.ts`
(`escortShipProblem`, military hull + `ESCORT_MIN_WEAPONS`/`ESCORT_MIN_SHIELDS`)
so `acceptBoardQuest` can gate on them without importing `escort.ts` — that
direction would be a cycle, since `escort.ts` imports `quests.ts`.

### Quests: job board + manual turn-in

Each `SolarSystem` carries a `questBoard: Quest[]`, regenerated on arrival
(`generateQuestBoard`) and seeded lazily for the start system in the store's
`ensureBoard`. The player accepts postings from the board (`acceptBoardQuest`)
and **hands quests in manually** at the destination — `warp` no longer completes
them. Use `canTurnIn(state, quest)` / `turnInQuest(state, id)` (bounties still
resolve via combat). Cargo-quest rewards go through `cargoReward`, which anchors
the payout to the goods' acquisition cost so a contract always beats trading.

**Contract cargo must be hauled in.** `state.sourcedHere` counts goods obtained
at the current planet — bought at its market (`buyGood`, `buyQuestSupplies`) or
mined at its site — and `clearLocalSourcing` wipes it on every arrival.
`deliverableUnits(state, good)` is `cargo − sourcedHere`, and `canTurnIn` uses it
so a contract can never be settled by shopping at its own delivery point (which
otherwise made `fetch` quests, whose target *is* the giver, free money). The
field is optional for save compatibility — always read it through
`deliverableUnits`.

**A planet awaiting a delivery has none to sell.** While an *active* contract's
`questSupply().good` is due at the current system, `isContractEmbargoed` reports
it and the market refuses to sell it (`marketBuyPrice` → 0, `buyGood` →
`error.contractEmbargo`, the row shows "needed here"). It is the story the
contract tells — the planet is short of the stuff — and it closes a trap the
ledger alone created: buying the goods at the delivery point spent real money on
cargo that could never settle the job. The ledger still matters, because a
player can buy *before* accepting the contract; the embargo only covers what is
already signed.

The ledger lives in **`engine/sourcing.ts`**, not `game.ts`: `crew.ts` has to
keep it straight too (its electrical fire burns cargo) and `game.ts` imports
`crew.ts`, so the helpers sit below both. `game.ts` re-exports them, so
`@game/index` is unchanged. Any code that **moves cargo** must pick a side:

- obtained here (market, mine) → `noteLocalSourcing`
- taken in space (salvage, plunder, loot, in-flight trade) → nothing
- **leaving the hold at this planet** (sold, dumped, seized, burnt) →
  `releaseLocalSourcing`, which retires the local units first. Skip it and
  selling back what you just bought silently strands cargo you really did haul
  in. `turnInQuest` is the exception: it consumes *deliverable* units, so the
  local ones legitimately stay on the books.

Related quest UX wired to the same engine helpers:

- `abandonQuest(state, id)` drops an active quest from the journal (no reward;
  goods already bought stay in the hold).
- The Quests nav tab shows a badge with `questsReadyToTurnIn(state).length`.
- On the star chart, quest-target markers render **dimmed** while
  `questSupplyMissing(state, quest) > 0` (supplies not yet in the hold) and
  bright once the player carries everything needed.
- The quest card's "buy supplies" shortcut buys the missing amount straight
  from the local market (`buyGood`) and is enabled only where the good is
  actually sold (`buyPrice > 0 && qty > 0`) with free cargo space.

**A board should hold something this ship can do.** `generateQuestBoard` rerolls
(up to twelve times) until a posting fits the hold, berths and guns aboard.
Relief jobs draw from the five nearest crises (`pickCrisis`), not the first one
in the system list. `buyQuestSupplies` refuses with `error.contractEmbargo` when
the contract is due at this very planet, and the offer modal hides the button.

### Crises move

`engine/drift.ts` runs once per `advanceDay`: a crisis ends with
`CRISIS_END_CHANCE` and a quiet system falls into one with
`CRISIS_START_CHANCE`, balanced so the troubled share of the chart stays where
generation put it. It uses its own `Rng` off `seed ^ day`, so it shifts no other
roll. It skips the current system (its market, board and news were settled on
arrival) and the target of any active relief contract. Keep both exceptions.

### Known buyers and galaxy codes

`bestKnownBuyer(state, good)` (`travel.ts`) backs the market's hint and looks
only at systems the player has visited. The menu's optional galaxy code is the
seed itself, and About shows the current one; the e2e hunts rely on code 42.

### Planetary news

`engine/news.ts` builds each planet's feed from a weighted template pool whose
`when(sys)` predicates read the world's status, government, economy and special
resource — so the stories are *about* the planet, never generic filler. A world
in crisis always leads with the crisis. Ids only: a template's copy lives at
`news.<id>.headline` / `news.<id>.body` in both locales. The set is regenerated
in `settleArrival` and stored on `SolarSystem.news`.

Adding a story is a template plus two dictionary entries per locale, and
`NEWS_IDS` exists so the locale suite can prove the second half was done — a
template with no prose reaches the player as a raw key, which locale *parity*
cannot catch because both dictionaries would be missing it equally. When adding
one, check what the planet it targets already runs: a trait with a single story
(or none, as `richFauna` and `lifeless` had) reads as generic filler on every
visit.

### Standing (karma) and hired hunters

`reputation.ts` owns the whole karma model. `record.policeRecord` is the single
signed axis — negative is criminal notoriety, positive a defender's name — and
**every change to it goes through `applyKarma`**, which logs when the player
crosses into a new `standing()` tier. Never write `record.policeRecord` directly
outside that module. Quest hand-ins award `QUEST_KARMA[type]` (smuggling costs
karma, relief and bounty work earn it). `hunterChance` drives bounty-hunter
spawns in `rollEncounter` and covers **both** triggers — notoriety and a bank
loan past `BANK_BOUNTY_DEBT` — with `hunterEmployer` deciding whether the law or
the bank is paying (it changes the encounter's opening lines). The two ways out
are `payFine` (fast, expensive) and `serveSentence` (surrendering to a hunter:
days on the calendar plus a fine, contraband seized, record wiped).

### Combat: a turn is a budget, and range is a number

`resolveRound` no longer resolves "one action then the enemy replies". Each call
spends **one action** off `Encounter.actionsLeft`, and only when the budget hits
zero (or the player sends `endTurn`) does the opponent fire back and
`startTurn` refill it. The budget comes from `battleStations(state)` in
`crew.ts`: one volley per hand not needed at the helm, capped by the weapons
mounted, plus a manoeuvre if there is a second pair of hands at all. A lone
commander therefore gets exactly one action and must choose between closing and
firing. Anything that ends the engagement — `flee`, `surrender`, `submit`,
`bribe`, `ignore` — ignores the budget and resolves on the spot.

**`enc.round` counts actions, not exchanges.** The store seeds every roll off
`seed ^ round`, so a second volley in the same turn would otherwise roll the
first one's dice again. Keep incrementing it once per `resolveRound` call.

Every `Opponent` carries a `distance` in km, rolled when the group is built and
moved only by the `closeIn`/`openRange` actions. `rangePenalty` costs accuracy
symmetrically — the shot you can barely make is one they can barely make back —
and `playerHitChance`/`opponentHitChance` are exported **because the UI quotes
them before the player commits**: the same function feeds the display and the
dice, so the two cannot drift. Never re-derive the odds in a component.

`makeEncounter` sorts the group by distance and engages the nearest, so
`reserves` runs outwards. `setTarget(enc, i)` swaps a reserve into the fight and
is **free** — aiming is not a manoeuvre — and nobody leaves, so a ship left
half-wrecked and picked up again later is still half-wrecked. `enc.downed`
records the hulls already destroyed (`defeated` only counts them), which is what
lets the fleet strip draw wrecks rather than empty dots.

### Police and bounty targets

Firing on a patrol is a crime, charged once per encounter: the first shot costs
`POLICE_ASSAULT_KARMA` and sets `enc.provoked`, after which `submit` and `bribe`
are refused by the engine and hidden by the modal. A bounty target who
**surrenders** settles the contract just as a kill does; both go through
`settleBounty`.

### Combat: hull size, tractor beams, criticals

Combat compares `sizeRank` (from `data/ships.ts`) on both sides. `fleeChance`
gives smaller hulls an escape edge over heavier ones; `tractorChance` lets a
group of *bigger* hulls (or one that dwarfs the player) lock the player down —
while `enc.tractorLocked` is set, flee attempts only roll to break the lock and
attackers get `TRACTOR_ACCURACY_BONUS`. Hits roll separately for a critical
(`CRIT_MULTIPLIER`), and `applyDamage` returns a `DamageReport` so the log can
narrate shields absorbing, shields collapsing, and a crippled hull as distinct
messages. Pirates and hunters also push a demand line (`enc.demand`) that the
combat modal uses to label the surrender button.

### Traders: a meeting until you make it a fight

A trader encounter is not an engagement. `isPeacefulTrader(enc)` is true until
the player fires, and while it is, `flee` is **refused by `resolveRound` before
any round is spent** and hidden by the modal — there is nobody to escape from,
and `ignore` ("Leave") is how you part. The first `attack` flips
`enc.provoked`, and that flag (not the current action) is what keeps the hauler
shooting back on exchanges the player spends manoeuvring. It also closes the
trade panel and takes `ignore` away: the shot cannot be walked back.

That first shot is piracy, so it goes through `reportPiracy` in `reputation.ts`
rather than a bare `applyKarma`. It costs `PIRACY_KARMA`, or enough to land the
player at `-WANTED_THRESHOLD`, whichever is worse — the only karma hit in the
game that **guarantees** the player ends up wanted, because a decorated record
is no defence against gunning down a civilian hauler. Charged once per
encounter, before the to-hit roll: whether the shot lands changes nothing about
what the distress call says.

### Exotic (resource-gated) goods

Goods whose `TradeGood.producedByResource` is set are bought only on the matching
special-resource planet and sold where wanted (complementary resource or hi-tech)
— see `standardPrice`/`sellablePrice` in `market.ts` and `isSpecialGood`. UI lists
filter them so they only show where tradeable. Any code that builds a goods
record must iterate `GOOD_IDS`, never hard-code the good keys.

### No trade may pay at the counter it was bought over

Two places price a purchase and a sale independently, and both once let the same
goods go round in a circle at a profit. `sellablePrice` caps what a planet pays
at `buy × (1 − MAX_TRADER_DISCOUNT)` wherever it also sells the good — the flat ±
fluctuation otherwise beat the 8% margin on cheap goods. `makeTradeOffer` keeps
a trader's wishlist disjoint from its stall. `MAX_TRADER_DISCOUNT` lives in
`market.ts` (below `game.ts`, which imports it) and is what `traderDiscount`
clamps to, so the cap and the discount cannot drift apart.

### Systems a ship cannot leave

The chart is not evenly settled: about one system in ten is further from its
nearest neighbour than the shortest tanks fly (12–14 pc), ~1% is beyond a Flea's
20, and a couple per galaxy are beyond every drive built. That is fine until
something leaves the player in one aboard a ship that cannot make the crossing
back — a voyage that can only end at the menu. `canLeaveSystem(state, range,
systemId?)` (a star within a full tank, or a wormhole of either kind) is asked
by **every** path that changes a ship's range or delivers it somewhere it did
not fly to:

- `buyShip` / `shipPurchaseProblem` — the yard will not sell a hull that could
  not reach the nearest star (the shipyard greys the row and marks its range ⚠);
- `sellGadget` — a fuel compactor is not unbolted where only it gets the ship out;
- `enterUnstableWormhole` — the far end is drawn only from systems the ship
  could fly on from;
- `runEscort` and the quest generators (`destinations` in `quests.ts`) — a
  convoy delivers its escort to the far end itself, and no contract is posted
  to a system the ship of the day could not return from;
- `abandonShip` — a pod's Flea is towed to the nearest port it can leave.

Add a new way to arrive or to shorten a tank, and it needs the same check.

### No dead ends without a game over

A voyage must always be able to continue or end — never simply stop. Two more
ways it used to stop, both an empty purse:

- **No fuel, no money.** `emergencyFuelOffer(state)` is non-null when the ship
  is at a yard, the tank will not reach the nearest star, and the credits will
  not buy the difference; `takeEmergencyFuel` puts in exactly enough to reach
  that star at `EMERGENCY_FUEL_MARKUP`× the pump price — the purse first, the
  rest as debt, **past the bank's loan limit if need be**. The shipyard shows
  the button only while the offer exists.
- **A wormhole as the only exit, and no money for the toll.** `tollOnAccount`
  is true when the surveyed hole is the sole way out (no star within a full
  tank, no unmapped hole) and the toll cannot be paid; `warpRoute` then still
  answers `'wormhole'` and `warp` bills the shortfall to the debt at the same
  markup. The chart says so before the jump.

Neither is a kindness: debt compounds at 10% a day, and an advance left unpaid
grows until the bank sends hunters. That is an ending, which is the point.

### Passengers hold a berth

`freeBerths(state)` is `freeQuarters(ship)` less `passengersAboard(state)` (the
active passenger contracts). A passenger used only to be *checked* against a
spare bunk, never given one, so one free berth signed any number of VIPs and
could then be hired into as well. Everything that fills a berth asks
`freeBerths`: `hireMercenary`, `buyRobot`, and the three places a passenger
contract is offered or accepted. `shipPurchaseProblem` refuses a hull with fewer
cabins than there are passengers, `buyShip` gives the crew what is left after
them, and `abandonShip` voids passenger contracts — a pod seats one.
`freeQuarters` is still the physical count; use it only to display bunks.

### Encounter odds are measured, not guessed

The numbers live in `combat.ts` as named constants and the playthrough read-out
is where to check what they come to in play:

- **Aliens** — `alienChance(state)` ramps from nothing below
  `ALIEN_NOTICE_WORTH` (purse + hull + hold) to `ALIEN_CHANCE` at
  `ALIEN_FULL_WORTH`. An alien is always top-tier and one-shots a small hull; at
  a flat rate it killed nine new commanders in ten who met one, about one jump
  in twenty-five. Still exactly one rng draw, so no other roll on the leg moved.
- **Pirates** — `PIRATE_BASE_RISK` per point of `strengthPirates`, plus at most
  `PIRATE_BULK_RISK` for a full hold and `PIRATE_VALUE_RISK` for a valuable one.
  A leg is rolled up to three times, so these are per roll: the old figures
  (3% a point, +12%, +28%) came to a pirate on 53% of an ordinary hauler's
  jumps and 74% of a rich one's; the current ones to about 27% and 34%.
- **A bounty contract is an invitation.** While one is active every pirate met
  is the target and a third of quiet legs are ambushed. Measure uninvited
  pirates on legs flown without one, as the read-out does, or the bounties
  drown everything else out.

### Which way a jump goes

`warpRoute(state, targetId)` answers `'wormhole' | 'drive' | null`, and the
engine, the chart and the travel overlay all ask it rather than testing
`wormholeTo` themselves. A surveyed pair is paired at random and can sit within
drive range; the hole is taken when the toll can be paid, otherwise the drive if
the tank reaches. Testing `wormholeTo === target` alone made the far end
unreachable to a captain with a full tank and no money for the toll.

### Whole-game playthroughs

`src/game/engine/playthrough.test.ts` flies ~110 seeded careers with a bot that
presses what the UI offers — trading, contracts, combat, mining, impulse
crossings, hull purchases, convoy runs — and holds the state against a list of
invariants **after every action**: integer, in-range credits/fuel/hull/cargo,
the local-sourcing ledger never exceeding the hold, no price on the books for
cargo that is gone, crew within berths, and every log line, combat message,
event, incident and news item rendering to real prose in both locales (a key
that resolves, no `{param}` left over, no raw id). It also fuzzes junk input
(fractional, negative and non-numeric amounts, ids that name nothing, combat
actions the screen is not offering) and replays one career to prove determinism.

It is the test that finds what lives *between* two features. Everything in the
last three sections came out of it, each then pinned by a named unit test in
`game.test.ts`. Two things to know when it goes red:

- The failure names the rule and gives one worked example ("after sell ore").
  Fix the engine, then add a focused test — do not just widen the invariant.
- It prints a **balance read-out** (survival, net worth by day, losses per kind
  of meeting). That is information, not an assertion; a balance change will
  move it, and the "actually exercise the game" thresholds exist only so the
  suite cannot pass vacuously on bots that all die on day three.

Engine amounts go through `wholeAmount`: cargo, fuel and credits are integers,
and no engine function may trust its caller to have rounded.

### Adding a game mechanic (typical flow)

1. Add/extend types in `src/game/engine/types.ts`.
2. Implement pure logic in the relevant `engine/*.ts` file; export it from
   `src/game/index.ts`.
3. Add a unit test in `src/game/engine/*.test.ts`.
4. Add a store action in `gameStore.ts`.
5. Build the UI in a screen/component; add any new strings to both locales.

## Commands

```bash
npm run dev        # dev with hot reload (opens an Electron window)
npm run typecheck  # tsc for both the node (main/preload/engine) and web projects
npm test           # Vitest engine + store tests (headless, always runnable)
npm run test:e2e   # Manul hunts in e2e/ against a running dev:web on port 5173
npm run build      # production desktop build into out/

npm run dev:web    # the renderer in a browser, on the Capacitor web shims
npm run build:web  # static bundle into dist-web/ (what the APK packages)
npm run apk        # build:web + cap sync + gradle assembleDebug
```

On Windows PowerShell, use `npm.cmd` if the execution policy blocks
`npm.ps1`, for example `npm.cmd test`. The equivalent scripts are otherwise
identical.

`npm test` also runs `src/i18n/locales.test.ts`, which fails if `en.ts` and
`uk.ts` drift apart — either a missing key or a `{param}` that exists on only one
side. That is the enforcement behind golden rule 2.

Always run `npm run typecheck` and `npm test` before considering a change done.
`tsconfig.node.json` covers `main`/`preload`/`game` plus the four root configs;
`tsconfig.web.json` covers the renderer. Both use `strict` +
`noUnusedLocals`/`noUnusedParameters`, so keep imports tidy.

**There are four build configs and they are not interchangeable.**
`electron.vite.config.ts` builds the desktop into `out/`; `vite.config.mts`
builds the same renderer into `dist-web/` for Capacitor, rooted at
`src/renderer` with `base: './'`; `capacitor.config.ts` is the native shell;
`vitest.config.mts` exists **only** to stop the runner adopting `vite.config.mts`
— it did, silently narrowed the suite to a directory with no tests, and reported
"no test files" rather than failing. If you add a root Vite config, check
`npm test` still collects 6 files. Its aliases serve the store suite
(`gameStore.test.ts`) and must match `vite.config.mts`.

**The two `.mts` extensions are deliberate.** `package.json` carries no
`"type": "module"` and must not get one — Electron's main and preload are
CommonJS by design — so a `.ts` Vite config is loaded through Vite's deprecated
CJS Node API and every run prints the warning. The explicit ESM extension takes
that path out without touching the package type, and is what Vite 6+ will
require anyway. Renaming either back means updating three other places that name
the file: the `include` list in `tsconfig.node.json` (a stale name there is
dropped in silence, and the config simply stops being type-checked) and the
`paths:` filters in `.github/workflows/android.yml` and `release.yml` (a stale
name there means a change to the config no longer triggers the build it
configures).

## Review checklist

- Run `npm run typecheck`, `npm test`, `npm run build`, and `npm run build:web`
  for changes that can affect the renderer, shared code, or engine exports.
- Inspect responsive behavior when changing CSS or JSX. Layout must use classes,
  not inline styles; computed meter widths and colors are the normal inline
  style exceptions.
- Add or update a pure engine test for every gameplay rule change. Test both
  success and failure paths, including save-compatible optional fields.
- Check that state mutations go through the owning engine helper. In particular,
  reputation changes use `applyKarma`, cargo changes update sourcing, and UI
  actions persist through the store's autosave path.
- Review locale parity and use stable message ids for every new user-facing
  string.

## Environment gotchas

- This repo builds and runs on Node 18+. `electron`, `esbuild`, `vite`, and
  `tsc` binaries live in `node_modules/.bin/`.
- **`ELECTRON_RUN_AS_NODE`**: some sandboxes export this, which makes the
  `electron` binary run as plain Node (so `require('electron')` yields no app
  APIs and `electron --version` reports a Node version). To actually launch the
  GUI, unset it: `env -u ELECTRON_RUN_AS_NODE npm run dev`.
- Headless/CI sandboxes may not be able to spawn a Chromium renderer at all
  ("Renderer process crashed"). This is environmental — verify logic with
  `npm test` and correctness with `npm run typecheck`/`npm run build` instead of
  relying on the GUI there.
- Electron main/preload are built as **CommonJS** (no `"type": "module"` in
  `package.json`). Don't add it back — ESM main triggered a CJS-interop crash on
  startup with this Electron version.
- **Store changes need a dev restart.** Vite HMR does not re-run the Zustand
  `create()` closure, so edits to `gameStore.ts` actions (e.g. `warpTo`) may keep
  running the old implementation until `npm run dev` is restarted. If new UI
  behavior "doesn't take", restart dev before assuming a bug.
- **The Android build needs `JAVA_HOME` and an SDK.** `npm run apk` shells out
  to Gradle, which needs a JDK 17+ (AGP 8 refuses older) on `JAVA_HOME` and an
  SDK path in `android/local.properties` (gitignored, so it is per-machine).
  `org.gradle.java.home` alone is **not** enough — that configures the daemon,
  but the `gradlew` launcher still needs a JVM to start. Note that a shell
  spawned before you set a user-scope variable will not see it: Windows only
  hands new ones to processes launched afterwards.
- **Driving the APK on an emulator.** `adb shell input tap` plus
  `adb exec-out screencap -p` is enough for most screens. For states that are
  random or terminal (mining, escort, game over) the practical route is a
  throwaway build that exposes the store on `window`, driven over the debug
  WebView's DevTools socket — `adb forward tcp:9222
  localabstract:webview_devtools_remote_<pid>`, then `Runtime.evaluate`. **Take
  the hook back out and prove it:** grep the packaged JS chunks inside the APK
  before shipping the build.
- **Packaging on Windows (`npm run dist`)** can fail while extracting
  electron-builder's `winCodeSign` cache with `Cannot create symbolic link: A
  required privilege is not held by the client` — that archive contains macOS
  symlinks Windows can't create without Developer Mode/admin. Workaround: manually
  extract the cached archive into `winCodeSign-2.6.0`, excluding the macOS folder,
  e.g. `7za x <cache>/winCodeSign/<hash>.7z -o<cache>/winCodeSign/winCodeSign-2.6.0
  -xr!darwin`, then re-run `npm run dist`. Code signing is skipped (no cert), so
  the produced installer is unsigned.

## Conventions

- Money is integer credits; format for display with `src/renderer/src/util/format.ts`.
- Prefer the `@game`, `@i18n`, `@shared`, and `@` path aliases over long
  relative imports — in the renderer. `main`/`preload` are bundled without alias
  config, so they reach `src/shared/` by relative path.
- Ship/good/government identifiers are lowercase camelCase string literal unions;
  keep new ids consistent and add matching locale keys.
- Every ship hull mounts at least one weapon, shield and gadget slot (a
  data-integrity test enforces this) — keep it that way when adding hulls.
- Prices that the UI must quote live in the engine as exported constants (e.g.
  `ESCAPE_POD_PRICE`), never hard-coded in components.
- Fuel capacity displays always use `maxFuel(ship)` (includes fuelCompactor
  gadgets), not raw `SHIP_TYPES[type].fuelTanks`.
