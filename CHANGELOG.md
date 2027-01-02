# Changelog

All notable changes to Goldenhour are written here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Project foundation: Vite, TypeScript and Three.js, `npm run verify`, CI on GitHub Actions,
  the vision, design system and development notes, and the asset and licence register.
- Asset pipeline (`npm run assets`): downloads the garden's sky, ground textures and 22 models
  from Poly Haven (all CC0), optimizes them (WebP textures, simplified plants, meshopt
  compression) and keeps the licence register up to date by itself.
- The garden, first version: a golden-hour sky (turned so the low sun stands north-west above the hill),
  rolling ground with gravel paths, a stone plaza, a pond, a hill with a bench on top and a grove with a fire pit;
  grass tufts that sway in the wind and glow when the sun is behind them, a lawn that stays green to the
  horizon, trees that catch the light through their leaves, benches, lanterns, stones and flowerbeds.
- Graphics presets Niskie, Średnie, Wysokie and Ultra (keys 1–4 for now): render scale, sun shadows, ambient
  occlusion, glow, antialiasing, grass density and view distance.
- A loading screen that prepares every shader before the garden shows, and a walking camera (WASD, mouse, Shift).
- `npm run shots`: screenshots from fixed viewpoints for checking changes.
- The world plan (`docs/world.md`): what the garden is, its nooks, life, light and performance budget.
- The garden sits in a forest: a ring of real trees and, behind it, a deep forest of tree pictures
  (impostors) that closes every horizon; trees switch to simpler versions with distance.
- Light: haze that glows warm towards the sun and cool away from it, light shafts through trees and over
  the hill, the pond mirroring the trees and sky (Wysokie and Ultra), glowing lantern glass, dust and pollen
  lighting up against the sun.
- Every model in a near and a far version, swapped per placement, with small plants hidden in the distance.
- Characters: 24 everyday people from Microsoft Rocketbox (MIT), built by `npm run avatars` with
  their motion-captured movements (standing, strolling, walking, jogging, sitting down, sitting,
  standing up, waving, talking, clapping).
- Playing as a character: third-person camera over the shoulder (wheel zooms), `V` for the view from
  the eyes, `Shift` runs, `Ctrl` strolls. Steps are blended by real speed with the feet in step; the
  character eases into walking and turns towards where it goes. Trees, lampposts and the pond block
  the way.
- Character picker ("Wybierz postać"): opens on the first visit and with `C`; the camera turns to
  face your character and each choice appears in the garden at once.
- Clothing colours: "Góra" and "Dół" in the picker recolour the character's top and trousers or
  skirt while folds, seams and patterns stay. `npm run avatars` finds the clothes on each character by
  itself (colour groups, the skin of the hands, height on the body) and ships a small mask.
- Sitting on benches: `E` near a bench walks to the seat, turns and sits down with the motion-captured
  movement (the recording carries the hips back onto the seat); `E` or a walking key stands up. `Q` waves
  with the upper body, also while walking or sitting.
- Times of day: 14 photographed skies (Poly Haven's Qwantani day series, CC0, plus the golden hour
  sky) crossfade through the day; the sun rises in the east-north-east, stands high in the south at
  lunchtime and sets behind the hill, the moon lights the night. Haze, light shafts, backlit grass and
  leaves follow the light. Lamps come on at dusk and light the paths around you.
- Weather: Pogodnie, Pochmurno, Deszcz and Mgła lay an overcast or misty sky over the time of day,
  dim and soften the sun and thicken the haze. Rain falls around you, darkens and glosses the paths,
  and rings spread on the pond.
- "Pora dnia i pogoda" panel (`T`): an hour slider, seven moments of the day, the weather, and
  "Czas płynie" (an hour of the garden in two minutes). Choices glide in over a few seconds.
- Life: fireflies blink over the grass and in the grove after dusk; butterflies (whites, brimstones,
  peacocks) flutter over the flowerbeds by day. Both hide in the rain.
- Start screen over the live garden, an Esc menu, and Ustawienia with every graphics option (each with a
  reset to its default), mouse and camera controls, and interface options (menu size, key hints, frame
  counter, less motion). A Sterowanie screen lists every key.
- More life in the characters: three ways of standing, small fidgets after standing or sitting still for a
  while, gestures on the upper body (`G`: wave, clap, cheer, invite to sit), stepping while turning on the
  spot, and legs that bend to keep the feet on the hill's slopes.
- Faces come alive: blinking (sometimes twice), small eye movements, head and eyes turning towards
  someone to look at.
