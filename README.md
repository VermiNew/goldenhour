# Goldenhour

A quiet 3D garden for meeting the people you miss. Walk together, sit on a bench, talk and hold hands, even when you live hundreds of kilometres apart.

> **Polska wersja:** [README.pl.md](README.pl.md)

> **Status:** early development. The garden, the characters, times of day, weather and the menus are in; playing together comes next.

## What it will be

- **One garden, late summer, golden hour.** Paths, benches, a pond and a small hill to walk up to.
- **Up to three people** in the same place, with voice chat and a calm panel that shows who is talking.
- **Characters that move like people.** Real motion capture for walking and sitting, feet that stay on the ground, heads that turn to whoever is speaking.
- **Your webcam, if you want.** Stand still and your character follows your arms and your face. Walk with the keyboard as usual.
- **Small gestures:** stroking someone's hair, a hug, holding hands, a high five. Each one needs the other person's consent.
- **Runs on an ordinary computer.** Graphics presets from Low to Ultra, tuned for a GTX 1050 Ti and for laptops with integrated graphics.

## Quick start

You need Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

Open `http://localhost:5180`.

## Development

- `npm run verify` runs every check (scripts, TypeScript, unit tests, build). Run it before each commit.
- [docs/vision.md](docs/vision.md): what the game is for and the decisions behind it (Polish).
- [docs/design-system.md](docs/design-system.md): colours, type and motion rules.
- [docs/world.md](docs/world.md): the garden, its light and the performance budget (Polish).
- [docs/multiplayer.md](docs/multiplayer.md): the plan for rooms, the server, voice and touch with consent (Polish).
- [docs/development.md](docs/development.md): how the project is put together.
- [docs/assets-and-licenses.md](docs/assets-and-licenses.md): where every model, texture and sound comes from, and under which licence.

## License

The code is MIT, see [LICENSE](LICENSE). Third-party assets keep their own licences, listed in [docs/assets-and-licenses.md](docs/assets-and-licenses.md).
