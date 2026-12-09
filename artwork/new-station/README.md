# New station, pads and rocket

Detailed replacements for the station, the teleporter pad, the landing pad and the Salvage Rocket. The station starts as a small kiosk and grows with every upgrade. Same palette, same flat material.

- `sheets/`: what it all looks like, with labelled parts
- `code/src/`: drop-in files, laid out like the game's `src/`

## Install

1. Copy everything in `code/src/` over `src/`. New: `engine/shapes.ts`, `game/stationParts.ts`, `game/padParts.ts`. Replaced: `game/station.ts`, `game/collide.ts`, `game/rocketModel.ts`, `game/rocket.ts`. If any of the replaced files changed after 22:25 on 8 December 2026, merge by hand. `rocket.ts` only gains `setLevels()` and one `tick()` call.
2. In `src/main.ts`, replace the `station.setPad(...)` and `station.setLandingPad(...)` lines after `new Station(scene)` with:

```ts
station.setLevels(state.levels, true);
```

3. In `buy()`, straight after `stats = computeStats(state.levels);`, add:

```ts
station.setLevels(state.levels);
rocket?.setLevels(state.levels);
```

   Then delete `station.setPad(true);` and `station.setLandingPad(true);` further down. Keep their toasts.

4. At the end of `ensureRocket()`, add `rocket.setLevels(state.levels);`.
5. Run `npm run build` and `npm test`. If the debug panel changes levels directly, call both `setLevels()` there too.

## What builds what

`planStation()` in `station.ts` is the one place that decides this. The numbers are the levels where something is added.

| Upgrade | Adds | At levels |
|---|---|---|
| Quick Hands | Lamps over the counter | 1, 3, 6, 10, 15 |
| Thrusters | Gas bottles on the back of the hub | 1, 3, 5, 8, 11, 15 |
| Cargo Hold | Containers in a rack, up to 12 | 1, 2, 4, 6, 8, 11, 14, 18, 22, 27, 33, 40 |
| Refinery | Furnace, chimneys, tanks, column, storage | 1, 4, 8, 13, 20 |
| Grabber Claw | Workshop and yard crane | Bought |
| Claw Reach | A longer crane | 2, 5, 8 |
| Scoop Glove | Second workshop bay | Bought |
| Tractor Beam | Coil stack | Bought |
| Suit Magnet | More coils | 1, 4, 8, 12 |
| Sweeper Drone | Hangar, then open bays | 1, 2, 4, 7, 11, 16 |
| Orbital Magnet | Control room and radar dish | Bought |
| Magnet Field and Pull, added together | A bigger dish | 4, 12, 24 |
| Teleporter Pad, Landing Pad | The pads | Bought |
| Salvage Rocket | Spinning crew ring, service tower, pad office | Bought |
| Every second big section | One more solar panel each side | |

On the rocket: Rocket Hold adds bins (1, 6, 14), Main Engine adds boosters (1, 6), and Drone Bay and Compactor add one part each. Beam Emitters work as before.

## Positions and collision

- The dock, spawn, both pads, the teleport arrival points and the parking spot have **not** moved.
- `SOLID` in `station.ts` lists the solid parts and updates as the station grows. `collide.ts` reads it. The unused `hubRadius`, `ringRadius`, `body...` and `wing...` values are gone from `STATION`.
- As before, you can fly through the pads. That now includes the service tower, pad office and pylons. The crane, gas bottles, chimneys and dishes aren't solid either.
- Finished, the station is about 46 m wide, up from 27 m. It adds roughly 35,000 triangles and 45 draw calls.
