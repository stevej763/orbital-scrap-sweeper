# Orbital Scrap Sweeper: style brief

Direction: **Public Works**. You are a council contractor who happens to work in orbit. The world is bright, low-poly and sunlit. The interface is made of road signs, and selling scrap prints a receipt.

This brief covers looks only. Do not change economy values, controls, item or upgrade ids, or save data.

## Images in this folder

| Path | Use |
|---|---|
| `mockups/in-flight.png` | Target for the HUD, planet, beam and tool |
| `mockups/at-the-dock.png` | Target for the shop and receipt |
| `mockups/kit.png` | Palette, type and scrap at a glance |
| `scenes/*.jpg` | The same 3D scenes without interface. Reference only |
| `scrap/*.png` | Transparent 320 px renders. Modelling reference, or receipt icons |
| `gear/*.png` | Transparent 320 px renders. Use these as shop icons |

The mockups were drawn before the game code existed. Where names, prices or scrap types differ, **the code wins**.

## Five rules

1. **Flat and hard-edged.** One colour per face. No textures, metalness, glow or bloom.
2. **Colour means value.** White, orange, yellow, then pink. Pink is only ever the jackpot item.
3. **HUD text always sits on a solid sign plate.** Never put it straight on the 3D scene, because the planet is bright.
4. **Green means "go to the dock".** Use it for nothing else except the button that leaves the shop.
5. **Plain, dry wording.** "Hold full", not "CARGO CAPACITY EXCEEDED!" Use sentence case everywhere.

## Colour

```css
:root {
  --sign: #FFC51F;     /* credits, buy buttons */
  --hivis: #FF6A13;    /* hold bar, warnings, suit and station trim */
  --ink: #15191B;      /* text on signs, dark panels */
  --way: #0B6B4F;      /* dock sign, leave-shop button */
  --plate: #FFFFFF;    /* shop rows, pickup signs, receipt */
  --plate-off: #AEBBC0;/* can't afford or locked; keep ink text on it */
  --empty: #3A4246;    /* empty hold segments */
  --gain: #B34100;     /* "+5" on a white plate */
  --sky: #0E2430;
  --sky-low: #1C4656;
}
```

3D materials: hull `#F2F0E8`, dark `#2B3338`, trim `#FF6A13`, yellow `#FFC51F`, metal `#B9C4C8`, solar cell `#23507A`, glove `#FF6A13`, cuff `#E9F06A`, beam `#FFF3A8`.

| Tier | Colour | Item id |
|---|---|---|
| 1 | `#E4EAEA` | `dust` |
| 2 | `#FF8A3C` | `bolt` |
| 3 | `#FFD23A` | `shard` |
| 4 | `#FF3F7F` | `core` |

Put these in `ITEMS[id].color` so particles match. The mockups show white bolts, but orange is right here because dust takes the white tier.

## Type

`npm i @fontsource/overpass @fontsource/overpass-mono`, then in `main.ts`:

```ts
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass/900.css';
import '@fontsource/overpass-mono/500.css';
import '@fontsource/overpass-mono/700.css';
```

- **Overpass 900**: numbers, upgrade names, headings
- **Overpass 800**: labels and buttons
- **Overpass 600**: details. Nothing below 15 px
- **Overpass Mono**: the receipt only
- Add `font-variant-numeric: tabular-nums` to the credits and hold numbers so they don't jitter
- Overpass sits slightly high in its box. Add about 4 px of top padding to centre it in a sign

## Renderer (`src/engine/renderer.ts`)

- Set `renderer.toneMapping = THREE.NoToneMapping` so hex values stay true.
- Remove the bloom pass and the composer, and call `renderer.render(scene, camera)`. This also brings back the built-in antialiasing, which hard low-poly edges need. Remove any debug-panel controls for bloom.
- Every material: `new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true })`.
- Replace all colours brighter than 1 (dust, stars, drones, beam tip, ring lights). They only made sense with bloom.
- Sun: `DirectionalLight('#FFFFFF', 3.1)` at `(-280, 360, 240)`.
- Fill: `HemisphereLight('#DCEBF0', '#B79F86', 1.5)`. Remove the ambient light.
- Shadows are optional, for the station only. Never for debris.
- Stars: plain white, no tint, about 1,500 of them.
- Keep the 75 degree field of view.

Replace the gas giant and the flat background with this. It is sized for the 130 m field and the existing camera far plane.

