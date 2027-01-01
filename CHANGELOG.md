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
