# Current tools (as built, for redesign)

Rendered straight from the game's models (`src/game/hand.ts`), with the in-game lights and flat materials.
Order of unlock: **Hand → Grabber Claw → Scoop Glove → Tractor Beam**.

- `overview.png`: all four side by side (3/4 view + in-game view)
- `hand.png`, `claw.png`, `scoop.png`, `beam.png`: one sheet per tool (in-game view + 5 angles)
- `views/`: each render on its own, 1024×1024 (in-game shots are 1600×900)

## How they're built now
All parts are boxes and 10-sided cylinders, one flat colour per part, no textures.
Every tool shares the same arm: white suit sleeve (#F2F0E8), orange band (#FF6A13), yellow-green cuff (#E9F06A).

| Tool | Parts | What moves |
|---|---|---|
| Hand | Orange glove (#FF6A13): palm block, 4 finger boxes, thumb | Fingers and thumb curl on a grab |
| Grabber Claw | Fist on a yellow (#FFC51F) grip, white pole ~4× the hand's length, yellow collar, 3 dark (#2B3338) jaws with yellow tips | The 3 jaws close on a grab |
| Scoop Glove | The Hand, plus a yellow half-sphere cup in front of the palm | Fingers curl |
| Tractor Beam | Fist holding a yellow box body, black (#15191B) top plate with orange and white knobs, white barrel, black and orange rings, 3 prongs with yellow tips | Nothing. A pale yellow (#FFF3A8) see-through cone with rings comes out of the muzzle while firing |

## Limits from `artwork/STYLE_BRIEF.md`
Flat low-poly, matte, no bloom or glow. Keep the existing palette. Each tool sits bottom-right of the screen in a 75° first-person view, so the silhouette has to read at that size and angle.
If the model gets new moving parts, mark the pivot points (fingers, jaws).
