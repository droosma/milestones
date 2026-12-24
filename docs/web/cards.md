# Milestones web app: cards

## Cards

Two modules draw cards: `src/cards/Card.tsx` and `src/cards/Shapes.tsx`. The
colors, sizes and marks follow `docs/design/Card.dc.html`. Every color is a
token of `src/styles/tokens.css`: no component holds a color value of its own.
A test reads the source files and fails on a color literal outside
`tokens.css` and the `src/data` seam, so the rule holds over time.

### Card

`Card` draws one card face. Every prop is optional except `face`:

| Prop       | Type                | Meaning                                                                                      |
| ---------- | ------------------- | -------------------------------------------------------------------------------------------- |
| `face`     | `Face \| null`      | the face to draw. `null` draws the card back.                                                |
| `side`     | `'color' \| 'wild'` | the side in play. `'wild'` draws the dark wild-side style of a Flip card. Default `'color'`. |
| `width`    | `number`            | the width in px, default 56. The height follows width x 80 / 56.                             |
| `raised`   | `boolean`           | lifts the card, for a fan of cards.                                                          |
| `selected` | `boolean`           | draws the gold selection border.                                                             |
| `onClick`  | `() => void`        | renders the card as a `<button>`; without it the card is a `div`.                            |

The face plus the side decide the kind of card: `number`, `star` (the Flip
color-side star), `wildnum` (a Flip wild-side number), `wildstar`, `wild`,
`block` or `back`. A face with the `flip` flag carries the gold `FlipMark`
badge.

### cardLabel

`cardLabel(face)` is the accessible name of a face, and the name of every
card the `Card` component renders:

| Face                      | Label       |
| ------------------------- | ----------- |
| a number card, amber 7    | `amber 7`   |
| a Flip wild-side number   | `wild 7`    |
| a Classic or Express wild | `wild`      |
| a Flip color-side star    | `teal star` |
| a block                   | `block`     |
| `null`                    | `card back` |

A face with the `flip` flag adds `, flip card`, as in `teal 7, flip card`.

### Shapes

Each card color has its own shape, so color is never the only cue
(`DESIGN.md` section 3):

| Color  | Shape    |
| ------ | -------- |
| amber  | circle   |
| teal   | triangle |
| violet | diamond  |
| coral  | square   |

The marks are SVG components in `Shapes.tsx`, each with a `<title>` so screen
readers announce it:

- `ColorShape` — one color's shape, filled with the color fill or an ink
  color.
- `WildMark` — all four shapes, one per quadrant of a 2 x 2 grid.
- `StarMark` — the Star of a Flip card, filled with the ink color the card
  passes.
- `BlockMark` — a circle with a slash.
- `FlipMark` — the flip badge of a Flip card.
