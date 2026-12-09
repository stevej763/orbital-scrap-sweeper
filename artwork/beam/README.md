# Two-handed Tractor Beam

A bigger Tractor Beam held in both hands, in first and third person. `tractor-beam.png` shows it in the game, firing, next to the old one, with labelled parts.

## Install

1. Replace `src/game/toolModels.ts` with `code/toolModels.ts`.
2. If you've added the third-person character, also replace `src/game/characterModel.ts` with `code/characterModel.ts`. Its left arm now reaches the beam's second grip.

Nothing else changes: the beam keeps its id, controls and stats, and `hand.ts` needs no edits.

## What's new

- A yellow drum body with coil packs down both sides, a carry handle, a charge dial and a power cell facing you.
- A flared orange bell with a turbine inside, and four vanes round the mouth.
- A side grip for the left hand. In first person both arms show; in third person the character's left hand reaches it.
- When firing, the vanes open, the turbine spins up, the dial swings, the trigger pulls, and four charge lamps on the back light up.
- In first person it's drawn at three-quarter scale, low and to the right, so it doesn't cover the crosshair. Change `offset` and the `0.75` scale in `buildBeam()` to adjust.
- The beam cone starts from the new muzzle, at the front of the bell.