```ts
function addSky(scene: THREE.Scene) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3500, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 d; void main() { d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // #1C4656 near the horizon, #0E2430 above
      fragmentShader: `varying vec3 d; void main() { gl_FragColor = vec4(mix(vec3(.110, .275, .337), vec3(.055, .141, .188), smoothstep(-.25, .55, normalize(d).y)), 1.0); }`,
    }),
  );
  sky.renderOrder = -2; // stars are -1
  scene.add(sky);
}

function addPlanet(scene: THREE.Scene) {
  const geo = new THREE.IcosahedronGeometry(70, 64);
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  const t = new THREE.Vector3();
  const land = (q: THREE.Vector3) =>
    Math.sin(q.x * 0.16 + 1.3 * Math.sin(q.z * 0.11)) +
    Math.sin(q.z * 0.19 + q.y * 0.13 + 2) +
    0.7 * Math.sin(q.x * 0.37 + q.z * 0.31) +
    0.4 * Math.sin(q.z * 0.7 - q.x * 0.5);
  for (let i = 0; i < p.count; i += 3) {
    v.set(0, 0, 0);
    for (let j = 0; j < 3; j++) v.add(t.fromBufferAttribute(p, i + j));
    v.divideScalar(3);
    const h = land(v);
    const cloud = Math.sin(v.x * 0.22 + 9 + Math.sin(v.z * 0.2)) * Math.sin(v.z * 0.33 + v.x * 0.12);
    c.set(cloud > 0.72 ? '#FFFFFF' : h > 1.5 ? '#C98B3D' : h > 0.95 ? '#E3B45C' : h > 0.75 ? '#F0D58C' : h > 0.35 ? '#3FB2B5' : '#1F8C9C');
    for (let j = 0; j < 3; j++) c.toArray(col, (i + j) * 3); // one colour per face
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const planet = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  planet.rotation.set(0.5, 0.9, 0.2);

  const air = new THREE.Mesh(
    new THREE.SphereGeometry(72.5, 96, 64),
    new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 n; varying vec3 q; void main() { n = normalMatrix * normal; vec4 m = modelViewMatrix * vec4(position, 1.0); q = m.xyz; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec3 n; varying vec3 q; void main() { float f = abs(dot(normalize(n), normalize(q))); gl_FragColor = vec4(.62, .9, .95, smoothstep(0.0, .3, f) * .75); }`,
    }),
  );
  const g = new THREE.Group();
  g.add(planet, air);
  g.scale.setScalar(20);
  g.position.set(280, -1540, -1240);
  scene.add(g);
}
```

## Debris (`src/game/debris.ts`)

Keep one `InstancedMesh` per type. For multi-colour models, merge the parts with `mergeGeometries` and bake part colours into a `color` attribute. Set `vertexColors: true` on the material and leave instance colours white. Give every part the same attributes and make them all non-indexed first, or the merge fails.

Sizes below are in model units. Scale each model so its longest half-extent is 1, because `ITEMS[id].size` is used as a radius.

| Id | Model | Triangle budget |
|---|---|---|
| `dust` | Paint fleck: `TetrahedronGeometry(1, 0)`. White tier colour, with some at `#B9C4C8`. Use `MeshBasicMaterial` so flecks stay visible at distance | 4 |
| `bolt` | 6-sided head, radius .45, height .34, on an 8-sided shaft, radius .2, length 1.15. Skip the threads | 60 |
| `shard` | Solar panel: yellow frame 1.5 x 1.05 x .1 with six `#23507A` cells, .41 x .42, standing proud of one face | 90 |
| `core` | Pink box .62 x .72 x .62, two `#23507A` wings .62 x .5 x .07, thin aerial with an orange ball | 150 |

Replace the core's glow with a size pulse of plus or minus 10%, so it still reads as special from far away.

`scrap/` also has a nut, can, gear, fuel tank and dish. They are there for when you add more item types.

## Station (`src/game/station.ts`)

Keep every `STATION` constant and the docking logic. Replace the hub and ring visuals with the model in `scenes/dock.jpg`, scaled by 1.5:

- **Body**: 10-sided cylinder lying along x, radius 1.5, length 5, hull colour. Tapered metal end caps, radius 1.5 to 1, length .8.
- **Bands**: orange at x = -1.2, width .5. Dark at x = 1.7, width .25. Both radius 1.58.
- **Counter hatch**, facing +z: hull box 2.4 x 2.1 x 1.6, dark opening 1.75 x 1.4, yellow awning above, yellow shelf below.
- **Solar wings**, both sides: three panels each, 1.6 x 4.4, metal frame, four cells per panel, orange spar across the middle.
- **Dish** on a mast on top.
- **Docking arm**: keep it, in the dark colour.
- **Dock ring**: 16 segments alternating yellow and ink, like hazard tape. When the hold is full, flash the yellow segments white.
- **Label**: green sign plate with a white inset border, reading "Dock" in Overpass 800. Wait for `document.fonts.load('800 56px Overpass')` before drawing the canvas.

## Tools (`src/game/hand.ts`, `src/game/tools.ts`)

- **Suit**: orange glove, pale yellow-green cuff, hull-white sleeve with an orange band.
- **Grabber Claw**: yellow grip, white arm, dark prongs with yellow tips.
- **Scoop Glove**: the orange glove with a yellow cup.
- **Tractor Beam**: match `gear/long-beam.png`. Yellow body, white barrel, orange muzzle ring, three dark prongs with yellow tips. Show the glove holding it.
- **Beam**: `#FFF3A8` at .16 opacity with normal blending, not additive. Add four thin rings that travel from the far end to the muzzle and shrink as they come. Remove the flicker.
- **Target ring**: yellow when you can grab, orange when the hold is full. Scoop radius ring: white.
- **Particles**: switch to normal blending and drop the 2x colour boost.
- **Drones** (`src/game/drones.ts`): match `gear/drone.png`. White ball, dark eye with a yellow centre, two orange side pads. Turn the eye towards the direction of travel instead of spinning.

