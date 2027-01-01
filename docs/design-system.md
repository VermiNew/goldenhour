---
description: Goldenhour's visual rules (colours, type, spacing, components, motion and what never to use). Read before changing any screen or anything the player sees.
---

# Goldenhour design system

One page that decides how every screen looks. When something on screen feels off,
fix this page first and then the screen. The values live in `src/styles/tokens.css`;
if the two ever disagree, the tokens file is wrong.

## Personality

Warm, quiet, unhurried, honest. Like sitting on a bench in late summer light.

It should not feel like: a website, a dashboard, a glassy "AI" landing page, a
neon game menu, or a video call app.

## Colour

| Token | Hex | Role |
| --- | --- | --- |
| `--ink` | `#17130f` | Background behind panels, darkest shade |
| `--ink-2` | `#221c16` | Panels, rows, fields (at 88% opacity over the scene) |
| `--ink-3` | `#2f271f` | Hover, secondary buttons, dividers |
| `--text` | `#f4ece0` | Main text (never pure white) |
| `--muted` | `#bdb09c` | Labels, hints |
| `--dim` | `#857866` | Placeholders, disabled |
| `--honey` | `#e3a857` | The one call to action on a screen, speaking glow |
| `--honey-2` | `#f2c88a` | Hover of the accent, focus outline |
| `--sage` | `#93b38c` | Success, "connected", microphone on |
| `--rose` | `#d98b7b` | Errors, "muted", leaving |

No pure black, no pure white, no saturated blue or purple anywhere in the interface.
The scene provides the colour; the interface stays warm and neutral.

## Type

- One family: **Atkinson Hyperlegible Next** (SIL Open Font License), self-hosted.
  Numbers and technical values use **Atkinson Hyperlegible Mono**.
- Sizes: 14 (smallest, hints), 16 (body, labels), 18–20 (buttons, list rows),
  24–28 (panel titles), 40–64 (scene titles).
- Nothing smaller than 14 px, ever. No condensed or italic faces for small text.
- Sentence case everywhere. No ALL CAPS except single-letter key hints.
- Changing numbers use `font-variant-numeric: tabular-nums`.

## Spacing and shape

- Base unit 4 px: 4, 8, 12, 16, 24, 32, 48.
- Corners: 8 px on panels, 6 px on buttons and fields, full circles only for avatars
  and the speaking indicator.
- Lines: 1 px `--ink-3`, or an inset shadow. No coloured borders except focus.
- Panels sit over the live scene with a soft dark backdrop (88% `--ink-2`), no blur
  stacks, no gradients on surfaces.

## Components

- **Buttons:** filled `--honey` with `--ink` text for the one main action; `--ink-3`
  with `--text` for everything else. Height at least 44 px.
- **Sliders, switches, selects, checkboxes, scrollbars:** always our own look (see
  `src/styles/controls.css`). Never the browser default.
- **Character picker:** a panel on the right, the live character on the left. Cards: the
  character's picture and a two-word description of their clothes; the chosen one has a 2 px
  honey inset ring.
- **Start screen:** a solid dark column on the left (72% ink) over the live garden, the title in
  honey-2 at 64 px, one honey button (Wejdź do ogrodu), the rest ink. The camera drifts slowly in the
  scene behind it.
- **Esc menu, Ustawienia, Sterowanie:** centred panels over a 45% ink veil. Settings rows: label (and a
  dim hint), the control, a ↺ that appears only when the value differs from the default. Choices with
  up to five options are chips (never a dropdown); numbers are sliders with the value in mono.
- **Closed overlays are `hidden`**, and `[hidden]` always means `display: none`: an invisible panel
  must never catch clicks or keys. Focus leaves an overlay when it closes.
- **Every setting row** has a ↺ reset that shows only when the value differs from
  its default.
- **Voice panel:** left edge, vertically centred. One row per person: portrait
  rendered from their own character, name, microphone and headphones state. A soft
  honey ring around the portrait while they speak, its strength following their real
  voice level. When nobody speaks the panel dims to 60%.

## Motion

- The interface changes state with **opacity and colour only**, 160–240 ms, ease-out.
- **No `transform` animations in the interface**: no lifting on hover, no scaling, no
  sliding cards, no bouncing, no staggered entrances, no breathing buttons.
- Anything lively happens **in the 3D scene**, where it means something: grass in the
  wind, a person turning to whoever speaks.
- Everything respects `prefers-reduced-motion` and the in-game "Ogranicz ruch" setting.

## Never

- Neon glows, glassmorphism, gradient text, emoji in the interface.
- Drawn or generated "illustrations" where the real game could be shown instead.
- Bloom that washes out faces or the sky.
- Sounds with deep bass for interface events.
- Technical words in player-facing text (WebRTC, token, shader, tunnel).
