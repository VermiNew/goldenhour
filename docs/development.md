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