## HUD (`index.html`, `src/styles.css`, `src/ui/hud.ts`)

Every sign is a plate with a border set in from its edge:

```css
.sign { position: relative; background: var(--sign); color: var(--ink); border-radius: 12px; padding: 14px 24px 10px; }
.sign::after { content: ''; position: absolute; inset: 5px; border: 3px solid currentColor; border-radius: 7px; pointer-events: none; }
```

| Element | Look | Place |
|---|---|---|
| `#hud-credits` | Yellow sign. "Credits" at 20 px, number at 40 px. Drop the "cr" suffix | Top left, 32 px in |
| `#hud-cargo` | Ink panel, 400 px wide. "Hold" on the left, "38 / 50" on the right, then 10 slanted segments (`skewX(-18deg)`) filling in orange. Move it out of `#hud-top` | Bottom left, 32 px in |
| `#hud-cargo.full` | Whole panel turns orange with ink text, "Hold full" | Same |
| `#dock-marker` | Green sign, white text: arrow, "Dock", "82 m". The arrow points towards the dock when it is off screen | Follows the dock |
| `#dock-marker.urgent` | Turns into a yellow sign with ink text | Same |
| `.pop` | White sign, name in ink and "+5" in `--gain`. Show 3 at most. Don't colour the text by item | Right of centre, clear of the crosshair |
| `#crosshair` | Four white ticks with a 1 px ink outline. Yellow on target, orange when full | Centre |
| `#hud-field` | Small ink plate, "Field 12.4% clear" | Top right |
| `#hud-tool` | Small ink plate with the tool name | Bottom right |
| `#hud-prompt` | White sign, "Press E for the parts counter" | Below centre |
| `.toast` | Sign plate. Info white, good yellow, warn orange, big white at 28 px | Top centre |

## Shop (`src/ui/shop.ts`)

Call it **Parts counter**. Put a 608 px column on the right and leave the station visible on the left with no dark overlay. The list scrolls between a fixed header and a fixed green "Back to work" button.

- **Row**: 80 px minimum, white plate, 10 px corners, 8 px gaps. Icon 76 px, name 24 px/900, effect 17 px/600, yellow price button 124 x 52.
- **Level**: small text after the name, "Level 3 of 15".
- **Can't afford**: `--plate-off` plate, no button. Price with "360 short" under it.
- **Locked**: `--plate-off` plate, "Needs Grabber Claw".
- **Maxed**: white plate, "Max" in place of the button.
- **Description**: drop it from the row and use it as the row's `title`. The effect line does the work.
- `render()` only rebuilds when a row becomes affordable. The "short" amount changes with every credit, so update that text on every call.
- **Buying**: the button dips 3 px, then the row flashes yellow for 150 ms.

| Icon | Upgrades |
|---|---|
| `gear/long-beam.png` | `beam`, `beamRange`, `beamPull` |
| `gear/wide-cone.png` | `beamWidth` |
| `gear/big-hold.png` | `cargo` |
| `gear/jetpack.png` | `thrusters` |
| `gear/magnet.png` | `magnet` |
| `gear/drone.png` | `drone` |
| None yet | `quickHands`, `longArm`, `refinery`, `claw`, `scoop` |

For upgrades with no icon, leave the 76 px space empty so the names still line up.

## Receipt (new)

This is the signature moment, so give it the most polish. When cargo sells, a white paper receipt slides up from the bottom left, one line at a time.

```
Scrap received
--------------------
14 Stardust       14
 6 Bolt           30
 2 Hull Shard     50
--------------------
Refinery       x1.25
Paid             117
```

- 236 px wide, Overpass Mono 15 px on 21 px lines, dashed rules, torn bottom edge made with `clip-path`.
- Print a line every 60 ms. Only list items that were sold. Skip the Refinery line when the multiplier is 1.
- "Paid" is 20 px bold. The credits sign counts up as it lands.
- Hold for 3 seconds, then drop away. While the shop is open, leave it on screen.
- A new sale replaces the old receipt. Drone sales never print one.
- It replaces the sale toast, and it covers the hold panel while it shows.
- With `prefers-reduced-motion`, show the whole receipt at once.

## Title screen

Show the live scene with no dark overlay. "Orbital Scrap Sweeper" goes on a large yellow sign, "Click to start work" on a green one, and the controls on a white plate. This is the one other place green is allowed.

## Build order

1. Renderer, sky, planet and lights
2. Debris models and tier colours
3. Fonts, HUD and shop
4. Receipt
5. Station, tools and drones
6. Title screen

## Done when

- A screenshot in flight sits comfortably next to `mockups/in-flight.png`.
- You can tell the four scrap types apart by brightness in a greyscale screenshot, or by shape where brightness is close.
- All HUD text is readable with white cloud directly behind it.
- The frame rate with a full field is no worse than before the restyle.
- `npm test` and `npm run build` pass.
