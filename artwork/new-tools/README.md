# New tool models

Detailed replacements for the four first-person tools. Same palette, same flat material, built with the helpers in `src/engine/lowpoly.ts`.

- `sheets/`: one sheet per tool, with the in-game view, the tool in use, the old version and labelled parts
- `code/toolModels.ts`: the models and their moving parts
- `code/hand.ts`: the existing `Viewmodel`, changed to use them

## Install

1. Copy `code/toolModels.ts` to `src/game/toolModels.ts`.
2. Replace `src/game/hand.ts` with `code/hand.ts`. If `hand.ts` has changed since 8 December 2026, merge by hand: only the model builders and the tool parts of `Viewmodel` differ.
3. In `src/main.ts`, pass the hold level so the wrist gauge works:

```ts
viewmodel.update(
  dt,
  player.thrusting,
  { on: tools.beamOn, range: stats.beamRange, halfAngle: stats.beamHalfAngle },
  cargoCount(state.cargo) / stats.cargoCap,
);
```

4. Run `npm run build` and `npm test`, then check each tool in the game.

## What moves

| Tool | On a grab, or while firing | Triangles | Draw calls |
|---|---|---|---|
| Gloved Hand | Four fingers and the thumb curl, two joints each | 1,872 | 17 |
| Grabber Claw | Three jaws close, two joints each. The index finger pulls the trigger | 2,404 | 14 |
| Scoop Glove | Both bucket halves swing shut. The rams extend to follow them | 3,520 | 24 |
| Tractor Beam | Prongs spread, the collar spins up, the dial needle swings | 2,788 | 15 |

Only the tool in use is drawn. Every tool has the wrist gauge: five lamps that fill as the hold does.

## Adjusting

- Screen position: each tool's `offset` in `toolModels.ts`.
- How far parts move: the `open` and `shut` angles on each joint. For the scoop, the hinge line in its `pose`.
- Keep the claw's jaws and the beam's prongs clear of the crosshair.
