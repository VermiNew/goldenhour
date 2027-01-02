---
description: How Goldenhour is put together, how to run and check it, and the pitfalls already found. Read before changing code.
---

# Development

## Run

```bash
npm install
npm run dev        # http://localhost:5180
```

## Before every commit

```bash
npm run verify     # scripts parse, TypeScript, unit tests, production build
```

Commits go straight to `main`, authored by VermiNew, with the trailer
`Proudly cooperated with Claude` when Claude helped. Every change that players
notice gets a line in `CHANGELOG.md` under `[Unreleased]`.

## Layout

| Path | What lives there |
| --- | --- |
| `src/` | the game (TypeScript, Three.js) |
| `tests/` | unit tests (`node:test`, run with `npm run unit`) |
| `tools/assets/` | the asset pipeline: `manifest.json` lists every third-party asset, `build.mjs` downloads and optimizes them |
| `public/assets/` | optimized assets the game loads (generated, committed) |
| `docs/` | vision, design system, this file, the asset register |

## Assets

Never copy a model or texture into `public/assets/` by hand. Add it to
`tools/assets/manifest.json` and run `npm run assets`. The script downloads the
source into `.cache/` (git-ignored), optimizes it and updates
`docs/assets-and-licenses.md`, so the licence register never falls behind.

Every model is written twice: `<id>.glb` for up close and `<id>.far.glb` (a quarter of
the triangles, 256 px textures) for farther away. `src/world/props.ts` swaps them per
placement. Manifest fields: `simplify` and `error` for the near copy, `far` and
`farError` for the far one.

## Characters

`npm run avatars` (`tools/avatars/build.mjs`) builds the characters from Microsoft Rocketbox:
it downloads the pinned commit's FBX and TGA files into `.cache/rocketbox/`, converts them with
FBX2glTF, and writes `public/assets/avatars/` (one `.glb` and one picture per character, the
movements per skeleton, `catalog.json`). To add a character, add it to
`tools/avatars/manifest.json` and run `npm run avatars -- --only=<id> --skip-animations`.

In the game (`src/avatar/avatar.ts`) only bone rotations come from the recordings, plus the hip
height scaled to the character, so everyone keeps their own proportions. Walking blends the
stroll, walk and jog recordings at one shared step phase that advances with the distance covered,
so the feet do not slide.

Clothing colours: `clothingMask` in the build finds each character's clothes (the texels the body
mesh uses, grouped by colour in Lab; a group the colour of the hands is skin unless it covers the
middle of the chest; top or bottom by height on the body) and writes `<id>.clothes.webp`. The body
shader in `src/avatar/avatar.ts` replaces the colour there and keeps each texel's brightness
relative to the garment's average. To check a mask, overlay it on the body texture.

## Looking at the garden

- `?preset=low|medium|high|ultra` picks a graphics preset for the visit; `1`–`4` switch it live.
- Without parameters the game opens on the start screen; `?play` (or `?player`, `?shot`) goes straight
  into the garden.
- `?hour=<0–24>` and `?weather=clear|cloudy|rain|fog` set the time of day and the weather.
- `?avatar=<id>` plays that character; `?free` flies a free camera instead (the default with `?shot`
  unless `?player` is given); `?view=front&distance=1` puts the camera in front of the character,
  `?speed=1.2` plays walking on the spot, `?eyes-closed` and `?look-camera` test the face.
- `?shot=0..6` starts at a fixed viewpoint (6 is the pond, for its reflections), `?time=12.5` freezes the wind.
- `npm run shots -- --preset=high --shots=1 --extra="player&view=front" --name=front` passes extra
  parameters; without them it takes screenshots of a running `npm run dev`
  into `shots/` (git-ignored), and prints draw calls and triangles per frame. Set `CHROME=` to the
  browser's path if it is not `/usr/bin/google-chrome`. Without a graphics card the browser draws in
  software: about a minute per picture.

## Pitfalls already found

- `postprocessing` does the tone mapping: keep `renderer.toneMapping` at `NoToneMapping`, or the
  picture is tone-mapped twice.
- The background sky is HDR packed into an 8-bit JPEG (`tools/assets/build.mjs`, `packSky`). Its
  decoding in `src/world/sky.ts` must use the same exposure as the manifest entry.
- The wet-soil darkening in the ground shader is limited to the pond's surroundings; without that,
  every dip of the meadow below the water level turned shiny.
- Poly Haven's scanned models have their textures in many small islands, so almost every vertex
  sits on a UV seam and the simplifier removes nothing. `build.mjs` passes meshoptimizer's
  `Permissive` flag, which lets it collapse across seams within the error limit.
