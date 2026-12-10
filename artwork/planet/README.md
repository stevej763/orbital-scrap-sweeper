# The planet, spaceports, towns and roads

This is a redesign of the planet under the station, in the same Public Works style as the rest of the game. The boards are on the design canvas, on the **Planet** page. Flat copies are in `renders/`.

## Files

| File | Goes to | What changed |
|---|---|---|
| `world.ts` | `src/game/` | `planetLand` now makes a few broad continents with ragged coasts, instead of scattered islands. Adds `PLANET_TILT`. |
| `renderer.ts` | `src/engine/` | No more clouds painted on the ground. Adds polar ice caps and a deep-ocean shade. The tilt now comes from `PLANET_TILT`. |
| `planetDev.ts` | `src/game/` | **Rewritten layout:** street-grid towns, buildings that get rebuilt as the colony grows, port complexes, highways and mountains. The public API is unchanged, plus some new fields. |
| `colonyParts.ts` | `src/game/` | **New.** Models for the building shapes, the spaceport, mountains and clouds. |
| `planetView.ts` | `src/game/` | **Rewritten drawing.** Same public API. `portWorld` takes an optional pad number. |
| `freighter.ts` | `src/game/` | Replaces the one in `artwork/freighter/`. The only change is that each freighter now lands on its own pad (`portWorld(port, pos, up, slot)`). |

Checks: `tsc --noEmit` passes and all 87 tests pass. That includes `planetDev.test.ts` and `freighter.test.ts`, both unchanged.

## What's new

- **Continents.** Land is now a few big continents, not dozens of small islands, so towns have room to spread out and join up. The highest ground is a mountain zone. Low-poly peaks stand there, the tallest with snow on top, and nothing is built on it.
- **Clouds** are low-poly puffs floating about 18 m up. Before, they were white patches painted on the ground, and towns could not be built under them. Now towns can.
- **Ice caps** at both poles. Nothing is built on them either. `isIce()` in `planetDev.ts` has to match the colour test in `renderer.ts`.
- **Spaceports** are complexes on a raised apron, about 44 × 31 m. They have:
  - three landing pads in a row, with hazard tape, a target and leg marks
  - blast walls between the pads
  - a control tower with a radar dish
  - a terminal with a "Port N" sign
  - a skip yard and a recycler
  - a hangar
  - a fuel farm
  - floodlight masts on the corners
  - Each freighter has its own pad. The town is built at least 11.5 units away from the port's centre.
- **The home port faces the station** when a new game starts, so you can watch it grow. `PLANET_TILT` was picked for this, and `stationFacing()` chooses the port site.
- **Towns are laid out on a street grid.** Each block is 3 × 3 plots between pale concrete streets, and the grid is turned to match its port. A town fills in from the middle.
  - Each plot is rebuilt as the colony passes each tier: prefab hut or tank, then house, then block, then taller block.
  - Downtown plots get a tower once the town is a city.
  - Greenhouse domes and solar arrays stay where they are.
- **Highways** are dark tarmac with a dashed yellow centre line, linking ports to towns and towns to each other.
- **Floodlights.** Night lights now include the ports' floodlights and the control tower beacon.

## Data changes in `planetDev.ts`

All of these fields are new:

- `Port`: `yaw`, `pads` (3 directions).
- `Building`: `kind` (see `KIND`) and `until`, the development level at which the building is pulled down for its replacement.
- `Road`: `wide`.
- `Layout`: `towns` and `peaks`.

The building, road and light lists are still sorted by `t`, so `revealed()` works as before.

`planetView` hides a replaced building once its replacement has finished growing. Running the development backwards with the `?planet=` dev override brings it back.

## For the coding agent

> Copy `artwork/planet/world.ts`, `planetDev.ts`, `planetView.ts`, `colonyParts.ts` and `freighter.ts` into `src/game/`, and `artwork/planet/renderer.ts` into `src/engine/`. These replace the existing files; `freighter.ts` supersedes the one in `artwork/freighter/`. Then run `npx tsc --noEmit` and `npx vitest run`. In the game, check `?planet=0`, `?planet=0.3`, `?planet=0.7` and `?planet=1`. You should see Port 1 facing the station, its town growing from huts to towers, and each freighter landing on its own pad.
