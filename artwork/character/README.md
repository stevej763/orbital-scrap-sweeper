# The contractor: third-person character

A full character in the same flat Public Works style, for a third-person view. It's a council contractor in a white suit with a hard-hat helmet, a hi-vis tabard and the jetpack from `artwork/gear/jetpack.png`.

- `sheets/`: turnaround with labelled parts, each tool, flight poses, and shots in the game
- `code/characterModel.ts`: the character, with moving joints
- `code/toolModels.ts`: your tool models with one addition. They can now be built without the first-person sleeve, so the character holds exactly the same tools.

## Install

1. Copy `code/characterModel.ts` to `src/game/`.
2. Replace `src/game/toolModels.ts` with `code/toolModels.ts`. Only additions: `buildTool(id, arm)` and a `wrist` field on each tool. `buildTools()` works as before, so first person is unchanged.

## Using it

```ts
const me = buildCharacter();
scene.add(me.group);
me.setTool(stats.tool);

// each frame, in third person:
me.group.position.copy(playerPos); // group origin = eye height, where the first-person camera sits
me.group.rotation.y = yaw;         // the character faces -z
me.setHold(cargoCount(state.cargo) / stats.cargoCap);
me.pose({ time, dt, thrust, aim: pitch, grab, fire });
```

- `thrust` is the jetpack input in the character's own frame, -1 to 1 per axis: x right, y up, z back (forward is -1). The body leans into it, the legs trail, and the flames grow.
- `grab` and `fire` are the same values the first-person `Viewmodel` already works out.
- `me.muzzle(v)` gives the beam muzzle in world space, to start the beam cone from.
- Hide the character while piloting the rocket.

## Things the coding agent decides

- **Camera:** the renders use a camera about 3 m behind and 1.2 m to the right of the head, 0.6 m up. Keep it out of the station with the same `collideWorld` the player uses.
- **Aiming:** keep targeting from the camera's centre and crosshair, so grabbing works the same in both views. Reach is still measured from the player.
- **Switching:** for example V to swap between first and third person, saved with the settings.

The character is about 1.9 m tall and roughly 7,000 triangles with any tool.
