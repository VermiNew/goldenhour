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
- Faces come alive: blinking (sometimes twice), small eye movements, head and eyes turning towards
  someone to look at.

### Changed

- Lamps are real 3.9 m cast-iron lampposts (Poly Haven `street_lamp_01`); the old model was a wall lamp
  without a pole, so it stood at knee height.
- Benches are now the two-seat bench from the bench kit, without the stool and loose parts beside it.
- The meadow is a deeper green instead of straw-yellow, and the lawn blades are a little fuller.
