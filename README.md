# Goldenhour

A quiet 3D garden for meeting the people you miss. Walk together, sit on a bench, talk and hold hands, even when you live hundreds of kilometres apart.

> **Polska wersja:** [README.pl.md](README.pl.md)

> **Status:** early development. The garden, the characters, times of day, weather, the menus and the first shared rooms (seeing each other, gestures, a shared sky) are in; voice comes next.

## What it will be

- **One garden, late summer, golden hour.** Paths, benches, a pond and a small hill to walk up to.
- **From 2 to 16 people** in the same room, with voice chat and a calm panel that shows who is talking.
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

## Playing together

The server runs on your own computer and serves both the game and the rooms from one address.

1. In the game folder (PowerShell 7): `pwsh scripts/serve.ps1`. It builds the game and starts the server on `http://localhost:6610`.
2. In a second terminal, the tunnel for friends: `ssh -p 443 -R0:127.0.0.1:6610 free.pinggy.io` (press Enter if asked for a password; keep the window open).
3. Open the `https://…` address pinggy shows, type your name, and under **Razem** choose **Stwórz pokój** (a name and 2 to 16 people).
4. Copy the **Link do zaproszenia** and send it to your friends. It is also under `Esc` → **Pokój i zaproszenie**.

Free pinggy tunnels get a new address each time (and last up to 60 minutes). The room stays the same: anyone who has been in it finds it under **Razem** after opening the new address. The room's founder sets its time of day and weather. Rooms are saved in `%LOCALAPPDATA%\VermiNew\Goldenhour`.

While developing: `npm run build` once, then `npm run server` next to `npm run dev`; Vite passes `/ws` on to the server.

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