- "Test wydajności" (Ustawienia → Grafika → Sprawdź), about five minutes: every preset in seven places,
  each with its own light (golden hour, afternoon, rain, noon, fog at dawn, overcast, night with lamps),
  with the usual frame and the worst 5%, the graphics card's own time (where the browser allows it) and the
  processor's; then what grass, trees, shadows, effects and the pond's reflection cost in every place; then
  a walk through every place at the screen's own pace, counting frames that miss 60 per second (also on
  144 or 200 Hz screens). Presets are judged by the graphics card's own time, as the processor prepares the
  next frame meanwhile, with a separate limit for the processor; the breakdown is always for Wysokie. It recommends a preset that
  leaves room for the webcam body tracking, lists the places from the heaviest, copies the results to send,
  and can be stopped with Przerwij or Esc. On the first visit a short version runs behind the loading
  screen and picks the preset.
- Playing together: a server (`npm run server`, or `pwsh scripts/serve.ps1` on Windows) serves the game and
  the rooms from one port for a pinggy tunnel. "Razem" on the start screen creates a room (a name and 2 to 16
  people) or joins one: an invitation link comes first, and rooms this browser has been in are listed with
  who is inside, so a new pinggy address does not lose them. Rooms and their links last; the founder sets the
  time of day and weather for everyone (the others see the panel locked), and a founder's link moves that
  right to another computer. Others walk, run, jump, sit, wave and gesture smoothly (drawn 0.1 s behind the
  newest update), with their names above their heads, a list of who is here on the left, and a short note
  when someone comes or goes. After a dropped connection the game joins the same room again by itself.
  Everything that arrives is checked by the server (shapes, ranges, rate) before anyone else sees it.
- Jumping (`Space`): standing, the knees bend first; running, the jump takes off at once and carries on
  forwards. The legs tuck up in the air and the knees give on landing. Rocketbox has no jump recording,
  so the jump is made from the character's own leg movement.
- Names above heads: "Twoje imię" on the start screen (Enter walks in). Settings → Interfejs has
  "Imiona nad głowami" and "Moje imię też".
- Help with `?` (`Shift` + `/`) or `F1` anywhere in the garden: every key, in groups, drawn as keycaps.
- "Limit klatek" (30, 45, 60 or none, 60 by default): a faster computer stops at the limit instead of
  drawing frames nobody sees, so it runs cooler and quieter.

### Changed

- Faster on a GTX 1050 Ti without changing the look: ambient occlusion at half resolution below Ultra
  (new "Najwyższe" keeps it full), the lamps' lights only exist at night (both shader versions are
  compiled at load, so dusk does not stutter), the pond's reflection is drawn only when the pond is on
  screen, sun shadows are redrawn every other frame below Ultra, fewer light shaft samples.
- Lamps light the ground around them from any distance. The pools of light of every lamp are worked out
  once at load into a small texture (baked, as games do), so nothing switches on as you walk up to a lamp,
  and the ground and grass no longer pay for real lights at night. The three real lamp lights (for
  characters, benches and trees) now fade with distance instead of jumping between lamps.
- Running is faster (4.3 m/s instead of 3.1) and uses a running recording (`run_fast_01`) on top of the
  jog, so the steps match the speed.
- Sterowanie lists the keys in groups (chodzenie, kamera, ty, ogród) and includes jumping and help.
- Trees are lighter: near trees have a fifth fewer rings and a quarter fewer sides on their branches,
  trees switch to simpler versions sooner (20 m and 48 m instead of 26 m and 60 m), leaves take their soft
  sky reflection from the sky light already worked out instead of two more texture reads, and Wysokie has a
  thinner ring of real forest trees (150 instead of 190) with the same forest of pictures behind it.
- Wysokie is lighter where the test showed the cost: trees switch to simpler versions sooner (18 m and
  40 m) and use one card per leaf from the middle distance, the glow uses six blur levels instead of eight,
  shadows in corners are computed in the lighter mode (the baked shade carries the ground), and the pond's
  reflection is drawn at 40% resolution.
- Nights are less murky: a little more moonlight, brighter lamps, and a soft glow of light around every
  lamp's foot on the ground, so a lamp visibly lights the path and grass around it.
- Below Ultra the sun's shadows and the pond's reflection take turns: each is redrawn every other frame,
  never both in the same frame.
- Lighter on the graphics card again, with the same look: the ground reads only the textures that are
  really under each pixel and skips their relief beyond 70 m, far grass keeps fewer but wider blades,
  light shafts stop working while the sun is behind you or hidden by clouds, and edge smoothing uses the
  medium SMAA setting.
