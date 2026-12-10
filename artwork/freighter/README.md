# Freighter and Freight Wharf

This folder has a new colony freighter, a new collection point and more detailed flight steps. The freight collar that hung under the counter is replaced by a **Freight Wharf**. The wharf is a deck that sticks out to port in front of the hub, level with the bottom of the counter. The freighter now berths **alongside** the wharf, not underneath the station.

The boards are on the design canvas, on the **Freighter** page. Flat copies are in `renders/`.

## Files (drop-in replacements for `src/game/`)

| File | What changed |
|---|---|
| `freighterModel.ts` | **Rewritten.** The new ship. It still has `makeFreighter()` and still points its nose along +z. |
| `freighter.ts` | **Rewritten.** It has the same public API, so the existing tests pass unchanged. |
| `stationParts.ts` | `freightPort()` now builds the wharf. Adds `WHARF`, `craneFrame`, `craneTrolley`, `craneSpreader` and `clampArm`. `FREIGHT_COLLAR` is now the berth point. |
| `station.ts` | Three small edits: the two freight solids, a "Freight" sign, and the comment on `STATION.freight`. |

Nothing else needs to change. `main.ts`, `planetView.ts` and `state.freight` work as before. These files were made from the copy of `src/` staged on 10 Dec. If `station.ts` or `stationParts.ts` has changed since then, port the edits by hand. They are the only places those parts are used.

Checks: `tsc --noEmit` passes. `tests/freighter.test.ts` passes unchanged, including the rule that delivered plus freight equals sold. One full run had `field.test.ts` time out at 5 s, but it passed on its own; the freighter code doesn't touch it.

## The freighter

- Length is about 13 m. Parts:
  - an orange-nosed cab with a four-pane windscreen and a beacon bar
  - an open **cargo well** that holds six freight skips (2 across × 3 along)
  - **clamshell doors** hinged along the top of each side wall
  - a tiled heat-shield belly
  - four tail fins, **three gimballed engines** and eight steering jets
- **Fold-out legs.** Four legs are hinged at the fin roots. For flight they fold forward along the hull corners. For landing they swing back past the engines, about 5.5 m out. `FREIGHTER_STAND` (6.75) replaces the old `STAND`.
- **Model API:**
  - `setThrust(k, time)`
  - `setLegs(k)`
  - `setDoors(k)`
  - `setCargo(n, lift)`
  - `setRcs(dir, time)`
  - `tick(time)`
  - `slots`
- **Helpers:**
  - `skipMesh(i)` builds the skip shared by the ship and the wharf.
  - `dustRing()` builds the pad dust.

## The Freight Wharf

The wharf is a deck at x −12.4 to −1.9, z 1.95 to 5.75, with its top at y −2.83. It holds:

- **Duct:** sale-belt parts drop through the counter intake, down this duct and into the **baler**. The baler is the white box with a hopper and a ram.
- **Skips:** the baler pushes skips out of its roller door, and they roll to six spots on the deck. `cratesFor()` decides how many are shown.
- **Gantry crane:** it runs on rails along the deck. Its boom reaches out over the berth. It has a trolley, cables, a spreader, an operator cab and a counterweight.
- **Berth arms:** two arms swing down onto the ship's hardpoints.
- **Deck edge:** fenders, bollards and hazard tape along the berth edge.
- The ship is held about a metre off the deck edge, so its doors can fold out over the deck.

The crane, skips and clamps belong to `Freighters`, because the wharf is in station space, which is the same as scene space.

## Steps

| Mode | What happens |
|---|---|
| `up` | 2 s engine run-up on the pad, with a shudder and dust. Lift-off, then the legs fold. Flies the same path as before to an approach point off to port. |
| `docking` (7 s) | Glides in level, nose +x, to a hold point 3.2 m out. Then the steering jets push it sideways onto the berth. |
| `loading` | Arms clamp on, doors open. Then one crane cycle per skip, 2.4 s each: over the deck, down, grip, lift, across, down into the well, release. Doors shut, arms lift. Length is `loadTime(n)`. |
| `undocking` (4.5 s) | Pushed off sideways on the jets, then backs out to the approach point. |
| `down` | Coasts at 35 % thrust. Turns tail first near the planet. The legs deploy about 4 s out. Full landing burn for the last 5 s, with dust once it is close. |
| `parked` | Touchdown: `onDelivered` fires right away, as before. The engines spool down, the doors open and the skips are lifted out one by one. The ship can't relaunch until that is done. |

Ships parked together on one port now stand 11 m apart, not 4.2 m, because the legs need the room.

## For the coding agent

> Copy `artwork/freighter/freighterModel.ts`, `freighter.ts`, `stationParts.ts` and `station.ts` into `src/game/`, replacing the existing files. If either station file has changed since 10 Dec, merge just the freight edits listed in `artwork/freighter/README.md`. Then run `npx tsc --noEmit` and `npx vitest run`. In the game, check that ships fly to the wharf beside the dock, that the crane loads them, and that they land on their legs.
