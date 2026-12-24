# Milestones web app: screenshots and tests

## Screenshots

`scripts/screenshots.ts` captures one PNG per route at the reference size of
390 x 844 px with a device scale of 1, so every PNG matches `docs/design/`.
`--size` captures another window size, for example the wide layout.
Run it from the repository root:

```sh
npm run screenshots -w apps/web -- --out <dir> [--only <name,name>] [--size <width>x<height>]
```

- `--out <dir>` — required. The directory the PNGs land in. It must resolve
  outside the repository, so screenshot files never become commits; a
  relative path resolves against the directory the command started from.
- `--only <name,name>` — a comma-separated list of route names from `ROUTES`,
  for example `--only home,cards`. Without it, every route is captured. An
  unknown name fails the run.
- `--size <width>x<height>` — the window size in px, for example `1440x900`;
  each number has three or four digits. Without it, 390 x 844. Any other value
  fails the run.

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

## End-to-end test

`e2e/two-tabs.spec.ts` plays a game in two tabs of one Chromium browser
context, as the test players Ana and Ben. Ana signs in and creates an Express
game. Ben opens its link signed out, signs in and lands in the game. The starter
draws and discards, the other tab sees it, Ben reloads and keeps his hand, then
resigns, and both tabs show the result. Ben goes to Home, Ana asks for a
rematch, Ben presses **Play**, and both are in the new game. Run it from the repository root:

```sh
npm run e2e
```

`playwright.config.ts` starts the server and the web app itself, on free ports.
Each run has its own local D1 state and Vite cache, in a temporary directory
that it removes at the end, and its own output directory under
`apps/web/test-results/`. So two runs do not touch each other, in one checkout or
in several, and a run does not touch the data of `npm run dev`. `WEB_PORT` and
`SERVER_PORT` set the ports instead; a run stops when one of them is in use, and
never takes a server that already runs. `scripts/dev-ports.mjs` reads both
variables for `npm run dev` too, where the defaults are 5173 and 8787. Install
the browser once with `npx playwright install chromium`. The test is not part of
`npm test` or CI. In another test two new players find each other with **Find an
opponent**, and one blocks and unblocks the other. The last one finds a live
game for two players, and lets a third wait a minute for Milo.
