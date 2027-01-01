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
