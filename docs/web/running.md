# Milestones web app: running and layout

## Run it

From the repository root:

```sh
npm run dev -w apps/web
```

Vite serves the app on a local port and prints the URL. Open it in a browser
with a 390 x 844 px window, the reference size of `docs/design/`: on a phone,
or in the browser device toolbar at that size, the app fills the window and
every screen draws as designed.

This expects the server next to it: without one, every route shows
`UnreachableScreen`. To run the web app alone, on fake data, use
`npm run dev:fake -w apps/web`. Vite then runs in the mode `fake`, and
`src/main.tsx` uses the fake player client (see [Player client](sign-in.md#player-client)), which is
signed in as the player of the fake account, and the fake stats client (see
[Stats client](data.md#stats-client)). A real game needs the server, see
_Playing a real game_.

The other scripts of `apps/web`, run from the repository root with
`-w apps/web`:

| Script                | What it does                                                        |
| --------------------- | ------------------------------------------------------------------- |
| `npm run dev`         | the Vite dev server with hot reload                                 |
| `npm run dev:fake`    | the same, without a server, on fake data                            |
| `npm run build`       | a production build into `apps/web/dist`                             |
| `npm run typecheck`   | the TypeScript check, no output                                     |
| `npm run screenshots` | one PNG per route, see [Screenshots](testing.md#screenshots)        |
| `npm run e2e`         | the two-tab test, see [End-to-end test](testing.md#end-to-end-test) |

## Playing a real game

From the repository root:

```sh
npm run dev
```

This starts the server (`wrangler dev`, port 8787, see
[server.md](../server.md)) and the web app (Vite, port 5173). Vite proxies
`/api`, WebSockets included, to the server, so the app and the API share one
origin. Ctrl-C stops both.

1. Open the app, sign in (see [Sign-in](sign-in.md#sign-in)), confirm your name the first time,
   pick a mode and press **Play with friends**, then **Share a link**.
2. Send the friend the link of the waiting screen,
   `#/game/<id>?mode=<mode>&pace=<pace>`.
3. The friend opens it, signs in, reads what the game is and presses **Play**,
   which takes the second seat. The server deals, and both see the table.

See [Play with friends](finding.md#play-with-friends) for the screens of the game route.

To play both seats on one machine, use the two test players, one per tab:

1. In the first tab, press **Play as Ana**, then **Play with friends** and
   **Share a link**, and copy the link.
2. Paste the link into a new tab, press **Play as Ben** and then **Play**. The
   tab opens the game, and the server deals.

To see a game without a connection, stop `npm run dev` while the game is open,
or switch the network off in the browser developer tools. See
[No connection](table.md#no-connection).

A second browser or a private window works too. A new tab of a browser that is
signed in with Google is that same player, so it takes the same seat.

## Layout

The modules of the app shell:

- `index.html` — the shell page: the `#root` element, with what shows before the
  script runs, the script `public/recover.js`, the links to `styles/tokens.css`
  and `styles/boot.css`, and the `src/main.tsx` module script.
- `public/recover.js` — starts the page again when the bundle or a style sheet
  did not load. See [A page that loads during a deploy](sign-in.md#a-page-that-loads-during-a-deploy).
- `public/404.html` — what a path without a file shows, with a link to the app.
- `src/main.tsx` — the entry point. Puts the player client in
  `PlayerProvider` (see [Player client](sign-in.md#player-client)) and the stats client in
  `StatsProvider` (see [Stats client](data.md#stats-client)). Loads the Inter, Space Grotesk and
  Roboto fonts from `@fontsource` (Roboto is for the Google button), imports
  `styles/tokens.css`, and mounts `App` into `#root` inside `StrictMode`.
- `src/App.tsx` — reads the current route with `useRoute` and renders the
  screen inside `AppFrame`, wrapped in `AccountProvider` with the fake
  account client. Every screen is built; the table and result screens take
  the scene id from the route, the game route takes the game id, and the table
  and game routes draw `AppFrame` without the tab bar. It wires the tab bar:
  `TAB_ROUTES` names the route each tab
  opens and `SCREEN_TABS` the tab each screen highlights. It also writes the
  committed route to `<html data-route>`, the signal the screenshot script
  waits for. See [Find a game](finding.md#find-a-game), [Table](table.md#table) and [Account screens](account.md#account-screens).
- `src/screens/LoadingScreen.tsx` — what shows until the player is known. See
  [Sign-in](sign-in.md#sign-in).
- `src/screens/SignInScreen.tsx` and `src/screens/UnreachableScreen.tsx` — what
  stands in for a route without a signed-in player. See [Sign-in](sign-in.md#sign-in).
- `src/ui/BrandMark.tsx` — the mark of Milestones, on Home and on sign-in.
- `src/pwa/install.ts` and `src/pwa/InstallOffer.tsx` — the service worker
  registration and the way to install. See [Install on a phone](install.md#install-on-a-phone).
- `src/router.ts` — the hash router: `ROUTES`, `parseRoute`, `formatRoute`,
  `navigate` and `useRoute`. See _Routes_.
- `src/ui/AppFrame.tsx` — the phone frame: the content area and, with `tabs`,
  the bottom tab bar.
- `src/ui/useSizes.ts` — whether the window is wide, and the card and timer
  sizes. See [Wide window](windows.md#wide-window).
- `src/ui/Dialog.module.css` — what makes a sheet a centered dialog in a wide
  window. See [Wide window](windows.md#wide-window).
- `src/ui/TabBar.tsx` — the bottom tab bar: Play, Games, Friends, Stats.
- `src/ui/Avatar.tsx` — the avatar circle every screen shares: the initials on
  a player's avatar colour, at one of the design sizes.
- `src/ui/ListRow.tsx` — the list row the buddy and game rows share: an
  avatar, a title, a subtitle and an optional trailing element.
- `src/cards/Card.tsx` — the `Card` component and `cardLabel`. See [Cards](cards.md#cards).
- `src/cards/Shapes.tsx` — the SVG marks `ColorShape`, `WildMark`,
  `StarMark`, `BlockMark` and `FlipMark`. See [Cards](cards.md#cards).
- `src/screens/HomeScreen.tsx` — the home screen of `#/`: the player card,
  the games and the ways to start a game. See [Find a game](finding.md#find-a-game).
- `src/screens/FindOpponent.tsx`, `src/screens/Searches.tsx` — the question
  before a search for a stranger, and the searches on Home and Games. See
  [Find an opponent](finding.md#find-an-opponent).
- `src/screens/SearchScreen.tsx`, `src/data/liveSearch.ts` — the search for a
  live game of `#/search`. See [Find an opponent](finding.md#find-an-opponent).
- `src/screens/Block.tsx`, `src/screens/Blocked.tsx` — blocking an opponent, and
  the list on Friends. See [Block](finding.md#block).
- `src/screens/modes.ts` — the three launch modes as screen data: `MODES`,
  `MODE_ORDER` and the `Mode` type.
- `src/screens/ProfileScreen.tsx` — the profile screen of `#/profile`: the
  player, the record per mode, the finishing games, the stats and account
  deletion. See [Account
  screens](account.md#account-screens).
- `src/screens/FriendsScreen.tsx` — the friends screen of `#/friends`. See
  [Friends](friends.md#friends).
- `src/screens/AddFriend.tsx` — Add friend on the result and on each finished
  game. See [Friends](friends.md#friends).
- `src/screens/BuddiesScreen.tsx` — the buddies screen of `#/buddies`: the
  invite panel, the buddy requests and the buddy list. See [Account screens](account.md#account-screens).
- `src/screens/ChallengeSheet.tsx` — the challenge sheet of
  `#/buddies?challenge=<id>`: the mode, the pace and the async time per turn.
  See [Account screens](account.md#account-screens).
- `src/screens/GamesScreen.tsx` — the My games screen of `#/games`: the
  relaxed, open and finished games. See [Account screens](account.md#account-screens).
- `src/screens/GameScreen.tsx` — the game on the server of `#/game/<id>`. See
  [Play with friends](finding.md#play-with-friends).
- `src/screens/ConnectionNotice.tsx`, `src/screens/KeptResigns.tsx` — the banner
  of a lost connection and the resignations that wait for it. See
  [No connection](table.md#no-connection).
- `src/screens/PaceChoice.tsx` — the pace of an invite. See [Invites](friends.md#invites).
- `src/data/relaxed.ts` — the lists, time texts and last moves of
  [relaxed games](friends.md#relaxed-games).
- `src/screens/NameSheet.tsx` — the sheet that asks for the display name at the
  first sign-in and on the profile.
- `src/screens/DeleteAccountSheet.tsx` — the sheet that deletes the account.
  See [Deleting the account](sign-in.md#deleting-the-account).
- `src/screens/CardsScreen.tsx` — the card gallery of `#/cards`, by game: one
  card per distinct face of the decks, built from the engine decks.
- `src/data/` — the data seam. `game.ts` defines the `GameClient` and
  `TableView` types the table screens read and the fake client; `serverGame.ts`
  is the client of a game on the server, over the connection of
  `gameConnection.ts`; `tableContext.ts` is what the shared table parts read; `friendGame.ts` holds the name rule
  and creates a game; `api.ts` builds the same-origin HTTP and WebSocket URLs;
  `scenes.ts` holds the three
  scripted scenes (`standard-hand3`, `flip-wild`, `standard-win`);
  `account.ts` defines the `AccountClient` seam and the fake account data;
  `player.ts` is the player client; `stats.ts` is the stats client and
  `format.ts` shows its numbers.
  See [Player client](sign-in.md#player-client), [Stats client](data.md#stats-client), [Account data](data.md#account-data) and [Game data](data.md#game-data).
- `src/previews.ts` — `previewsEnabled()`. See _Hidden screens_.
- `src/screens/table/` — the table screens: `TableScreen.tsx` and its parts
  (`Board.tsx`, `Hand.tsx`, `ActionBar.tsx`, `LayDownSheet.tsx`,
  `LaidCards.tsx`, `TableMenu.tsx`, `ConnectionBanner.tsx`,
  `MilestonePanel.tsx`, `MilestoneTrail.tsx`, `FlipStatus.tsx`,
  `TurnTimer.tsx`, `TimerRing.tsx`, `handOrder.ts`, `useCardDrag.ts`). See
  [Table](table.md#table) and [Hand](hand.md#hand).
- `src/screens/ResultScreen.tsx` — the result screen of `#/result`. See
  [Result](result.md#result).
- `src/motion/` — the cards that travel on the table and the celebrations. See
  [Card motion](motion.md#card-motion) and [Celebrations](motion.md#celebrations).
- `src/sound/` — the sounds of a game and their switch. See [Sounds](motion.md#sounds).
- `src/ui/useCountdown.ts` — the hook that counts the seconds to a deadline.
- `src/styles/tokens.css` — the design tokens: the palette, fonts, radii and
  spacing of `DESIGN.md` section 11, and the card, sheet and marker colours of
  the design files. It also draws the page behind the app. See
  [Page background](#page-background).
- `scripts/screenshots.ts` — the Playwright screenshot script. See
  [Screenshots](testing.md#screenshots).
- `e2e/two-tabs.spec.ts` and `playwright.config.ts` — the two-tab test. See
  [End-to-end test](testing.md#end-to-end-test).
- `vite.config.ts` — Vite with the React plugin; unit tests run in jsdom.

## Page background

The page is dark at every moment, also where a phone has not drawn a part of it
yet:

- `html` has the solid color `--color-table` and `color-scheme: dark`.
- The gradient of the table is `html::before`, a fixed layer behind the content.
  The print of the card shapes is `body::before`, above it. Do not use a `fixed`
  background attachment: the browser then paints the background again while the
  page scrolls, and shows blank blocks.
- `body` has `color-scheme: light`. Only the browser's base and its own bars
  are dark. Buttons, form controls, focus rings and scroll bars inside the page
  keep their light defaults, which the screens are drawn for.
- Before the style sheets load, `index.html` has the `color-scheme` meta tag and
  the `bgcolor` of the table, because the CSP allows no inline style. `body` has
  `background: none`, so that `bgcolor` does not cover the two layers.
- `public/privacy.css` repeats the color and the scheme for `privacy.html` and
  `404.html`.

## Routes

Every screen has its own address as a location hash, so testers and the
screenshot script can open it directly. `src/router.ts` holds the routes as
data: `ROUTES` lists one entry per screenshot, `parseRoute` reads a hash and
`formatRoute` writes one back. An unknown or empty hash opens home.

| Name        | Hash                                  | Parameters                                                                                                                                                                                                                                                                          |
| ----------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `home`      | `#/`                                  | none                                                                                                                                                                                                                                                                                |
| `table`     | `#/table?scene=<scene>&sheet=<sheet>` | `scene`: required, a scene id. `sheet`: optional, `laydown` opens the lay-down sheet. A missing scene opens home.                                                                                                                                                                   |
| `laydown`   | `#/table?scene=<scene>&sheet=laydown` | `scene`: required, a scene id. A screenshot entry that shares the `table` route: it captures the lay-down sheet over the table.                                                                                                                                                     |
| `flip`      | `#/table?scene=flip-wild`             | none beyond the scene id. A screenshot entry that shares the `table` route: it captures the Flip table of the `flip-wild` scene on the wild side.                                                                                                                                   |
| `result`    | `#/result?scene=<scene>`              | `scene`: required, a scene id. A missing scene opens home.                                                                                                                                                                                                                          |
| `cards`     | `#/cards`                             | none                                                                                                                                                                                                                                                                                |
| `profile`   | `#/profile`                           | none                                                                                                                                                                                                                                                                                |
| `buddies`   | `#/buddies?challenge=<id>`            | `challenge`: optional, the id of the buddy to challenge.                                                                                                                                                                                                                            |
| `challenge` | `#/buddies?challenge=<id>`            | `challenge`: the id of the buddy to challenge. A screenshot entry that shares the `buddies` route: it captures the Challenge sheet over the list.                                                                                                                                   |
| `games`     | `#/games`                             | none                                                                                                                                                                                                                                                                                |
| `friends`   | `#/friends`                           | none                                                                                                                                                                                                                                                                                |
| `friend`    | `#/friend/<code>`                     | `code`: that of a friend link; letters, digits, `_` and `-`.                                                                                                                                                                                                                        |
| `signin`    | `#/signin?error=1`                    | `error`: optional, `1` says that the sign-in did not work. `returnTo`: optional, the hash route to open after the sign-in; a value that does not start with `#/` means Home. In fake mode, a page opened on this route is signed out, so the screenshot script captures the screen. |

`#/search?mode=<mode>&race=1` searches for a live game (see
[Live games](finding.md#live-games)); without a known mode it opens home. The search
starts when the page opens. It has no `ROUTES` entry, because it needs the
server.

`#/game/<id>` opens a game on the server (see [Play with friends](finding.md#play-with-friends)). The id holds
only letters, digits, `_` and `-`; any other opens home. A game link adds
`mode`, `pace` (`live` or `relaxed`) and, for a race, `race=1`, see
[Game links](finding.md#game-links). It has no `ROUTES` entry, so the screenshot script
does not capture it.

The `Name` column is the route name of `ROUTES`, the name the screenshot
script uses. The scene ids come from `SCENES` in `src/data/scenes.ts`:
`standard-hand3`, `flip-wild` and `standard-win`.

The `useRoute` hook re-renders the app on `hashchange`; `navigate` opens a
route by setting `window.location.hash`; `redirect` does the same in place of
the current history entry, which a rematch uses so that Back does not return
to the finished game.

### Hidden screens

Some screens still run on made-up data. `previewsEnabled()` of
`src/previews.ts` is true in a development build (`npm run dev`, `dev:fake` and
the screenshots) and false in a production build. Without previews:

- The hashes of `buddies` (the Challenge sheet too),
  `table`, `laydown`, `flip`, `result` and `cards` open Home. `#/game/<id>`, with
  its table and result, is not affected, and neither is the
  [rules page of Pile-up](pileup.md#rules), `#/cards?mode=pileup`, of
  [Blind Dozen](dozen.md#rules), `#/cards?mode=dozen`, or of
  [Step-up](stepup.md#rules), `#/cards?mode=stepup`.
- Home has no **Challenge a buddy**. **Find an opponent**, **Play with friends** and
  **Play the bot** are the ways to start a game.
