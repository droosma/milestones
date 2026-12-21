# Milestones: the web app

The developer guide to `apps/web`, the React app that renders the Milestones
screens. It is built with Vite and draws every screen at the reference phone
size of 390 x 844 px, the size of the design canvas in `docs/design/`.

## Run it

From the repository root:

```sh
npm run dev -w apps/web
```

Vite serves the app on a local port and prints the URL. Open it in a browser
with a 390 x 844 px window, the reference size of `docs/design/`: on a phone,
or in the browser device toolbar at that size, the app fills the window and
every screen draws as designed.

The other scripts of `apps/web`, run from the repository root with
`-w apps/web`:

| Script                | What it does                            |
| --------------------- | --------------------------------------- |
| `npm run dev`         | the Vite dev server with hot reload     |
| `npm run build`       | a production build into `apps/web/dist` |
| `npm run typecheck`   | the TypeScript check, no output         |
| `npm run screenshots` | one PNG per route, see _Screenshots_    |

## Layout

The modules of the app shell:

- `index.html` — the shell page: one `#root` element and the `src/main.tsx`
  module script.
- `src/main.tsx` — the entry point. Loads the Inter and Space Grotesk fonts
  from `@fontsource`, imports `styles/tokens.css`, and mounts `App` into
  `#root` inside `StrictMode`.
- `src/App.tsx` — reads the current route with `useRoute` and renders the
  screen inside `AppFrame`. Only the `cards` screen is built; every other
  route renders a placeholder title from `SCREEN_TITLES`. It also writes the
  committed route to `<html data-route>`, the signal the screenshot script
  waits for.
- `src/router.ts` — the hash router: `ROUTES`, `parseRoute`, `formatRoute`,
  `navigate` and `useRoute`. See _Routes_.
- `src/ui/AppFrame.tsx` — the phone frame: the content area and, with `tabs`,
  the bottom tab bar.
- `src/ui/TabBar.tsx` — the bottom tab bar: Play, Games, Buddies, Stats.
- `src/cards/Card.tsx` — the `Card` component and `cardLabel`. See _Cards_.
- `src/cards/Shapes.tsx` — the SVG marks `ColorShape`, `WildMark`,
  `StarMark`, `BlockMark` and `FlipMark`. See _Cards_.
- `src/screens/CardsScreen.tsx` — the card gallery of `#/cards`: one card per
  distinct face of the Classic and the Flip deck, built from the engine decks.
- `src/data/` — the fake data seam. `game.ts` defines the `GameClient` and
  `TableView` types the table screens read; `scenes.ts` holds the three
  scripted scenes (`standard-hand3`, `flip-wild`, `standard-win`);
  `account.ts` holds the fake player, buddy and profile data. The real engine
  client replaces this seam later without screen changes.
- `src/styles/tokens.css` — the design tokens (palette, fonts, radii,
  spacing) of `DESIGN.md` section 11.
- `scripts/screenshots.ts` — the Playwright screenshot script. See
  _Screenshots_.
- `vite.config.ts` — Vite with the React plugin; unit tests run in jsdom.

## Routes

Every screen has its own address as a location hash, so testers and the
screenshot script can open it directly. `src/router.ts` holds the routes as
data: `ROUTES` lists one entry per screenshot, `parseRoute` reads a hash and
`formatRoute` writes one back. An unknown or empty hash opens home.

| Name        | Hash                                  | Parameters                                                                                                        |
| ----------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `home`      | `#/`                                  | none                                                                                                              |
| `searching` | `#/searching?mode=<mode>`             | `mode`: a game profile, `standard`, `express` or `flip`. An unknown mode opens home.                              |
| `match`     | `#/match?mode=<mode>`                 | `mode`: as `searching`. An unknown mode opens home.                                                               |
| `table`     | `#/table?scene=<scene>&sheet=<sheet>` | `scene`: required, a scene id. `sheet`: optional, `laydown` opens the lay-down sheet. A missing scene opens home. |
| `result`    | `#/result?scene=<scene>`              | `scene`: required, a scene id. A missing scene opens home.                                                        |
| `cards`     | `#/cards`                             | none                                                                                                              |
| `profile`   | `#/profile`                           | none                                                                                                              |
| `buddies`   | `#/buddies?challenge=<id>`            | `challenge`: optional, the id of the buddy to challenge.                                                          |
| `games`     | `#/games`                             | none                                                                                                              |

The `Name` column is the route name of `ROUTES`, the name the screenshot
script uses. The scene ids come from `SCENES` in `src/data/scenes.ts`:
`standard-hand3`, `flip-wild` and `standard-win`.

The `useRoute` hook re-renders the app on `hashchange`; `navigate` opens a
route by setting `window.location.hash`.

## Cards

Two modules draw cards: `src/cards/Card.tsx` and `src/cards/Shapes.tsx`. The
colors, sizes and marks follow `docs/design/Card.dc.html`. Every color is a
token of `src/styles/tokens.css`: no component holds a color value of its own.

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

## Screenshots

`scripts/screenshots.ts` captures one PNG per route at the reference size of
390 x 844 px with a device scale of 1, so every PNG matches `docs/design/`.
Run it from the repository root:

```sh
npm run screenshots -w apps/web -- --out <dir> [--only <name,name>]
```

- `--out <dir>` — required. The directory the PNGs land in. It must resolve
  outside the repository, so screenshot files never become commits; a
  relative path resolves against the directory the command started from.
- `--only <name,name>` — a comma-separated list of route names from `ROUTES`,
  for example `--only home,cards`. Without it, every route is captured. An
  unknown name fails the run.

A run starts the Vite dev server on a free port, opens Chromium and gives
every route a fresh page. It waits for the app to mark the route on
`<html data-route>` and for the fonts to load, and fails the run when a route
answers with an HTTP error or throws while rendering. It then writes:

- `<name>.png` — one screenshot per captured route, named after the route.
- `manifest.json` — `{ "entries": [{ "name": "...", "after": "<name>.png" }] }`,
  one entry per captured route, in capture order.

The first run needs the Playwright browser binary:

```sh
npx playwright install chromium
```

When the binary is missing, the script prints `run: npx playwright install
chromium` and exits instead of failing with a stack trace.