- `modular_street_seating` is a kit (bench, stool, loose frame connectors side by side).
  `KIT_PARTS` in `src/world/props.ts` keeps only the two-seat bench.
- Grass blades take most of their normal from the ground. Facing the low sun side-on, they caught
  several times the ground's light and the meadow turned straw-yellow; their sky reflection is cut
  for the same reason.
- `renderer.info` is reset before the world updates, because the pond's reflection is drawn there.
- Rocketbox eyelid bones have no useful axis: a blink moves each upper lid along the line to the
  lower one, measured in the current pose (`createFace` in `src/avatar/avatar.ts`).
- The shots script's `--extra=` value contains `=` signs; arguments are split at the first `=` only.
- Poly Haven aligns every HDRI so its sun sits at the same azimuth: the photos carry no compass
  direction. `src/world/sky.ts` turns each photo so its sun is where the light comes from at that hour
  (the `az` column of `DAY`), and takes only the sun's height from the photo.
- The haze chunk (`src/render/atmosphere.ts`) reads the sun from `directionalLights[0]`, so it follows
  the time of day without extra uniforms: keep the sun the first directional light in the scene.
- Night photos are long exposures and look like dusk; `tint` in `DAY` grades them blue and dark.
- Timing a frame on the graphics card: `gl.finish()` returns at once in Chrome, so the test in
  `src/render/benchmark.ts` waits by reading one pixel back (`sync()` in `src/main.ts`). Bind the
  framebuffer through `renderer.setRenderTarget(null)`, not raw WebGL, or three.js loses track of it.
- `settingsScreen.close()` goes back to the menu it came from; a screen that takes its place (the
  performance test) uses `hide()`, or the pause menu opens underneath.
- Under SwiftShader the performance test takes about ten minutes and its milliseconds only show the
  order of costs; real numbers come from a real graphics card.
- A material cannot turn off three's point lights with `#undef NUM_POINT_LIGHTS`: three writes the light
  count into the shader text before compiling. `lightsWithoutPointLights()` in `src/world/lamplight.ts`
  cuts the point light loop out of `lights_fragment_begin` instead (ground and grass get the lamps baked).
- Rocketbox has no jump recording: jumping (`src/player/player.ts`) moves the root and asks the avatar
  to crouch and tuck its legs (`setJump`), which the foot IK turns into bent knees.
- The performance test at full length takes hours under SwiftShader. `?bench-short` shrinks every count
  to a few frames, to check that the test itself runs through (its numbers mean nothing).
- The pond's reflection renders the whole scene: if it is the first render of a frame with
  `shadowMap.needsUpdate` set, it draws the shadow map with its own hidden plants and simpler trees.
  `water.renderReflection` saves the flag, clears it for the reflection and puts it back.
- `renderer.compileAsync` prepares only what is visible: the loading screen shows every hidden object
  for that moment (far model versions, tree detail levels, rain), or they compile on first sight and
  stutter.
- The frame limit on screens faster than 60 Hz: skipping "too soon after the last frame" rounds up to
  whole refreshes (on 200 Hz: 15 ms, so 67 fps). `main.ts` keeps a schedule (`nextDue`) instead.
- Under SwiftShader one frame takes ~250 ms and the game caps a step at 0.1 s, so anything measured per
  frame there (camera jumps) shows 6× bigger steps than on a real card; judge by metres per second.
- A double-sided material in three turns the whole normal round on back faces. For grass, whose
  normal is mostly the sky's, that points the back of every blade into the ground and it goes black;
  `grass.ts` swaps in its own line for `normal *= faceDirection` (only the face turns, up stays up).
- The far lawn colour in the ground shader (`GRASS_FAR_COLOR`, `MEADOW_FAR_COLOR` in `terrain.ts`) has
  to follow the blade colours in `grass.ts`: change one, change the other, or a disc shows round the
  visitor where the blades end.
- Animation scale: every recording is scaled by one ratio, this character's standing hip height over
  the recorded person's (the `idle` recording's first frame). Scaling each by its own first frame
  stretched the sitting recordings (which start seated) half again.
- Solid things (`Collider` in `player.ts`) are circles or turned rectangles, with a height: walking
  stops at the edge plus the body's 0.3 m; the camera pulls in only for things taller than the line to
  it, and `camera: false` skips thin posts. Footprints in `SOLID` (`main.ts`) come from the placed
  pieces, not the model file: some files are kits of several pieces side by side.