- Niskie and Średnie keep what makes the picture and pay with what does not show, the way games do it:
  Średnie draws at full resolution, Niskie at 85%, both with edge smoothing, glow and grass (Niskie had
  none), and neither computes shadows in corners every frame any more. Instead, soft shade under tree
  crowns and around benches, stones, shrubs and lampposts is worked out once at load into the ground
  (baked), for every preset. Wysokie has slightly less grass and a smaller shadow area. A saved preset
  always uses its current values.
- "Automatyczna rozdzielczość" (on by default): when the last two seconds ran under 92% of the frame limit
  the picture is drawn a little smaller, down to 70% of the chosen resolution, and it goes back up after a
  while at a steady frame rate.
- The third-person camera follows the character up the hill (it used to aim at the ground's zero
  level) and moves in front of tree trunks instead of through them.
- Lamps are real 3.9 m cast-iron lampposts (Poly Haven `street_lamp_01`); the old model was a wall lamp
  without a pole, so it stood at knee height.
- Benches are now the two-seat bench from the bench kit, without the stool and loose parts beside it.
- The meadow is a deeper green instead of straw-yellow, and the lawn blades are a little fuller.

### Fixed

- Sitting floated the character up to a third of a metre off the seat now and then (when the seated
  pose changed, with a fidget, after a wave): every recording was scaled by its own first frame as if
  it started standing, so the seated ones were stretched half again. All are scaled by the recorded
  person's standing height now.
- Walking into the ends of benches, the corners of the picnic table and the café chairs: they are
  solid as rectangles of their real size now (the bench with its armrests is 2.45 m, not 1.8), and the
  clumps of tall bushes are solid too.
- Pressing E behind a bench walked through its backrest: the character now goes round the nearer end.
- The camera rushed into the character's face when a bench, table or lamp post came between them:
  it looks over anything low now, and ignores thin lamp posts.
- Night was a bright blue day with a second sun: what you see of the night sky is darker (the light
  it gives the garden is unchanged), the moon no longer glares through the bloom, and light shafts stop
  once the sun has set.
- Pink gravel under the lamps: their light is a warm, yellowish white now.
- White streaks on the hair seen from above: strands edge-on reflected the sky; hair barely reflects
  now.
- The camera jumped 2–3 m in one frame when a tree trunk came between it and the character; it now
  glides in quickly (about 0.3 s) and keeps a wider berth from the bark.
- Standing up from a bench ended with a jolt: the recording finishes partly inside the bench's solid
  shape, and the character was shoved out in one frame. It now steps out over a few frames, and its hips
  stay on the seat until the recording lifts them off.
- A short stutter the first time something came into view (a table, a far model, rain): the loading
  screen now prepares the shaders of hidden things too.
- Black grass: seen from behind, a blade's light came from the ground (three turns a double-sided
  face's normal right round), so the meadow had dark clumps from above and black blades up close.
  Blade roots are a little lighter too.
- The meadow's grass round the visitor was a dark disc on a brighter field: the far ground used the mown
  lawn's colour everywhere. The meadow now has its own, and the grass thins out before the edge of the
  detail area instead of ending in a straight line.
- Standing among the pond's stones with the feet in the water: the ground must now be 0.22 m above the
  water, so the character stops half a metre or more from the waterline.
- Walking half into bushes: they are now solid as wide as their crown.
- The 60 frames per second limit gave 67 on a 200 Hz screen (a frame every 15 ms); frames are now due on
  a fixed schedule, so the average is exactly the limit on any screen.
- Sitting on a bench put the legs through the seat: the seat was taken as 0.45 m high (the model's planks
  are at 0.51 m) and the hips sat so far back that the shins went down through the seat's front. Now the
  hips sit over the middle of the seat at the right height, with the knees past its front edge.
- Trees no longer visibly switch to their simpler versions: over a band of a few metres both versions are
  drawn, the new one taking over pixel by pixel (a dithered cross-fade, as games do).
- The mossy rocks round the pond, the tables and the benches are solid: characters walk round them instead
  of through or over them (walking up to a seat with `E` still goes right to it).
- You can no longer walk out of the garden into the forest ring, where trees had no collisions and the far
  forest's pictures showed up close: the way stops a few metres before the first trees.
- The camera stays above the meadow's knee-high grass instead of sinking into it.

- Tree shadows disappeared while the pond was on screen: its reflection drew the sun's shadow map with
  its own simpler, shadowless trees. The reflection no longer touches the shadow map, so shadows are the
  same wherever you look (at golden hour the trees' long shadows now reach across the meadow).
