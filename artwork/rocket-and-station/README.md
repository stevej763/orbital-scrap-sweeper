# Salvage Rocket and station sections (as built, for redesign)

Rendered straight from the game's models with the in-game lights and flat materials. The rocket and the landing pad are **placeholders**, built quickly to get the gameplay working. The teleporter pad is in its first version and can be reviewed too.

Unlock order:
1. **Teleporter Pad**, a station upgrade.
2. Orbital Magnet.
3. **Landing Pad**, a station upgrade.
4. **Salvage Rocket**.
5. Rocket upgrades, such as **Beam Emitters**.

## Sheets

| File | What |
|---|---|
| `rocket.png` | The rocket from 5 angles, with every emitter pod and the engine flame showing |
| `rocket-emitters.png` | The rocket at each Beam Emitters level, 0 to 4, with its beams on |
| `station.png` | The station as it starts, and with both pads built and the rocket parked |
| `landing-pad.png` | The landing pad section close up |
| `teleporter-pad.png` | The teleporter pad section close up, with the arrival column showing |
| `in-game.png` | Shots from the running game with the HUD |
| `views/` | Each render on its own: 1024×1024 PNG with a transparent background |
| `ingame/` | Each in-game shot on its own, 1600×900 |

## Salvage Rocket (`src/game/rocketModel.ts`)

You climb in with F and fly it with a chase camera about 9 m behind and 2 m above. In flight you mostly see it **from behind and slightly above**, in the lower middle of the screen. The tail and the engine flame are the parts players look at most.

The rocket is about 4.5 m long and 1.5 m across, with its nose along -z.

| Part | Now |
|---|---|
| Hull | White (#F2F0E8) 10-sided cylinder, orange (#FF6A13) band, dark (#2B3338) nose cone and tail nozzle |
| Cockpit | Blue (#23507A) box on top, near the nose |
| Fins | 3 orange slabs at the tail, 120° apart |
| Emitter pods | Small yellow (#FFC51F) cones, one for each beam direction: nose, port, starboard, rear, top, bottom. A yellow ring round the hull for the "all round" level |
| Engine flame | Orange cone behind the nozzle. It stretches with thrust and flickers |
| Beams | Pale yellow (#FFF3A8) see-through cones (or a sphere at the last level), as on the handheld tractor beam |

**What moves:** the engine flame (its length along +z) and the emitter pods, which appear as they are unlocked. The beams are **hidden in game** for now. They still pull scrap, and "Show rocket beams" in the debug panel (~) turns them back on. The emitter renders show them so the directions are clear.

**Contract for a replacement:** `buildRocket()` must return:
- `group`, with the nose along -z.
- `pods`, keyed `nose`, `port`, `starboard`, `rear`, `top`, `bottom` and `ring`.
- `flame`, scaled along z by thrust.

The beam cones are added by the game, from the rocket's centre, so a pod should sit on the hull facing out along its beam.

## Landing Pad (`buildLandingPad()` in `src/game/station.ts`)

A station upgrade (`landingPad`) that the rocket needs.
- **Placement:** a round deck about 7 m across, on a dark arm out of the back of the station (towards -z, facing the planet). It sits 10 m behind the station's centre, 1.4 m below it.
- **The deck:** a grey (#B9C4C8) plate with a hazard-tape rim (alternating yellow and ink), yellow landing lines, and four corner posts.
- **What moves:** the corner lights blink yellow and dark.
- **The rocket:** it is built and parked on the deck with its nose pointing away from the station.

## Teleporter Pad (`buildPad()` in `src/game/station.ts`)

A station upgrade (`teleporter`).
- **Placement:** a round pad about 5 m across, hanging 7 m under the station on a strut. Players arrive standing on it, so they see it from just above, with the hull overhead.
- **What moves:** the pale yellow emitter plate breathes in opacity. A column of light rises and fades for about a second when someone teleports in, and the in-game shots show it.

## Limits from `artwork/STYLE_BRIEF.md`

- Flat low-poly, matte, one colour per face, no textures, metalness, glow or bloom.
- Keep the existing palette. Hazard tape (yellow and ink) marks the places you fly to or land on: the dock ring and both pads.
- Don't change ids, controls or save data. The positions of the pads and the rocket's parking spot are in `STATION` in `src/game/station.ts`. If a redesign needs them moved, say so, because the collision and the teleport arrival points depend on them.
