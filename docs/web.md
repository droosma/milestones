# Milestones: the web app

The developer guide to `apps/web`, the React app that renders the Milestones
screens. It is built with Vite and draws every screen at the reference phone
size of 390 x 844 px, the size of the design canvas in `docs/design/`. In a
wide window the game table and the dialogs have their own layout, see _Wide
window_.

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
`src/main.tsx` uses the fake player client (see _Player client_), which is
signed in as the player of the fake account, and the fake stats client (see
_Stats client_). A real game needs the server, see
_Playing a real game_.

The other scripts of `apps/web`, run from the repository root with
`-w apps/web`:

| Script                | What it does                             |
| --------------------- | ---------------------------------------- |
| `npm run dev`         | the Vite dev server with hot reload      |
| `npm run dev:fake`    | the same, without a server, on fake data |
| `npm run build`       | a production build into `apps/web/dist`  |
| `npm run typecheck`   | the TypeScript check, no output          |
| `npm run screenshots` | one PNG per route, see _Screenshots_     |
| `npm run e2e`         | the two-tab test, see _End-to-end test_  |

## Playing a real game

From the repository root:

```sh
npm run dev
```

This starts the server (`wrangler dev`, port 8787, see
[server.md](server.md)) and the web app (Vite, port 5173). Vite proxies
`/api`, WebSockets included, to the server, so the app and the API share one
origin. Ctrl-C stops both.

1. Open the app, sign in (see _Sign-in_), confirm your name the first time,
   pick a mode and press **Play a friend**, then **Share a link**.
2. Send the friend the link of the waiting screen,
   `#/game/<id>?mode=<mode>&pace=<pace>`.
3. The friend opens it, signs in, reads what the game is and presses **Play**,
   which takes the second seat. The server deals, and both see the table.

See _Play a friend_ for the screens of the game route.

To play both seats on one machine, use the two test players, one per tab:

1. In the first tab, press **Play as Ana**, then **Play a friend** and
   **Share a link**, and copy the link.
2. Paste the link into a new tab, press **Play as Ben** and then **Play**. The
   tab opens the game, and the server deals.

A second browser or a private window works too. A new tab of a browser that is
signed in with Google is that same player, so it takes the same seat.

## Sign-in

`src/App.tsx` asks `usePlayer()` of `src/data/player.ts` who the player is, and
shows the screen of the route only to a signed-in player:

| Player state  | What every route shows                                                 |
| ------------- | ---------------------------------------------------------------------- |
| `loading`     | `LoadingScreen`: the mark and the name, and "Loading…" after 1 s       |
| `signed-out`  | `SignInScreen`; the route stays, so signing in leads back to it        |
| `unreachable` | `UnreachableScreen`, whose **Try again** button loads the player again |
| `signed-in`   | the screen of the route                                                |

Before the script runs, `index.html` shows the name on the background color, in
the place where `LoadingScreen` then draws it. Both take their style from
`src/styles/boot.css`, a linked stylesheet, because the Content-Security-Policy
of `public/_headers` allows no inline style. When `GET /api/me` has no answer
after 10 s, the player client stops the request, so the player is `unreachable`.
The screenshot script does not capture the loading screen.

### A page that loads during a deploy

For under a minute after a deploy, the page of the new version can ask a server
that still has the old one for its bundle or style sheet. That file is missing
there and answers `404` (see [server.md](server.md#deploy-configuration)).
`public/recover.js` then starts the page again. `index.html` loads it before the
bundle and the style sheets. It has no hash in its name, so every version has
it, and `public/_headers` sends it and the page with `no-cache`.

- A script or style sheet of the site that does not load before the page is
  complete reloads the page after 2, then 4, then 8 seconds. After the third
  reload it shows "Milestones was just updated. Tap to try again" with a button.
- A good load clears the count, which is kept in `sessionStorage`. With blocked
  storage the page reloads once, and remembers that in the name of the window.
- A page that runs is never reloaded. The app has no parts that load later; if
  one gets them and one does not load (`vite:preloadError`), the message shows
  and only the button reloads.
- It writes "Loading…" into the loading screen of `index.html` after 3 seconds.

**Continue with Google** opens
`/api/auth/google/start?returnTo=<current hash route>`. A failed sign-in comes
back on `#/signin?error=1`, which says so. It carries `returnTo` when the server
still knows where the attempt wanted to go, so the next sign-in leads there;
otherwise it leads to Home. A signed-in player who opens `#/signin` goes to Home.

The **Privacy** link, here and at the bottom of Stats, opens
`public/privacy.html`, a static page that needs no session. Its text states what
the server stores and for how long, so a change to the schema, the cookies or the
retention of a room must update it.

In a development build, when `GET /api/auth/config` says `dev: true`, as under
`npm run dev`, the screen also offers **Play as Ana** and **Play as Ben**. The choice is for this tab only:
`apiUrl` and `wsUrl` of `src/data/api.ts` add
`dev=<name>` to every API address (see _Dev player_ in [server.md](server.md)).

### Player client

`src/data/player.ts` is the seam to the signed-in player. A `PlayerClient` has
four methods:

| Method            | What it does                                                                          |
| ----------------- | ------------------------------------------------------------------------------------- |
| `me()`            | `GET /api/me`: the player, or null when signed out; throws when it cannot be reached  |
| `rename(name)`    | `PATCH /api/me`: the player with the new name                                         |
| `signOut()`       | `POST /api/auth/signout`, and forgets the test player of this tab                     |
| `deleteAccount()` | `DELETE /api/me`: `deleted`, or `open-games` on HTTP 409; throws on any other failure |

`createPlayerClient()` calls the server. `createFakePlayerClient(signedIn)`
keeps the player of the fake account in memory, for `dev:fake` and the
screenshots. `src/main.tsx` picks one and puts it in `PlayerProvider`, which
loads the player once. `usePlayer()` gives the `state` of the table above,
`reload()`, `rename(name)`, `signOut()`, `deleteAccount()` and `expire()`, which
shows signed out without a call, for a session that the server no longer knows.

### Deleting the account

**Delete account** on Profile opens `DeleteAccountSheet`
(`src/screens/DeleteAccountSheet.tsx`). It says what is deleted and what the
opponents keep, and offers **Delete my account** and **Keep my account**. Focus
starts on Keep my account, and Escape keeps the account. While the call runs,
the sheet cannot be closed and the buttons are disabled.

- Deleted: the app clears its stored keys (see _What the browser keeps_) and
  shows the sign-in screen.
- Open games: "Finish or resign your open games first.", with a link to Games.
- Any other failure: "Your account was not deleted. Try again."

What the server removes is in _`DELETE /api/me`_ of [server.md](server.md).

### Name

Other players see the display name of the account. While `nameChosen` is false,
as after the first sign-in with Google, every route shows `NameSheet` with the
suggested name, without the tab bar. Saving it leads on to the route. The test
players have their name already.

The profile screen has **Change name**, which opens the same sheet, **Sign
out** and **Delete account** (see _Profile_ and _Deleting the account_). A name is 1 to 20 characters after trimming.

### What the browser keeps

| Key                                         | Storage          | What it holds                                    |
| ------------------------------------------- | ---------------- | ------------------------------------------------ |
| `milestones.dev`                            | `sessionStorage` | the test player of this tab, in development only |
| `milestones.progress.<gameId>`              | `sessionStorage` | the seed hash of the deal, for the result        |
| `milestones.closedHand.<playerId>.<gameId>` | `localStorage`   | the hand whose end sheet the player closed       |
| `milestones.handOrder`                      | `localStorage`   | the order of the hand, `number` or `color`       |
| `milestones.motion`                         | `localStorage`   | `off` once the player turned motion off          |
| `milestones.sound`                          | `localStorage`   | `off` once the player turned sound off           |
| `milestones.race`                           | `localStorage`   | `on` while the race switch is on                 |
| `milestones.bot.<gameId>`                   | `sessionStorage` | that the game is one against the bot             |
| `milestones.link.<gameId>`                  | `sessionStorage` | what a game made for a link is                   |
| `milestones.invite.<playerId>`              | `localStorage`   | the last [invites](#invites) the player sent     |
| `milestones.botLevel`                       | `localStorage`   | the level of the bot the player chose            |

Deleting the account removes every `milestones.` key of both storages of this
tab. The app keeps no name. The sign-in cookie names the player,
so every tab and browser of the same player takes the same seat.

### Reconnects

After a reload or a dropped connection the client joins again as the signed-in
player, takes the same seat and draws the state the server sends. Before the deal
leaving costs nothing. A drop or a reload ends no game (see
[server.md](server.md)).

- After a drop it retries after 0.5, 1, 2 and 4 s, then every 5 s. It gives up
  after 60 s with "Connection lost". It keeps trying only when it knows that the
  game is not dealt: the server seated it and sent no state. After a reload it
  does not know that until it joins again.
- When another socket takes the same seat, the server closes the old one. That
  client does not reconnect and says "This game is open somewhere else".
- The errors `room-full`, `too-many-games` and `expired` end
  the retries at once.

How long the server waits for a dropped player is in _Disconnects and
reconnects_ of [server.md](server.md).

## Install on a phone

The site can be installed, so that it opens like an app, without the browser
bars:

- `public/manifest.webmanifest`: the name, the start page `/`, the standalone
  display, the color of the table (`--color-table`) and the icons.
- `public/icons/`: the mark of `src/ui/BrandMark.tsx` on the color of the table.
  `icon.svg` is the tab icon, `apple-touch-icon.png` the icon of iOS, and
  `icon-maskable-512.png` keeps the mark inside the safe zone, so a launcher can
  cut any shape. The PNGs are renders of `icon.svg`.
- `public/sw.js`: the service worker, for [notifications](#notifications). It has no `fetch` handler and uses no
  cache, so a new version shows after a normal reload, installed or not. It is
  there for notifications, and there is no offline play. `src/main.tsx`
  registers it in a production build only.

On Profile, `src/pwa/InstallOffer.tsx` shows:

| Browser                                        | What shows                                    |
| ---------------------------------------------- | --------------------------------------------- |
| offers to install (`beforeinstallprompt`)      | the button **Install on this phone**          |
| Safari, Chrome or another browser on an iPhone | "To install: Share, then Add to Home Screen." |
| the installed app, or a browser that cannot    | nothing                                       |

`src/pwa/install.ts` keeps the offer of the browser from the start of the page,
because it comes before Profile is open.

**Continue with Google** leaves the site and comes back to `/`, inside the
scope of the manifest, so the installed app gets the answer. On an iPhone the
installed app does not share the sign-in of Safari: the player signs in once
more there.

## Notifications

`src/data/push.ts` holds the subscription of this browser, and
`src/screens/NotificationSetting.tsx` shows it on Friends and Stats, and once
after the player accepts a first friend. All of them on a screen share one
state, so a change in one shows in the others at once. The browser asks for permission only
after a tap on **Turn on notifications**.

| State     | Shows                                                                 |
| --------- | --------------------------------------------------------------------- |
| `hidden`  | nothing: no keys on the server, no push in the browser, no worker     |
| `iphone`  | on an iPhone that has not installed the site: how to install it first |
| `blocked` | how to allow notifications again                                      |
| `off`     | **Turn on notifications**                                             |
| `on`      | **Turn off notifications**, for this device only, and **Your turn**   |

A line above the button names what it covers. **Your turn** is a checkbox that is
on by default. It stays off for that player in this browser until they check it
again, and goes to the server with every subscription.

Sign out and account deletion end the subscription of the browser, and so does a
sign-in of another player. A sign-in of the same player sends it to the server
again.

`public/sw.js` shows each notification. A tap opens Milestones on My games,
where every request shows. It uses only a window that shows the app (path `/`),
and opens one when there is none. A notification of the same request replaces the
earlier one. The app closes those whose request no longer waits when it loads
the games, and the worker closes expired ones when the next one comes: a browser
allows no silent push to do it. A turn notification (`turn:<gameId>`) sounds
again when it replaces an earlier one, and is silent from 22:00 to 8:00 by the
clock of the device. Opening the game closes it. The news of a found opponent (`match:<gameId>`) stays
while the game is open and not yet seen. A relaxed game tells the server
when its page is hidden, so the player hears of the turn then too. The worker runs in a production build only, so
`npm run dev` offers no notifications.

## Layout

The modules of the app shell:

- `index.html` — the shell page: the `#root` element, with what shows before the
  script runs, the script `public/recover.js`, the links to `styles/tokens.css`
  and `styles/boot.css`, and the `src/main.tsx` module script.
- `public/recover.js` — starts the page again when the bundle or a style sheet
  did not load. See _A page that loads during a deploy_.
- `public/404.html` — what a path without a file shows, with a link to the app.
- `src/main.tsx` — the entry point. Puts the player client in
  `PlayerProvider` (see _Player client_) and the stats client in
  `StatsProvider` (see _Stats client_). Loads the Inter, Space Grotesk and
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
  waits for. See _Find a game_, _Table_ and _Account screens_.
- `src/screens/LoadingScreen.tsx` — what shows until the player is known. See
  _Sign-in_.
- `src/screens/SignInScreen.tsx` and `src/screens/UnreachableScreen.tsx` — what
  stands in for a route without a signed-in player. See _Sign-in_.
- `src/ui/BrandMark.tsx` — the mark of Milestones, on Home and on sign-in.
- `src/pwa/install.ts` and `src/pwa/InstallOffer.tsx` — the service worker
  registration and the way to install. See _Install on a phone_.
- `src/router.ts` — the hash router: `ROUTES`, `parseRoute`, `formatRoute`,
  `navigate` and `useRoute`. See _Routes_.
- `src/ui/AppFrame.tsx` — the phone frame: the content area and, with `tabs`,
  the bottom tab bar.
- `src/ui/useSizes.ts` — whether the window is wide, and the card and timer
  sizes. See _Wide window_.
- `src/ui/Dialog.module.css` — what makes a sheet a centered dialog in a wide
  window. See _Wide window_.
- `src/ui/TabBar.tsx` — the bottom tab bar: Play, Games, Friends, Stats.
- `src/ui/Avatar.tsx` — the avatar circle every screen shares: the initials on
  a player's avatar colour, at one of the design sizes.
- `src/ui/ListRow.tsx` — the list row the buddy and game rows share: an
  avatar, a title, a subtitle and an optional trailing element.
- `src/cards/Card.tsx` — the `Card` component and `cardLabel`. See _Cards_.
- `src/cards/Shapes.tsx` — the SVG marks `ColorShape`, `WildMark`,
  `StarMark`, `BlockMark` and `FlipMark`. See _Cards_.
- `src/screens/HomeScreen.tsx` — the home screen of `#/`: the player card,
  the mode picker and the ways to start a game. See _Find a game_.
- `src/screens/FindOpponent.tsx`, `src/screens/Searches.tsx` — the question
  before a search for a stranger, and the searches on Home and Games. See
  _Find an opponent_.
- `src/screens/SearchScreen.tsx`, `src/data/liveSearch.ts` — the search for a
  live game of `#/search`. See _Find an opponent_.
- `src/screens/Block.tsx`, `src/screens/Blocked.tsx` — blocking an opponent, and
  the list on Friends. See _Block_.
- `src/screens/modes.ts` — the three launch modes as screen data: `MODES`,
  `MODE_ORDER` and the `Mode` type.
- `src/screens/ProfileScreen.tsx` — the profile screen of `#/profile`: the
  player, the record per mode, the finishing games, the stats and account
  deletion. See _Account
  screens_.
- `src/screens/FriendsScreen.tsx` — the friends screen of `#/friends`. See
  _Friends_.
- `src/screens/AddFriend.tsx` — Add friend on the result and on each finished
  game. See _Friends_.
- `src/screens/BuddiesScreen.tsx` — the buddies screen of `#/buddies`: the
  invite panel, the buddy requests and the buddy list. See _Account screens_.
- `src/screens/ChallengeSheet.tsx` — the challenge sheet of
  `#/buddies?challenge=<id>`: the mode, the pace and the async time per turn.
  See _Account screens_.
- `src/screens/GamesScreen.tsx` — the My games screen of `#/games`: the
  relaxed, open and finished games. See _Account screens_.
- `src/screens/GameScreen.tsx` — the game on the server of `#/game/<id>`. See
  _Play a friend_.
- `src/screens/PaceChoice.tsx` — the pace of an invite. See _Invites_.
- `src/data/relaxed.ts` — the lists, time texts and last moves of
  [relaxed games](#relaxed-games).
- `src/screens/NameSheet.tsx` — the sheet that asks for the display name at the
  first sign-in and on the profile.
- `src/screens/DeleteAccountSheet.tsx` — the sheet that deletes the account.
  See _Deleting the account_.
- `src/screens/CardsScreen.tsx` — the card gallery of `#/cards`: one card per
  distinct face of the Classic and the Flip deck, built from the engine decks.
- `src/data/` — the data seam. `game.ts` defines the `GameClient` and
  `TableView` types the table screens read and the fake client; `serverGame.ts`
  is the client of a game on the server; `friendGame.ts` holds the name rule
  and creates a game; `api.ts` builds the same-origin HTTP and WebSocket URLs;
  `scenes.ts` holds the three
  scripted scenes (`standard-hand3`, `flip-wild`, `standard-win`);
  `account.ts` defines the `AccountClient` seam and the fake account data;
  `player.ts` is the player client; `stats.ts` is the stats client and
  `format.ts` shows its numbers.
  See _Player client_, _Stats client_, _Account data_ and _Game data_.
- `src/previews.ts` — `previewsEnabled()`. See _Hidden screens_.
- `src/screens/table/` — the table screens: `TableScreen.tsx` and its parts
  (`Board.tsx`, `Hand.tsx`, `ActionBar.tsx`, `LayDownSheet.tsx`,
  `LaidCards.tsx`, `TableMenu.tsx`, `ConnectionBanner.tsx`,
  `MilestonePanel.tsx`, `MilestoneTrail.tsx`, `FlipStatus.tsx`,
  `TurnTimer.tsx`, `TimerRing.tsx`, `handOrder.ts`, `useCardDrag.ts`). See
  _Table_.
- `src/screens/ResultScreen.tsx` — the result screen of `#/result`. See
  _Table_.
- `src/motion/` — the cards that travel on the table and the celebrations. See
  _Card motion_ and _Celebrations_.
- `src/sound/` — the sounds of a game and their switch. See _Sounds_.
- `src/ui/useCountdown.ts` — the hook that counts the seconds to a deadline.
- `src/styles/tokens.css` — the design tokens: the palette, fonts, radii and
  spacing of `DESIGN.md` section 11, and the card, sheet and marker colours of
  the design files.
- `scripts/screenshots.ts` — the Playwright screenshot script. See
  _Screenshots_.
- `e2e/two-tabs.spec.ts` and `playwright.config.ts` — the two-tab test. See
  _End-to-end test_.
- `vite.config.ts` — Vite with the React plugin; unit tests run in jsdom.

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
[Live games](#live-games)); without a known mode it opens home. The search
starts when the page opens. It has no `ROUTES` entry, because it needs the
server.

`#/game/<id>` opens a game on the server (see _Play a friend_). The id holds
only letters, digits, `_` and `-`; any other opens home. A game link adds
`mode`, `pace` (`live` or `relaxed`) and, for a race, `race=1`, see
[Game links](#game-links). It has no `ROUTES` entry, so the screenshot script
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
  its table and result, is not affected.
- Home has no **Challenge a buddy**. **Find an opponent**, **Play a friend** and
  **Play the bot** are the ways to start a game.

## Stats client

`src/data/stats.ts` is the seam to the numbers and the games of the signed-in
player. `stats()` and `games()` of a `StatsClient` answer null when signed out
(HTTP 401) and throw on any other failure, and so does `friends()`.
`acceptRematch(gameId)` and `declineRematch(gameId)` answer a
[rematch request](#rematch-requests); `askFriend(gameId)`, `acceptFriend(id)`
and `removeFriend(id)` of `src/data/friends.ts` are for [friends](#friends);
`sendInvite(mode, friendshipId)` and `endInvite(gameId)` of `src/data/invite.ts`
are for [invites](#invites). `search`, `stopSearch`, `block`, `blocks` and
`unblock`, of `src/data/search.ts`, are for [finding an
opponent](#find-an-opponent) and [blocking](#block):

| Method      | What it returns                                               |
| ----------- | ------------------------------------------------------------- |
| `stats()`   | `PlayerStats` of `GET /api/me/stats`                          |
| `games()`   | `MyGames` of `GET /api/me/games`: open, finished and requests |
| `friends()` | `MyFriends` of `GET /api/me/friends`                          |

Both types and their zod schemas are in `@milestones/protocol`;
`createStatsClient()` parses each reply with them (see [server.md](server.md)).
`createFakeStatsClient()` serves sample numbers and games, for `dev:fake` and the
screenshots. `src/main.tsx` picks one and puts it in `StatsProvider`.

`useStats()`, `useFriends()` and `useMyGames()` give a `Loaded` value: `loading`, `failed` or
`ready` with `data`. They load on every mount, so opening a screen shows fresh
data. A null answer calls `expire()`, which shows the sign-in screen.

`useMyGames()` also loads again every 10 seconds (`GAMES_REFRESH_MS`) while the
page is visible, every 30 seconds (`HIDDEN_REFRESH_MS`) while it is hidden, and
at once when it becomes visible again. Home, Games, Stats and Friends load them,
and so does a game on the server: its waiting page, its table and its result.
Loading again keeps what is shown, also when it fails.

Each answer sets the title of the browser tab: "(1) Milestones" while a turn of
a [relaxed game](#relaxed-games), an invite or a rematch request waits, with
their number, else "Milestones". The **Games** tab shows the number of relaxed
games that wait for you (`useWaitingCount()`, from the last answer).

### Invites

A player invites a friend to a game without a link (see [server.md](server.md),
_Game invites_).

**Sending.** **Play a friend** on Home always opens
`src/screens/FriendChoice.tsx` for the selected mode: the choice of the pace,
then the friends by name, each with **Invite**, and **Share a link** for
everybody else. Without friends it says "No friends yet. Share a link, or invite
a friend on the Friends page", with **Friends page**. When the friends did not
load it says so; the choice and the link still work. On Friends, **Invite** asks
for the pace and the mode. `src/data/useInvite.ts` sends the invite and opens
the waiting page. When none goes out, the screen says why: 5 open games, a
friendship that ended, or an open invite of that friend. While the invite or the
game for the link is on its way, the sheet cannot be closed. An invite that goes
out after the player left the screen is remembered too.

**Pace.** Both places have the choice of `src/screens/PaceChoice.tsx`:
**Live**, "You are both here. 60 seconds per turn.", or **Anytime**, "Play when
it suits you. Up to 3 days per turn.", a [relaxed game](#relaxed-games).
`src/data/pace.ts` remembers the last choice on the device; with blocked storage
it holds until a reload, and the first choice is **Live**. Both work by invite
and by link. The two names are `PACE_TEXT` of `@milestones/protocol`, which the
notifications use too.

**The Anytime tag.** `src/screens/GameName.tsx` names a game: the mode, " · Race"
for a race, and for a relaxed game between two players " · " and the tag, a
calendar mark with "Anytime" in `--color-anytime`, such as
"Express · Race · Anytime". Invites, the waiting page, Home, Games, the
table and its menu, the result and the rematch use it. A live game and a game
against the bot have no tag.

**Waiting.** The waiting page says "Waiting for <name>.", "<name> sees your
invite in Milestones.", the time left and **Cancel**, and shows no link. A No
reads "<name> cannot play now" and the end of the time "<name> did not answer",
both with **Invite <name> again** and **Home**. The server does not say whom a
game waits for, so `src/data/invite.ts` remembers the sent invites in
`localStorage`. In another browser the game shows the waiting screen with the
link, which nobody but the friend can use.

**Receiving.** An invite shows first in the region of the
[rematch requests](#rematch-requests) on Home, Games and Stats, alone in that
region on Friends, on the waiting page of another game and on the result of a
game on the server: "<name> invites
you", the mode, **Play** and **No thanks**. **Play** opens the game, whose page
takes the seat. With 5 open games it says so and keeps the invite. On the table
of a running game an invite is one line above the header, "<name> invites you ·
<mode>", with the tag for an Anytime invite (for example "Ana invites you ·
Flip · Anytime"), without
buttons.

### Relaxed games

A relaxed game with a friend is an open game with the pace `relaxed` that is not
against the bot. `src/data/relaxed.ts` splits and sorts them, formats the time
left and writes the line of last moves.

- **By link.** The waiting page of a link names the game, for example
  "Express · Anytime", says "The link works for 7 days. You can leave, your game
  waits here." and has **Cancel** and **Home**. The waiting page of a live link
  has the same **Cancel**, once the server gave the player a seat.
- **Stop a link.** **Cancel** on the waiting page of a link, and **Stop** under
  the row of a waiting link on Games, live or relaxed (`waits` of the open game),
  ask once: "Stop this game? The link no longer works." **Stop game** ends the
  game and frees its place; whoever opens the link then reads "This game is
  over". Both are `src/screens/EndGameButton.tsx`, which **Cancel** of an invite
  also uses, without the question, on the waiting page and under its row on
  Games.

- **Home** has a banner "Your turn against <name>" for each one that waits for
  you, first the one with the least time left, which waits longest. The banner
  names the game below, with the tag. Below **Play a friend** and **Play the
  bot**, "Anytime games: 2 wait for you" counts them and opens Games.
- **Games** lists them under **Your turn** and **Waiting**, each with the mode,
  the Anytime tag and the time left: whole days, hours on the last day, "Less than 1 hour left" or "Time is
  over". For an invite that is not accepted it is the time of the invite.
- **Waiting page.** It adds the game with its tag, the days left and **Home**.
- **Table.** `joined.relaxed` gives the view `relaxed`. The calm mark replaces
  the turn ring: "Your turn" or "<name>'s turn" with the time left, and no
  seconds. A disconnected opponent is not named. The header reads for
  example "Express · Anytime · Hand 1". The game menu shows the tag above "You
  can leave, your game waits here." and has **Home**.
- **After your turn** the step line says "<name> can play now. You can leave,
  your game waits here", and **Next: your turn against <name>** opens the next
  game that waits for you, when there is one.
- **Coming back**, a line says what the opponent did, from `lastMoves` of the
  first `state`: "Ben drew from the pile, laid down and discarded teal 7." Only
  a card that is still on top of the discard pile is named. The line goes when
  you end your turn or the opponent moves. The end of a hand shows its sheet.
- **Overdue.** Once the 3 days of the opponent are over, **End game** asks the
  same question as in a live game.
- **Result.** It has no **Avg turn** and no minutes, and says "Rematch: Express
  · Anytime". A rematch request and a ready rematch have the tag too.

### Rematch requests

A player who left a finished game answers a rematch request on Home, Games or
Stats. `src/screens/RematchRequests.tsx` shows the requests at the top of each,
from the `rematches` of that screen's `useMyGames()`, in a `role="status"`
region:

- "<name> wants a rematch", the mode, **Play** and **No thanks**. **Play**
  accepts and opens the new game. **No thanks** declines and removes the
  request. When the server starts no game, the screen says why.
- "<name> is ready for the rematch", the mode and **Play**, when the other
  player accepted while you were on another screen. Home then leaves that game
  out of its banner.

The server does not mark an open game as a rematch, so `src/data/rematch.ts`
keeps in `localStorage`, per player, the finished games you asked a rematch of
(for 20 minutes) and the games you saw dealt. An open game is ready when you did
not see it and it has the mode and opponent of a game you asked for, opened
after that game ended. Signing out clears this. It works in the browser that
asked.

`createFakeStatsClient()` serves one request, so `npm run dev:fake` shows it.

### Friends

A player adds the opponent of a game as a friend. `src/screens/AddFriend.tsx`
is on the result of a game on the server and on each finished game in My games:
**Add friend**, then "Request sent", or "Friends" when you are friends already.
What the two are comes from the `friend` of the finished game in
`useMyGames()`. An opponent without an account has no button. When nothing was
sent, a line says why: a failure, a limit ("You already have 100 friends",
"<name> already has 100 open requests") or a deleted account.

A request that waits for you shows on Home, Games and Stats, in the region of
the [rematch requests](#rematch-requests) and below them: "<name> wants to be
friends", **Accept** and **No thanks**. At a limit the request stays, and the
screen says who is at it.

`src/screens/FriendsScreen.tsx`, the Friends tab, lists the friends, who is
[online](#who-is-online) first and then by name.
**Invite** asks for the mode and sends an [invite](#invites).
**Remove friend** asks once: **Remove** ends the friendship, **Keep** does not.
Without friends it says "Add a friend after a game: tap Add friend on the
result."

**Friend links.** Above the list, also when it is empty, `InviteFriend.tsx` has
**Invite a friend**: each tap makes a new link, opens the share sheet with "Be my
friend on Milestones" and the link `#/friend/<code>`, or copies the link where
there is none, and a line says what happened. With 5 links that work it asks to
stop one first.

**Your links** below it has one row per working link, newest first, and is absent
without one: the name (or "Link of 24 December"), the time left and how many
friends joined. The **⋯** menu of a row has **Share** or **Copy**, **Rename**,
**7 more days** and **Stop**, which asks once. **Stop all links** shows with two
or more. `src/data/useFriendLinks.ts` loads the list, also every 30 seconds while
the page is visible, and drops a link when it ends.

`src/data/friendLink.ts` keeps the codes in `localStorage`, per player and by
link id. A device without the code says "Made on another device" and cannot
share the link. A code that an earlier version kept is matched to its link
through `POST /api/me/friend-links/own`.

`FriendLinkScreen.tsx` is the page behind the link: "<name> wants to be
friends", **Accept** (which leads to Friends) and **No thanks** (which leads to
Home and tells nobody). A link that is over or stopped, the own link, a
friendship that exists and a full list each have their own line. A signed-out
player signs in first and comes back to it: the route waits in `sessionStorage`,
so that the code is not in the address of the sign-in.

A session that ended shows the sign-in screen. `createFakeStatsClient()` serves
one request and two friends.

### Who is online

Friends and the choice of **Play a friend** mark a friend with a green dot and
"Online" or a gold dot and "In a game" (`src/ui/PresenceMark.tsx`), else with
nothing. `useFriends()` loads the friends again every 30 seconds
(`FRIENDS_REFRESH_MS`) while the page is visible and at once when it becomes
visible; a failed load keeps the list without the marks.

The other way round, `games()` of the stats client adds the header
`X-Milestones-Visible` while the page is visible, so Home, Games, Stats, Friends
and a game on the server give a sign of life (see
[server.md](server.md#who-is-online)). Stats has the switch "Show friends when I
am online", which `setShowOnline` of the player client stores on the server.

### Formats

`src/data/format.ts` turns the numbers into text. A null value shows as `–`.

| Function           | Shows                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `formatRate`       | a fraction as a whole percentage, `58%`                                                           |
| `formatStreak`     | `W3` or `L2`                                                                                      |
| `formatTurnTime`   | milliseconds as seconds with one decimal, `6.4 s`                                                 |
| `formatPerHand`    | a count with two decimals, `0.62`                                                                 |
| `formatPenalty`    | whole points, `18 pts`                                                                            |
| `formatReconnects` | `4 of 4`: reconnects of drops                                                                     |
| `formatEndedAt`    | `today`, `yesterday`, `N days ago`, or from 7 days the date, `3 Mar 2026`, in local calendar days |

## Account data

`src/data/account.ts` is the seam to the account data that is still made up: the
screens read it through one client, never through fetches of their own. The
numbers and games of the player come from the _Stats client_.

- `AccountClient` — the interface of the client: one method per piece of
  account data, listed below.
- `AccountContext` — the React context that carries the client.
  `AccountProvider` puts a client in the tree; `useAccount()` reads it and
  throws outside a provider. `App` creates the client once and wraps the app
  in `AccountProvider`.
- `createFakeAccountClient()` — the fake client. It serves the sample data
  of the account screens in `docs/design/`: one signed-in player, fictional
  buddies. Buddies have no server yet
  (DESIGN.md section 13).

### AccountClient

| Method            | What it returns                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `me()`            | the signed-in player as `Me`: name, initials and avatar color, rating, reliability, pace, games, win rate, streak, games played, region |
| `buddies()`       | the buddy list as `Buddy[]`: presence, status and the record against you                                                                |
| `buddyRequests()` | the incoming buddy requests as `BuddyRequest[]`, one player each                                                                        |
| `inviteCode()`    | the invite code the player shares, a string                                                                                             |

The screens read `me()` on Home and Profile (the avatar color only) and
`buddies()`, `buddyRequests()` and `inviteCode()` on Buddies and `buddies()` on
the Challenge sheet.

## Race

A race (DESIGN.md section 4) is an option of a game. The **Race** switch
(`src/screens/RaceSwitch.tsx`) stands below the modes on Home and in the invite
of Friends. It is off at first and stored on this device
(`src/data/race.ts`, `milestones.race`). `createGame` and `sendInvite` send
`race: true` when it is on.

`modeName(mode, race)` in `src/screens/modes.ts` names a game, "Express · Race",
and `GameName` adds the Anytime tag after it, "Express · Race · Anytime".
Home, the invites and rematch requests, the waiting page, Games, the table and
the result use it. The view and the lists carry the option. The waiting page
takes the mode from the list of open games or the remembered invite, and says
"Race" while it knows neither.

**Copy** of a race puts "Join my Milestones race: <link>" on the clipboard. A
normal game copies the link alone. Either link also says it to whoever opens it,
see [Game links](#game-links).

A race shows no points:

- The table header counts the milestones done, "You 3 · Ben 4".
- After your lay down the step line says that you are done while you wait for
  the other player and their time is not over. On your own turn it says how to
  end the turn. In a game over several days it keeps "You can leave, your game
  waits here."
- The hand-end sheet is titled "Both laid down" when the second lay down ended
  the hand, and lists only the next milestones.
- A lay down that ends the hand is celebrated over that sheet.
- The result says "You win the race!" or names the winner of the race.

## Game links

The link of the waiting page says what the game is:
`#/game/<id>?mode=<mode>&pace=<pace>&race=1`, with `race` only for a race. The
page takes these from the server, the list of open games or what the tab
remembers of the game it made (`src/data/friendGame.ts`). While it knows neither
the mode nor a race, the link is bare.

The words only show what the game is: the game itself decides. The router keeps
only known values and ignores the rest, and no text of the link is shown.

A link with a known mode or `race=1` opens `src/screens/InvitedScreen.tsx` before
the game: "You are invited to a game", the game such as "Express · Race ·
Anytime", "Live" for a live game, one line about a race when it is one, **Play** and **No thanks**. **Play**
opens `#/game/<id>`, which joins. **No thanks** opens Home and tells nobody. A
bare link, as made before these words, joins at once. A player whose open or
finished games list the game, such as the one who made it, never sees the page.

## Find a game

The way from the mode pick to the table starts on Home (`#/`). It reads the
account with `useAccount`, looks modes up in `MODES` from `src/screens/modes.ts` and moves
with `navigate` from `src/router.ts`.

### Home

`src/screens/HomeScreen.tsx`, the design of `docs/design/Home.dc.html`: the
player card, the mode picker, a banner and the ways to start a game. Without
previews, some of these are gone (see _Hidden screens_).

- The player card shows the name of the account and, from `useStats()`,
  **Games**, **Win rate** and **Streak**. Each shows `–` until the stats load.
  The avatar color comes from `account.me()`.
- The mode picker lists the three launch modes in `MODE_ORDER` (Express,
  Flip, Standard), each with its description and typical length. Express is
  selected by default, the mode the design mock opens with.
- The banners follow the open games of `useMyGames()`. Each
  [relaxed game](#relaxed-games) that waits for you has its own. Of the other
  open games, with one, "Back to your game with <opponent>" ("Back to your game"
  without a name) opens it, and with more, "You have N open games" opens
  `#/games`.
- **Find an opponent** asks first how to play, then searches for a stranger.
  See _Find an opponent_.
- **Challenge a buddy** opens Buddies, a preview.
- **Play a friend** always opens the choice of the pace and the friends to
  [invite](#invites). **Share a link** creates a game of the selected mode and
  pace on the server and opens it.
- **Play the bot**, beside it, does the same for a game against the bot. See
  _Play the bot_. **Find an opponent** has a row of its own above the two.
- In a low window (see _Low phone windows_) the player card makes room while
  there is news of a search.

### Play the bot

The first time, **Play the bot** opens a sheet, `src/screens/LevelSheet.tsx`,
that asks for the level: Easy, Normal or Hard. The device remembers the choice.
After that one tap starts the game, and **Bot level: <level> · Change** below
the button opens the sheet again; a change there starts no game. The app sends
`POST /api/games` with `mode`, `"opponent": "bot"` and `level` and opens
`#/game/<gameId>`. The server deals at once (see _The bot_ in
[server.md](server.md)), so there is no waiting screen: until the first state
arrives, the screen says "Opening your game…". The tab remembers that the game
is one against the bot for this. A refused start shows the same message on Home
as for **Play a friend**.

The seat of the bot, Milo, is marked `bot` in the server's messages, and the
view has `opponent.bot` and `opponent.level`. Everything that differs follows
from them:

- The table shows the level under the name of Milo, and Games shows it on open
  and finished games.

- Milo has its own avatar, `src/ui/BotAvatar.tsx`, with a small robot mark, on
  the table, the result and Games.
- The game has no turn timer: see _Table_. Nothing shows seconds, and nobody
  can end the game for the other.
- The game menu says "You can leave, your game waits here." and has **Home**.
  Home then says "Back to your game with Milo".
- The result has no **Add friend** and no strike. **Rematch** starts at once,
  because the bot agrees at once.
- Games lists the open game with "Your turn": while nobody watches, the bot
  plays its turn at once, so a listed game waits for the player. The list of
  the server does not say whose turn it is.
- Stats counts the games and wins against the bot in one line of their own,
  "Against the bot: 3 games · 1 win", and below it the wins per level, once
  there is such a game. The other
  numbers count games against people only.

### Play a friend

`src/data/friendGame.ts` holds the create request of the link. It sends
`POST /api/games` with the mode, and `"pace": "relaxed"` for a game over several
days, and opens `#/game/<gameId>`. The server
gives the seat to the signed-in player, under the name of the account.

When the server does not create the game, Home says "Could not create the game.
Try again." A player at the limit of open games (HTTP 409) reads "You already
have 5 open games. Finish one first."

`src/screens/GameScreen.tsx` is that route. It creates the server client with
the name of the account; a player without a seat joins as the second player.

- Before the deal of an [invite](#invites) this browser sent: the wait for that
  friend.
- Else before the deal of a game a search found (`src/data/found.ts` remembers it
  in the tab): "You play Ben", and a second after the server answered
  without cards also "Waiting for Ben…". No link, no **Copy**. An Anytime game that was found at once
  has no name until the server says it: "Opening your game…".
- Else until the server answers, in a tab that neither made the link nor sent the
  invite: "Opening your game…".
- Else before the deal, while the other seat is empty: **Waiting for your friend**,
  the [game link](#game-links) and **Copy**. When the other player is in the game but not
  connected: **Waiting for** their name, and the game starts when they are back. A
  refused join shows the reason instead.
- After the deal: the table. The lay-down sheet opens on the same route.
- After the game: the result with the numbers of your seat and without a
  rating, because a game with a friend is unrated. **Rematch** sends `rematch`; when the server names
  the new game, the tab opens it. When the server refuses the rematch, the
  screen says why and **Rematch** is free again.

### Find an opponent

A search for a stranger (DESIGN.md section 8), of the selected mode and with
the switch **Race**. The sheet of `src/screens/FindOpponent.tsx` first asks the
way to play, **Live** or **Anytime**, with the last choice marked. It is the
choice of **Play a friend** (`milestones.pace`), so Live at first. The sheet
says what happens, with **Search** and **Cancel**.

#### Live games

**Search** opens `#/search`, `src/screens/SearchScreen.tsx`, after
`docs/design/Searching.dc.html` and `MatchFound.dc.html`, without the tab bar.
`src/data/liveSearch.ts` holds the WebSocket of
[`GET /api/search/live`](server.md#get-apisearchlivemodemoderace1levellevel),
with the level of the bot when the player chose one.

| Moment                  | The page shows                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Searching               | the mode and race, a ring that fills in 60 seconds, the time waited, "If nobody is there within a minute, you play Milo, the bot", **Cancel**                         |
| A match                 | "You play Mia", with a sound and a short vibration when these are on; **Cancel** until the cards are dealt; after 1.5 seconds the table                               |
| Nobody after 60 seconds | "Nobody is searching right now. You play Milo, the bot.", the bot avatar, **Search again** and **Cancel**; after 3 seconds the game starts                            |
| The other did not join  | "Your opponent did not come. We search on", and the ring goes on with the time already waited                                                                         |
| The connection dropped  | "The connection dropped. We connect again.", until the server answers again; also after a match, until the cards are dealt                                            |
| The search ended        | "You did not join in time.", "Could not search. Try again." or that another tab searches, with **Search again** and **Home**; at 5 open games the limit, and **Home** |

The page joins the matched game itself and keeps the search socket open until
the first state of the game, as the server asks: only then can it say that the
other one did not come. A page in the background names the match in the title of
its tab ("You play Mia · Milestones") and opens the table once the player is
back. There is no vibration with reduced motion or with "Motion and vibration"
off, and the ring then steps each second instead of moving.

Leaving the page stops the search, and a notice says so for 5 seconds. **Cancel**
goes Home. Back from the table does not return to the search. A search that
stops while the connection is gone connects once more and closes normally, so
that the server ends it too; it tries for 60 seconds.

#### Anytime games

While a request is on its way, **Cancel** and Escape do nothing. While
notifications of this device are `off`, the sheet also offers **Turn on
notifications**, once per visit of the tab.

**Search** sends `POST /api/search`. When somebody was waiting, the game opens at
once. Otherwise the search waits and `src/screens/Searches.tsx` shows it on Home
and Games:

| News                                                   | Buttons                         |
| ------------------------------------------------------ | ------------------------------- |
| Looking for an opponent · Express · Anytime            | **Stop**                        |
| Your game against Mia has started                      | **Play**                        |
| Nobody wanted to play Express this week. Search again? | **Search again**, **No thanks** |

A search that does not start says why in the sheet: the limit of 5 open games,
which counts waiting searches too, or "Could not search. Try again."

The server lists only the searches that wait. So this browser remembers them
(`milestones.search.<playerId>`, `src/data/search.ts`). `followSearches` reads
what became of one that is gone: a new Anytime game of its mode that the player
has not seen is the found one; a finished one that was dealt after the search was
asked for means that it was found too; after 7 days without one, nobody came; else it was
stopped elsewhere and is forgotten.

Games against a stranger look like other Anytime games.

### Block

A game against a person has **Block <name>** in the menu of the table and on the
result. It asks once: "You will not meet <name> again, and <name> is not told."
The Friends screen lists **Blocked**, only when there is one, each with
**Unblock**. The menu and the result remember a block for the tab
(`milestones.blocked`); an unblock forgets them all.

## Game data

`src/data/game.ts` is the seam between the table screens and the game: every
table screen reads one `GameClient`. It has two implementations: the fake
client, driven by the scripted scenes of `src/data/scenes.ts`, behind
`#/table` and `#/result`, and the server client of `src/data/serverGame.ts`,
behind `#/game/<id>`.

### GameClient

The one interface every table screen reads:

| Method                                               | What it does                                                                                                                                                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view()`                                             | the current `TableView`, the same object until the next change                                                                                                                                                                        |
| `subscribe(listener)`                                | registers a listener for the next change and returns the removal                                                                                                                                                                      |
| `draw(source)`                                       | draws one card, only in the draw step; `'pile'` takes the next scripted card into the hand, `'discard'` takes the discard top. Ignored otherwise.                                                                                     |
| `discard(cardId)`                                    | discards a card from the hand onto the discard top, only in the play step and when the card is in the hand. Ignored otherwise.                                                                                                        |
| `layDown(groups)`                                    | lays down the milestone: one group per requirement, each checked with `formMeld`. Returns a `Result<void, LayDownError>`.                                                                                                             |
| `takeBack()`                                         | takes back the lay down of this turn, with the cards added since. Ignored unless `you.takeBack` is there in the play step.                                                                                                            |
| `changeLayDown(groups)`                              | `takeBack` and `layDown` in one step, checked like `layDown`.                                                                                                                                                                         |
| `hit(cardId, owner, meldIndex, end?, secondCardId?)` | adds a hand card, or with `secondCardId` a pair, to a laid-down meld, yours (`owner` 0) or the opponent's (1), only in the play step and after your lay down. `end`, `'low'` or `'high'`, picks the end of a run. Returns a `Result`. |
| `resign()`                                           | gives up the game, the opponent wins. Ignored when the game is over.                                                                                                                                                                  |
| `arrangement()`                                      | the card ids per requirement that the lay-down sheet's Auto-arrange fills from, or null                                                                                                                                               |
| `result()`                                           | the `GameResult` end state of the game, or null while the game runs                                                                                                                                                                   |
| `closeHandSummary()`                                 | drops `handSummary` from the view, on this device only                                                                                                                                                                                |

`createFakeGameClient(sceneId)` builds the fake client for a scene; an
unknown scene id throws.

### createServerGameClient

`createServerGameClient(gameId, playerId, name, checkSession, socketFactory?)` builds the client of one
game on the server. It opens a WebSocket to `/api/games/<gameId>` and speaks
the messages of `@milestones/protocol` (see [server.md](server.md)). A test
passes a fake socket as `socketFactory`. The server is authoritative:

- `draw`, `discard`, `layDown`, `hit` and `resign` send a message. The view
  changes when the server sends the new state.
- `layDown` and `hit` first check the move with the engine and return the error
  without sending. When the message cannot be sent, they answer `wrong-step`.
- `arrangement()` comes from the engine's hand planner (`planMilestone`), not
  from a script.
- `lastEvent` describes the last event, or holds the text of the last error.
- `handSummary` is set when the events of a change hold `handEnded` and
  `handStarted`, once the state of the next hand is here (see _Hand-end
  sheet_). The points and who advances come from the event, the totals and
  milestones from that state; the app counts nothing. A `state` with
  `lastHandEnd`, sent on a join, sets it too, so it comes back after a reload
  or a reconnect. `closeHandSummary` keeps the number of the closed hand in
  `localStorage` under `milestones.closedHand.<playerId>.<gameId>`, and that
  hand does not show again, also in a new tab. The entry is removed once the
  client gets `gameOver` or `expired`, so it stays until the player opens an
  ended game. With blocked storage the game goes on, and a reload can show a
  closed sheet again.
- `result()` is set by `gameOver`. It has no rating. Its four KPI tiles come
  from the `summary` of the message: **Avg turn** (the mean of `turnMs`, shown
  by `formatTurnTime`), **Milestones**, **Hits** and **Blocks played**.

`ServerGameClient` adds what only a real game has: `dealt()`, true once the
first state arrived, `rematch()` and `close()`, which closes the socket for
good.

The rules of the seam, for both clients:

- Never mutate a view: every change produces a new `TableView` object and
  notifies the subscribers.
- Calls in the wrong step are ignored; they never throw. `layDown` is the one
  method that answers a refusal: it returns an `err` with a `LayDownError`
  that names the failed group — the index of the group, or `-1` when the
  whole call was refused before any group was checked — and its `MeldError`
  or refusal code (`wrong-step`, `already-laid-down`, `unknown-card`,
  `unknown-milestone`, `wrong-group-count`, `too-many-groups`). `hit` answers a
  refusal too, with the engine's `HitError`, `wrong-step`,
  `must-lay-down-first` or `unknown-card`.

### TableView, GameContext and useGameView

`TableView` is everything one table screen renders: the mode and hand
number, the turn `step` (`'draw'`, `'play'` or `'done'`), the timer
(`secondsLeft` of `secondsTotal`), the `side` in play for Flip, the local
player as `YouView` (name, penalty points, milestone, hand, melds, laid
Down, and the `progress` of the milestone), the opponent as `OpponentView`
(the same plus the rating, the avatar colour, the hidden hand only as
`handCount`, and Flip's `otherSide`), the draw count, Flip's
`drawTopOtherSide` — the other side of the draw pile's top card, as a face
only, the way the engine's `PlayerView` keeps the pile's ids and order hidden
— the discard top and count, the card drawn this turn (`drawnCardId`) and the
`lastEvent` text. It also carries the turn `deadline` (epoch milliseconds, or
null), `paused` and `connection`: whether you and the opponent are connected.
`handSummary` is the hand that just ended, or null.
The fake client reports both connected. The server has no pause, so the server
client reports `paused: false`.

`YouView.progress` is a `MilestoneProgress`: the milestone number and the
number of milestones the profile holds, the milestone label, one group per
requirement (the `MeldRequirement` and the `have` cards of the hand the plan
places in it) and the `away` cards still missing. The client works it out on
every view with the engine's hand planner (`planMilestone`), which assigns
the hand's cards across the requirements so no card counts toward more than
one group. The screens never apply the fitting rules themselves: the planner
is the one place that knows which cards satisfy which requirement, so the
progress follows the hand on every draw and discard and cannot drift from the
engine.

`GameContext` carries the client of the game being played, null outside a
game. `TableScreen` puts the scene's client in a provider. `useGameView()`
reads the current view through `useSyncExternalStore` and re-renders on
every change; it throws outside a provider with a client.

### Scenes

`SCENES` in `src/data/scenes.ts` maps every scene id to a factory that
returns a `SceneData`: everything the fake client needs to start a table.
Seven scenes exist:

- `standard-hand3` — the standard table of `docs/design/Main.dc.html`:
  Standard, hand 3, step draw, with a scripted draw order whose first card
  completes the set of 4, and the scripted arrangement the lay-down sheet
  opens with.
- `flip-wild` — the Flip table of `docs/design/Flip.dc.html`: the wild side
  in play, your wild-side hand, the other side of the opponent's hand and
  the other side of the draw pile's top card (`drawTopOtherSide`, a teal 9).
- `standard-win` — the end state of the result screen: a finished Standard
  game with its `GameResult`.
- `standard-late` and `standard-waiting` — the waiting state of
  `standard-hand3` (see _Waiting_): your time is over, or that of the
  opponent. In `standard-waiting`, **End game** ends the fake game.
- `standard-hand-won` and `standard-hand-lost` — `standard-hand3` with the
  _Hand-end sheet_ open: you went out, or the opponent did. The table behind
  it is that of `standard-hand3`.

Scenes are built from real engine cards (`createDeck`, `faceOf`,
`formMeld`), so a scene whose cards do not form the melds it claims fails to
load instead of drawing a wrong table.

To add a scene, write a factory that returns a `SceneData` — mode, hand
number, step, timer, side, the `you` and `opponent` views, `drawCount`,
`drawTopOtherSide` (or null), the `scriptedDraws` order, the `discardPile`,
the `arrangement` (or null) and the `result` (or null) — and register its id
in `SCENES`. Open it with
`#/table?scene=<id>`. The `arrangement` is the scripted placement of hand
cards into the milestone's requirement groups, one list of card ids per
requirement in order; ids of cards not in the hand, a scripted draw for
example, are skipped when the sheet applies it.

## Table

The two screens of a running game: the table and the result. On `#/table` and
`#/result`, `TableScreen` and `ResultScreen` build one fake client per scene;
on `#/game/<id>`, `GameScreen` uses the server client. Either way the client
sits in a `GameContext.Provider` for the table, and every part reads the view
with `useGameView()`. Both table routes draw `AppFrame` without the tab bar.

### TableScreen

`src/screens/table/TableScreen.tsx`: the `Board` at the top and the hand
slot at the bottom, both drawn by `TableBody`, which the game route uses too.
The hand slot holds the milestone panel, the meld area,
the hand and the action bar, and owns the selection the hand and the action
bar share; the `key` of the scene resets it when the scene changes, and a
selection that left the hand, by a discard or a lay down, is gone. The meld
area shows the laid-down melds as small cards, or the hint "Lay down your
milestone to play cards here" before the lay down. The `sheet` parameter
`laydown` opens the lay-down sheet over the dimmed table. Once the client
reports a `result()`, after a resign for example, the screen shows that
game's result (see _Result_) in place of the table. The address stays
`#/table`.

The milestone panel (`MilestonePanel.tsx`) shows the milestone in progress
and how many cards are away (`Ready to lay down`, `1 card away`, `N cards
away`, `Laid down`); the ready words are green — the #6FE0B0 token of
docs/design/Flip.dc.html — the other away states keep the gold of
Main.dc.html. It draws the progress the client reports on the view
(`view.you.progress`), worked out by the engine's hand planner from the hand,
so it holds no rule of its own and updates live when the player draws or
discards. One have/need chip per group — the requirement in words, from
`requirementLabel`, and `have` of its size — the milestone label and the
trail complete the panel — except on the Flip table, where
docs/design/Flip.dc.html draws the panel without the chips and the trail
(`showProgress={false}`). On the wild side a note under the requirement:
"Wild side: pick the color when you lay the cards down."

### Board

`Board.tsx`, the middle of the table of `docs/design/Main.dc.html`:

- The header: the mode name and hand number, the points line ("You 20 pts ·
  Mira 35 pts"), the `FlipStatus` banner (see _Flip_) and the game menu (see
  _Resign_).
- Under the header, the connection banner (see _Connection banner_).
- The opponent strip: the avatar with the initials, in the avatar colour of
  the view, the name and rating (no rating in a server game) — or the card count in Flip, as
  docs/design/Flip.dc.html draws it — the
  milestone with its label and "laid down", and the hidden hand as card
  backs — or, in Flip, the other side of the opponent's hand as real cards,
  drawn on the side not in play. Below, the laid-down melds and the
  milestone trail.
- The piles around the turn timer: the draw pile and the discard pile as
  buttons, enabled only in the draw step, calling `draw('pile')` and
  `draw('discard')`. The discard pile is also disabled when it is empty or the
  engine says its top card cannot be taken (`canTakeDiscard`). A pile that can
  be tapped has a gold edge. In the play step with a card selected, the discard
  pile instead takes that card: it has a coral edge, and a tap discards, like
  **Discard**. The second tap of a double tap is ignored there, so a double tap
  that drew from the pile discards nothing. The draw pile names the cards left; in Flip it draws
  the other side of its top card (`drawTopOtherSide`) face up instead of the
  card back, with the "other side shown" label under it (DESIGN.md 5).
  The discard pile draws its top card and names it with `cardLabel`. The
  `TimerRing` shows the time left as a gold ring, labelled "Your turn", or
  with the opponent's first name ("Mira's turn") when the view's `step` is
  `'done'`. `TurnTimer` feeds it: it
  counts down to the view's `deadline`, holds while `paused`, and without a
  deadline, as in a scene, shows `secondsLeft` as it is. Against the bot it
  shows a calm mark of the same size in place of the ring: "Your turn" or "Milo
  is playing". Under the piles, the `lastEvent` text.

### Waiting

A live turn has 60 seconds (DESIGN.md 6). When the view's `deadline` passes,
nothing happens by itself and the table shows that the game waits:

- The turn ring is full, in a calm colour, and says "Waiting". On your own turn
  the ring stands out in its last 15 seconds.
- On your turn the step line adds "Take your time, but <opponent> may now end
  the game" ("Your time is up: <opponent> may now end the game" in a
  [relaxed game](#relaxed-games)). Everything still works.
- On the opponent's turn the step line says "<opponent> has not played for a
  while" and `ClaimTimeout.tsx`, below it, offers **End game**. It asks once,
  "End the game? You win, and <opponent> gets a strike for not responding.",
  with **End game** and **Keep waiting**, and then calls `claimTimeout`. The
  server decides; a refused claim leaves the game open. The offer and the
  question are gone as soon as the opponent moves, and while your own
  connection is lost.

The app only compares the time of the state with its clock; the server decides
whether the game can be ended. The fake client shows both sides:
`#/table?scene=standard-late` and `#/table?scene=standard-waiting`.

### Step line

`StepLine.tsx`, below the piles, says what to do now (`role="status"`, so a
screen reader reads each new text). It derives the text from the view and the
engine's answers:

| When                                     | Text                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Draw step                                | Draw a card: tap the draw pile or the discard pile                                                 |
| Draw step, discard pile cannot be taken  | Draw a card: tap the draw pile                                                                     |
| Play step                                | Tap a card, then Discard to end your turn                                                          |
| Draw step, milestone ready               | Draw a card first, then you can lay down your milestone                                            |
| Play step, milestone ready               | Your milestone is ready: tap Lay down                                                              |
| Play step, laid down, a card fits a meld | Your milestone is down: tap a card to add it to a highlighted meld, or Discard it to end your turn |
| Play step, laid down, no card fits       | Your milestone is down. Tap a card, then Discard to end your turn                                  |
| Last card, it fits a meld                | Last card: add it to a highlighted meld or Discard it. Either one ends the hand                    |
| Last card, no card fits                  | Last card: tap it, then Discard to end the hand                                                    |
| Not your turn                            | <opponent> is playing                                                                              |

While the lay down of this turn can be changed, and the hand has more than the
last card or pair, the line reads "Your milestone is down. You can still change
it until you discard."

Once the time of the turn is over, the line says more; see _Waiting_.

A tap on a hand card in the draw step selects it and frames the line in gold,
with a short flash. Outside your turn the hand cards are disabled and none
shows as selected.

### Hand

`Hand.tsx`: the player's cards, 52 px on a phone, overlapping so a full hand
of twelve fits the 390 px reference screen (for the wide window, see _Wide
window_). The card drawn this turn
(`drawnCardId`) is raised; tapping a card selects it and lifts it. With a mouse,
the card under the pointer rises a little.

The hand is sorted (`handOrder.ts`, a pure function over the faces of the side
in play): by number, then color (amber, teal, violet, coral), or by color, then
number. Wild cards and then blocks stand at the right. The numbers of the Flip
wild side have no color, so both orders sort them by number. The button at the
hand ("Sorted by number" or "Sorted by color") switches. The device keeps the
choice; with a blocked storage it holds until the page closes. The drawn card
stays raised at its sorted place, and the lay-down sheet uses the same order.

#### Dragging

A hand card can be dragged with a finger or the mouse to the discard pile or to
a group that takes it (`useCardDrag.ts`). Taps and the keyboard work as without
it, and dragging adds no rule:

- A press that moves less than 9 px stays a tap.
- A drag selects the card as a tap does, so the same targets light up, also
  **Low**, **High** and the pair targets. Before the draw, the step line
  flashes. In the turn of the opponent nothing moves.
- A drop on a target (`data-drop`) clicks it. A drop elsewhere or a cancelled
  touch brings the card back.
- A press on a card neither scrolls nor selects text (`touch-action: none`).
  The rest of the page scrolls as before, so a target outside a small screen is
  scrolled into view before the drag.

A card that can be used now has a small gold pointer above it, and its name
ends in ", can be used". `usableCards.ts` takes every answer from the engine:

- Before the lay down, when the hand can complete the milestone, in the draw
  and the play step: the cards of the planner's arrangement
  (`you.progress.ready`).
- After the lay down, in your play step: the cards that fit a meld of either
  player (`canHit`).
- In the turn of the opponent: none.

The lay-down sheet marks hand cards too, see _Lay-down sheet_.

### Actions

`ActionBar.tsx`, the bottom of the hand slot: after the lay down of this turn,
while `you.takeBack` is there, **Lay down** reads **Change** and opens the same
sheet. **Lay down** opens the
lay-down sheet (the table route with `sheet=laydown`), enabled in the play
step before the milestone is laid down, with the ring of the sheet's button
while the hand can complete the milestone; **Discard <card>** discards the
selected card, enabled in the play step with a selection, and only then does
the label name the card with `cardLabel`. A disabled button has no fill and a
dashed edge in every mode. In every mode **Lay down** is the gold primary
button while the hand can complete the milestone in the play step
(`you.progress.away` is 0); otherwise **Discard** is the gold one and **Lay
down** stays available, but quiet.

### Hit

After your lay down, in the play step, select a hand card: every meld it can
join, yours or the opponent's, becomes a button ("Hit your meld 1", "Hit Mira's
meld 2"). Where the two ends of a run give different runs, **Low** and **High**
buttons pick the end, and name the number the Wild takes there ("Low · 5",
"High · 8"). A Wild in a laid-down run shows its number, small and in gold, and
is named "wild as 8"; `runNumbers.ts` reads it from the meld: from the start in a
run, and from the cards around the Wild in a run of pairs, where a number can be
there more than twice. `LaidCards.tsx` asks the engine (`canHit`, `hit`) which
melds take the card, and a tap calls `client.hit`. A refused hit shows its
reason above the hand until you select a card. A hit that empties your hand
goes out, with no discard.

A run of pairs also gets a target at the end where a pair of the next number
joins, when the selected card has a partner for it in the hand. Its text says
what a tap adds: "Both 11s", or "11 + Wild" when only a wild can be the partner.
The engine's `pairHits` picks the partner. Cards of such a pair are marked as
usable. With two cards left that form such a pair, the step line says that
adding both ends the hand.

### Resign

`TableMenu.tsx`, the **Game menu** button of the header, has the switch
**Sound** (see _Sounds_) and the entry **Resign**. It opens a sheet, "Resign this game?", with **Resign** and **Keep
playing**. Focus starts on Keep playing, and Escape keeps playing. **Resign**
calls `client.resign()`; the result follows. Against the bot the menu also has
a line that the game can be left and waits, and **Home**. Against a person it
has **Block <name>** (see _Block_).

### Quick reactions

In a game on the server against a person, `GameScreen` provides
`ReactionContext` (`src/data/reactions.ts`, with the six emoji and their names);
without it, as against the bot and on `#/table` and `#/result`, nothing of this
shows.

- `ReactionButton.tsx`, **Send a reaction**, opens the six; a tap sends one and
  closes them. On the table it takes the room left of the titles in the header
  and shows your avatar, so it covers no card and adds no height. The
  _Hand-end sheet_ has one too. The result screen has one in its top left
  corner while both players are connected.
- `ReactionPopups.tsx` shows a reaction large for 2 seconds beside the avatar
  of its sender (`data-reaction-anchor`), one per player, and a screen reader
  reads "Ben: clapping". It takes no tap. Without motion (reduced motion, or
  the switch on Stats) it only appears and goes.
- **Hide reactions** in the game menu hides those of the opponent; **Show
  reactions** brings them back. The choice stays on this device
  (`milestones.hideReactions` in `localStorage`).

The server client has `react(id)` and `onReaction(listener)`; a reaction makes
no new view of the table.

### Connection banner

`ConnectionBanner.tsx` shows under the header while a player is not connected,
and nothing otherwise:

- "Reconnecting…" while your own client is not connected. It stays after the
  client gave up.
- "<opponent> disconnected" while the opponent is away for more than a second
  (at once on the result), so that a page that changes its socket, as at the start
  of a game, shows nothing. A disconnect ends
  nothing, so there is no countdown.

### Hand-end sheet

`HandEndSheet.tsx`, a bottom sheet over the table while the view has a
`handSummary`, that is after each hand but the last. After the last hand the
result screen comes instead.

A player who was away when the hand ended sees the sheet when they come back.
After a reload or a reconnect it comes back until this player closes it. When
two hands ended while away, only the last one shows.

- The title says how the hand ended: "You went out", "<opponent> went out" or
  "The draw pile ran out". A line explains it; after a lay down or a hit it
  says that no discard is needed.
- One row per player: the penalty points of the hand, the total, and
  "Milestone N next" or "Milestone N again". In a sudden-death hand both read
  "again".
- Who starts the next hand, and "It is your turn." once it is.
- **Next hand**, Escape and a tap beside the sheet close it, on this device
  only. It never closes by itself, and the other player can play while it is
  open.

Focus moves into the sheet and stays there, as in the _Lay-down sheet_; both
use `src/ui/useSheetFocus.ts`. The fake client shows it with
`#/table?scene=standard-hand-won` and `#/table?scene=standard-hand-lost`.

### Lay-down sheet

`LayDownSheet.tsx`, opened with `sheet=laydown`: a bottom sheet over the
dimmed table of `docs/design/LayDown.dc.html`, one row per requirement of
the milestone with its status. The assembly is local state: tapping a hand
card adds it to the highlighted group, tapping a card in a group returns it
to the hand, and Close, a lay down or Escape drops it all. **Auto-arrange**
fills the groups from `client.arrangement()`; **Lay down** calls
`client.layDown` and returns to the table when it succeeds. Focus moves into
the sheet when it opens and Tab wraps inside it, so the dimmed table stays
out of reach.

As **Change** the sheet opens with the groups as they were laid down and every
other card of `handBeforeLayDown` in the hand, also those added to melds since,
and then says "The cards you added this turn come back to your hand." **Lay
down** calls `client.changeLayDown`, **Take back** calls `client.takeBack`, and
Close changes nothing.

The cards of a ready run lie in its order, each Wild with the number it stands
for. When the cards allow more than one run (the engine's `possibleStarts`),
the group asks "Where does the wild go?" (or "Where do the wilds go?") with one
button per run, such as "5 6 7" and "6 7 8"; the chosen one has a check mark
and a heavier edge. The lowest run counts at first. A choice stays while the
cards allow it, a number card that extends only one of the runs selects that
run, **Change** opens on the run as laid, and **Lay down** sends the start of
each run.

The first group that is not complete is highlighted when the sheet opens. A
tap or an Auto-arrange that completes the highlighted group moves the
highlight to the next group that is not; a complete group picked by hand keeps
the highlight, so it can take extra cards where the rules allow it. When a card
leaves another complete group and opens it, the highlight moves from the
complete group to that one; an incomplete group keeps the highlight.

With every group complete, each hand card that still fits a group (`formMeld`)
is marked as in the _Hand_. A tap on it puts it in the highlighted group when
it fits there, else in the first group that it fits. No card is added by
itself, also not by Auto-arrange.

The line at the top (`role="status"`) says where the milestone stands:

| When                                 | Text                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Every group, and a card still fits   | Your milestone is complete. You can add the marked cards too, or press Lay down.                  |
| Every group forms its meld           | Your milestone is complete. Press Lay down.                                                       |
| The hand can complete it, groups not | Your cards can complete this milestone. Fill every group, then press Lay down.                    |
| The hand cannot complete it          | Not complete yet: you still need cards for 2 sets of 3. Close this sheet to go back to the table. |

The missing part comes from the engine's planner (`you.progress`). With every
group complete, **Lay down** carries a ring so it stands out.

**Auto-arrange** applies an arrangement only when it completes the milestone,
or when it only adds cards to the groups. When it finds no complete one, it
says "Auto-arrange found no way to complete the milestone. Your placed cards
stay where they are." (`role="status"`).

`groupStatus` gives each group its status line. A ready group names the meld
("Ready · 7s", "Ready · 3 to 6", "Ready · amber", "Ready · 3 pairs"); a
short group names the cards it still needs ("Needs a 7", "Needs 2 more
cards", and for a short run "Needs a 6 or a Wild"); every other failure
takes its text from `MELD_ERROR_TEXT`, one English text per `MeldError`
member. The table is typed with `satisfies Record<MeldError, string>`, so a
new `MeldError` member fails the type check until it gets a text here:

| `MeldError`       | Text                                |
| ----------------- | ----------------------------------- |
| `too-few-cards`   | Needs more cards                    |
| `contains-block`  | A block can never be part of a meld |
| `no-number-card`  | Needs at least one number card      |
| `mixed-values`    | The number cards do not match       |
| `mixed-colors`    | The colors do not match             |
| `wrong-parity`    | A number has the wrong odd or even  |
| `duplicate-value` | Two number cards share a value      |
| `not-consecutive` | The numbers do not form a run       |
| `out-of-range`    | The run does not fit 1 to 12        |
| `not-pairs`       | The cards do not form pairs         |

### Flip

`FlipStatus.tsx`: only the Flip profile ever reaches the wild side, so the
banner draws there and nowhere else — a gold "WILD SIDE" pill with the flip
mark in the header. The `lastEvent` of the hand ("Mira flipped it") rides in
the banner's accessible name, and the event itself lies on the discard pile
as text under it. With the wild side in play, the opponent strip shows the
other side of the opponent's hand (`otherSide`) and the card count beside
the name, the draw pile shows the other side of its top card
(`drawTopOtherSide`) face up, and the milestone panel carries the wild-side
note without the group chips and the trail.

### Card motion

Cards travel on the table instead of jumping. `motions.ts` of `src/motion/`
holds pure functions: given the view and the card positions before and after a
change, they say which card flies from where. `useCardMotion.ts` does the DOM
work with the Web Animations API. `GameScreen` and `TableScreen` call the hook,
above `TableBody`, which every hand draws anew.

The hook finds a card by `data-card` (the `motion` prop of `Card`) and its place
by the `data-zone` around it. It measures when the client reports a change,
before React draws it, and again after.

| Change                              | What moves                                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| You draw from the draw pile         | to its place in the hand, turning over, 520 ms; in Flip it starts with the side the pile shows              |
| You draw from the discard pile      | straight to the hand, 520 ms                                                                                |
| You discard, lay down or add a card | from the hand to the place, 420 ms                                                                          |
| The opponent draws                  | from the pile to their cards, 520 ms                                                                        |
| The opponent plays a card           | from the last of their cards, turning over, 420 ms                                                          |
| Cards stay in their place           | they close the gap in 260 ms                                                                                |
| A new hand                          | dealt from the draw pile, 60 ms apart, to both players; with a _Hand-end sheet_ open, once the sheet closes |
| Flip changes the side               | the cards on the table turn over                                                                            |

The rules of all motion:

- It follows the view. It changes no rule and no state.
- A copy flies in a layer above the table and below the sheets. The real card is
  in its place, transparent until the copy lands, so a tap works at once. The
  layer is `aria-hidden` and `inert`, and takes no tap.
- The move that ends a hand has no place in the new hand. The cards of the
  player who went out leave the old table for the discard pile or the melds
  (`finalMove`), above the sheet of that hand. `meldOwner` of the hand summary
  says whose melds a hit joined. The move that ends a game still lands when the
  result has taken the place of the table.
- The cards of the opponent's other side are followed by their face, because
  their ids only count places.
- A card that was dragged to a target travels from where it was let go
  (`holdCard`). A card that comes back glides to its place in 260 ms.
- A change that moves a card drops what still runs; nothing is queued.
- A first load, a hidden browser tab, `prefers-reduced-motion` and the switch
  _Motion and vibration_ show the table without motion.
- No inline `<style>` and no `style` attribute in the markup: the
  Content-Security-Policy stays as it is.

Selecting a card lifts it smoothly (`Card.module.css`).

### Celebrations

The big moments of a game are felt. `useCardMotion` asks `momentsBetween`
(`src/motion/moments.ts`) what a change of the view brought, and
`celebrate.ts` shows it.

| Moment                 | What shows                                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| You lay down           | a burst of the four card shapes and "Milestone 4!" above your cards; the segment of your trail fills                                   |
| The opponent lays down | "Laid down" at their milestone trail; its segment fills                                                                                |
| A block                | "Blocked!" at the opponent, or "You are blocked" at your hand, with a short shake                                                      |
| Your turn comes        | the timer ring (against the bot, the turn mark) pulses once and a phone vibrates for 35 ms, only when the browser allows it            |
| A hand ends            | the points of the _Hand-end sheet_ count up in 850 ms (`CountUp.tsx`); screen readers get the exact number only                        |
| You win                | three bursts from the trophy of the result. A loss, or a game that was over when this device opened it (`GameResult.replay`), has none |

- A player is celebrated for a lay down once per hand: not again after a change
  or a take back. The other player sees the cards go back to the hand and come
  again, and the line "<name> changed the cards on the table".
- A label lasts 1.2 s and is smaller on a phone. `freeSpot` puts it at the free
  place nearest to its anchor, so it covers no card and no button; with no free
  place or with a dialog open it is left out. It also keeps out of the room
  that a card of the hand lifts into when it is selected or under a mouse. It
  goes when the hand ends, when the screen changes, when the window resizes or
  scrolls, and when a card or a button comes to lie under it. A resize or
  scroll stops nothing else: a moment that still waits shows.
- A moment shows once. The first view of a table, after a load or a reload, is
  no moment. A block is one because `TableView.block` counts the blocks that
  this client saw happen.
- While the opponent plays, their panel has a soft gold edge. That is no motion
  and stays.

Every screen has a soft light in the middle and a very faint print of the four
shapes (`tokens.css`, `public/shapes.svg`). Screens fade in, sheets and dialogs
rise in and buttons give way when pressed (`styles/motion.css`).

The switch **Motion and vibration** on _Profile_ turns all motion and vibration
off on this device (`src/motion/preference.ts`). With it off, or with
`prefers-reduced-motion`, nothing moves or vibrates.

### Sounds

Short, soft sounds follow the moments of the motion. They are tones and noise
made with the Web Audio API, so there is no audio file and the
Content-Security-Policy stays as it is. `src/sound/`:

- `sounds.ts` holds each sound as data: its voices with length and peak level.
- `cues.ts` holds pure functions: which sounds a change of the view brings, and
  how loud. A move of the opponent plays at 45 percent of your own.
- `speaker.ts` makes the sounds. `useGameSounds.ts` plays them for `GameScreen`
  and `TableScreen`.

| Sound       | When                                          | Length |
| ----------- | --------------------------------------------- | ------ |
| `draw`      | a card is drawn                               | 0.11 s |
| `discard`   | a card is discarded, but not a block          | 0.09 s |
| `add`       | a card joins a meld                           | 0.15 s |
| `milestone` | a milestone is laid down                      | 0.56 s |
| `deal`      | a hand is dealt, or the hand-end sheet closes | 0.30 s |
| `block`     | a block                                       | 0.25 s |
| `your-turn` | your turn comes                               | 0.42 s |
| `hand-end`  | a hand ends                                   | 0.56 s |
| `win`       | you win                                       | 0.91 s |
| `lose`      | the opponent wins                             | 0.85 s |

The rules:

- One change gives one sound of a kind, also for several cards.
- The first view of a table, after a load or a reload, has no sound, and nor has
  the state after a reconnect (`TableView.joins`) or a game that ended meanwhile
  (`GameResult.resumed`). The one exception is a first hand that nobody has
  played in, which sounds as a deal.
- A browser allows sound only after a tap. `listenForTap` of `speaker.ts` makes
  the audio context then; before that a sound is dropped, not saved.
- A hidden page plays only `your-turn`.
- Where the browser can tell the kind of sound (`navigator.audioSession`,
  Safari), it is `ambient`, so music of another app plays on.
- Without Web Audio the game goes on without sound and without an error.

The switch **Sound**, in the game menu of the table and on _Profile_, turns all
sound off on this device, also what plays at that moment. It is apart from
**Motion and vibration**.

### Result

`src/screens/ResultScreen.tsx`, the design of `docs/design/Result.dc.html`:
its `ResultView` reads `view()` and `result()` from a client: the scene's
client on `#/result`, the current game's client on the table. A scene without
a result shows "No finished game". The screen shows the headline ("You win!"
or "<opponent> wins"), the mode line with the hand count and the minutes, one
row per player — the avatar with the initials, the milestone count ("10 of 10
milestones") and the total penalty points — the rating before and after the
game ("1602 → 1616") with the change and its sign ("+14") when the result has a
rating, the KPI tiles of the result and the shuffle check line. Below the
player rows, **Add friend** (see _Friends_) and **Block <name>** (see _Block_). Two ways out: **Home** opens
Home, and **Rematch <first name>** only asks — the game restarts when both
players accept, so the button turns into "Waiting for <opponent>…".

A game that ended because a player did not respond says so below the headline,
with the strike, in the words of Games (see _Account screens_).

While you wait, the screen says "<name> sees your request when they open
Milestones". After a decline it says "<name> does not want a rematch now". When
the request ends after 10 minutes, the server clears the vote and **Rematch** is
free again.

On the game route the result is unrated: no rating, and the four KPI tiles of
_createServerGameClient_. **Rematch** sends the request to the server and is disabled while you are not
connected.

The shuffle check (`src/data/shuffle.ts`) hashes the revealed seed with Web
Crypto in the browser and compares it with the `seedHash` of the deal. While it
runs the line says "Checking the shuffle…", then "Fair shuffle: checked" with a
green shield, or the warning "The shuffle check failed. The cards may have been
changed during the game.", or "The shuffle could not be checked" (no hash is
kept, or the page has no `crypto.subtle`, which needs a secure context).
**What is this?** says: "The order of the cards was fixed before the first card
was dealt. Milestones gave your device a fingerprint of it at the start and the
key to it at the end." When no hash is kept, the second sentence is "Milestones
gave your device the key to it at the end, but this device does not have the
fingerprint from the start." After the check a third sentence gives the result:
"They match, so the order was not changed during the game.", "They do not match,
so the order may have been changed during the game.", or "They could not be
compared, so the order was not checked." Below, smaller, are the hash as "Fingerprint at the
start" and the seed as "Key at the end". The check says nothing about how the
deck follows from the seed.

On the fake scenes, the six KPI tiles (Avg turn, Hands won, Hits, Blocks played,
Wilds used, Milestones), the rating before and after, the player avatars and the
shuffle seed are fake sample values in the seam, in the shape the real data
has. The seed comes with its real hash, so the check passes.

## Account screens

The screens around the account: Profile (`#/profile`), Friends (`#/friends`,
see _Friends_), Buddies (`#/buddies`), the Challenge sheet (`#/buddies?challenge=<id>`) and My
games (`#/games`). They move with `navigate` from `src/router.ts`. Profile and
My games show the real numbers and games of the _Stats client_. The rest comes
from the fake account client of `src/data/account.ts`, with the sample data of
`docs/design/` (see _Account data_), and is hidden without previews (see _Hidden
screens_).

On the fake data every action is local only: the screens keep what the player
picks in their own state, nothing reaches a server, and the fake client serves
the same data on every call. **Change name**, **Sign out** and **Delete
account** on Profile reach the server.

### Profile

`src/screens/ProfileScreen.tsx`, the design of `docs/design/Profile.dc.html`,
the screen the Stats tab opens:

- The header: the name of the signed-in player (`usePlayer()`), the avatar with
  its initials in the avatar color of `account.me()`, and, once the stats load,
  the games played and the month the account was created ("12 games · since
  March").
- **Change name** opens `NameSheet`, which can be cancelled here. **Sign out**
  ends the session and shows the sign-in screen; when it fails, the screen says
  so.
- **Delete account**, above the **Privacy** link. See _Deleting the account_.
- Above it, where the browser can install the app, **Install on this phone** or
  the line for an iPhone. See _Install on a phone_.

The numbers come from `useStats()`. While they load, the screen says so; when
they fail, **Try again** loads them again. A player without a finished game reads
"Play your first game to see your stats." Otherwise the screen shows:

- One card per mode, Express, Flip and Standard: wins, losses and games.
- **Finishing games**: **Strikes**, the games that ended because you did not
  respond, and reconnects of drops. Only you see them.
- The stats list: median turn time, milestones per hand, average penalty per
  hand, hits per game, blocks played and received, win rate starting first and
  second, and the longest win streak.

The definition of each number is in _Game summary_ of [server.md](server.md).

### Buddies

`src/screens/BuddiesScreen.tsx`, the design of `docs/design/Buddies.dc.html`:
the title with Add, the invite panel, the pending buddy requests and the
buddy list.

- **Share link** in the invite panel, and **Add** in the header, call
  `shareInvite(code, navigator)`: the Web Share API when the browser has one,
  the clipboard otherwise. A status line reports the outcome — shared, copied,
  or not shared when the share sheet is dismissed.
- The invite link is `<origin>/#/buddies?join=<code>`, the code from
  `account.inviteCode()`. It is a placeholder: the router does not read
  `join` yet, so a receiver lands on Buddies without the code becoming a
  buddy request. Joining by link or friend code is the accounts goal
  (DESIGN.md section 7).
- Each pending request from `account.buddyRequests()` shows **Accept** and
  **Decline**. Accept moves the player into the list with an online presence,
  Decline hides the request; both live in the screen's state only, and the
  fake client keeps asking the same request until the account client serves
  them.
- Each buddy from `account.buddies()` shows the avatar, the presence dot
  (online, in a game or offline, each with an accessible label), the status
  line with the record against you, and **Challenge**, which opens
  `#/buddies?challenge=<id>`: the list stays visible and the Challenge sheet
  shows over it, dimmed.

### Challenge sheet

`src/screens/ChallengeSheet.tsx`, the design of `docs/design/Challenge.dc.html`.
A modal dialog over the dimmed Buddies list, labelled by its title: focus
moves into the sheet when it opens, Escape and the close button return to
`#/buddies`, and Tab wraps inside the sheet. An unknown buddy id navigates
back to the plain list.

- The header names the buddy of `account.buddies()` with its presence line.
- The mode picker lists the three modes of `MODE_ORDER`; the pace picker
  offers **Live** and **Anytime**; Anytime adds the time-per-turn picker (8, 24 or
  72 hours) with the quiet-hours note. The sheet opens on the design
  defaults: Flip, Anytime and 24 h (DESIGN.md sections 6 and 7).
- The send button names the choice with `challengeSummary(mode, pace, hours)`:
  `Live <Mode>` for a live game, `Anytime <Mode> · <hours> h` for an Anytime one.
- Sending is local only: the sheet shows "Challenge sent" and closes back to
  the list after a beat, but nothing is delivered. The `onSend` prop lets a
  parent keep the picked values; delivering the challenge through the account
  layer is a later goal (DESIGN.md section 7).
- The unrated line states that buddy games do not change the rating
  (DESIGN.md section 7).

### My games

`src/screens/GamesScreen.tsx`, the design of `docs/design/Games.dc.html`: the
title, the games of `useMyGames()`, under the
[rematch requests](#rematch-requests). While they load
it says "Loading your games…", and on a failure "Your games did not load." with
**Try again**, which loads them again.

- **Your turn** and **Waiting** list the [relaxed games](#relaxed-games).
- **Open** lists the other open games with the opponent ("Waiting for a friend"
  without a name) and the mode. A tap opens `#/game/<gameId>`. A game that
  waits for a second player has **Stop** or **Cancel** under its row (see
  [Relaxed games](#relaxed-games)).
- **Finished** lists won or lost against, the mode, how the game ended when not
  normally and when (`formatEndedAt`): "resigned", or for a strike (`strikeText`)
  "<opponent> did not respond. <opponent> gets a strike." or "You did not
  respond in time. You get a strike.".
  An opponent without an account is "Deleted player".
- Without any open or finished game it says "No games yet", with **Play**, which
  opens Home.

### Tab bar routes

`src/App.tsx` holds `TAB_ROUTES`, the route each tab of the bottom tab bar
opens:

| Tab     | Route       | Screen   |
| ------- | ----------- | -------- |
| Play    | `#/`        | Home     |
| Games   | `#/games`   | My games |
| Friends | `#/friends` | Friends  |
| Stats   | `#/profile` | Profile  |

`SCREEN_TABS` maps each screen to its tab, so the bar highlights the tab of
the current screen and a deep link highlights its tab too; every other screen
highlights Play. The Buddies preview highlights
Friends. The table route shows no tab bar.

## Low phone windows

The browser bars of a phone leave about 640 to 740 px of the 844 px reference
height. Below the wide layout the game table is exactly as high as the visible
window (`100dvh`) and the page does not scroll. The instruction line with the
sort button, the hand and the two action buttons stay at the bottom. The
viewport keeps its default `viewport-fit`, so the browser itself keeps the page
inside the safe area of the phone. The part above takes what is left.

`sizesFor` in `src/ui/useSizes.ts` gives the step, and `TableFrame` marks the
table with it for the style sheets:

| Window height | Step | What changes                                                                                                                 |
| ------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| 780 px up     | 0    | the table as drawn                                                                                                           |
| 720 to 779 px | 1    | small gaps, a two-line milestone panel, no empty meld box, smaller piles and timer, the opponent on one line with the points |
| below 720 px  | 2    | still smaller piles and timer, in Flip no caption over the other side, and no milestone panel once laid down                 |

Flip is compact at every phone height, so step 0 draws it as step 1 does, with
the larger piles. When the laid cards are too many, only their areas scroll; a card held near the
top or bottom edge of such an area scrolls it. The other side of the
opponent's hand in Flip is one row that overlaps when there is no room. The
lay-down sheet keeps its title and buttons in sight and scrolls the groups and
the hand. The sheet after a hand and the result page keep their buttons in
sight too.

Home marks itself `data-short` in a phone window lower than 780 px. It then
draws everything closer together and leaves out "Welcome back" and the
descriptions of the modes, so that the race switch, the buttons and the tab bar
fit 360 x 640.

Test a change of the table at 390 x 664, 360 x 640, 412 x 732 and
390 x 844 px, in Express, Standard and Flip, before and after laying down.

## Wide window

A window at least 900 px wide and 640 px high is wide. Below that, everything
draws as on the phone, which stays the reference. The script has the condition
in `src/ui/useSizes.ts` (`WIDE_MIN_WIDTH`, `WIDE_MIN_HEIGHT`); every `@media`
rule of the style sheets repeats it, and a test keeps them the same.

`sizesFor(width, height)` gives the sizes, and `useSizes()` follows a resize.
`Board`, `Hand`, `LaidCards`, `TimerRing` and `LayDownSheet` use it. The card
widths grow with the height of the window up to 880 px, for example the hand
from 72 to 112 px, and up to a quarter more on a large monitor. In a high,
narrow window the hand stays small enough for twelve cards side by side.

The game table (`GameScreen` and `TableScreen`) takes the window, up to
1240 px wide and up to 1480 px on a large monitor, and does not scroll:

1. the mode, hand number and points, with the menu;
2. the opponent with their card backs, and on the right their laid-down cards,
   in Flip also the other side of their hand;
3. your milestone, the piles around the timer, and your laid-down cards;
4. the line that says what to do, the hand and the buttons.

Many laid-down cards wrap and scroll inside their own area. The milestone panel
and the meld area stand beside the piles, so `TableScreen` passes them to
`Board`: the order of the page and of the keyboard focus is the order on the
screen.

Lay down, the end of a hand, Resign, Change name, Delete account and Challenge
are centered dialogs, 480 px wide and Lay down 760 px. Their buttons stay in
sight while the rest scrolls.

The screens around the game use the window too, with text and buttons about 15
percent larger than on a phone. The sizes are in the style sheet of each screen.

| Screen                 | Wide layout                                                 |
| ---------------------- | ----------------------------------------------------------- |
| Tab bar                | at the top, each icon beside its text                       |
| Home, 1000 px          | the name and rematch requests over two columns: the player, |
|                        | open games and the buttons, then the modes                  |
| Stats, 960 px          | two columns: the player, the modes and the finishing        |
|                        | numbers, then the stats list                                |
| Games, Friends, 760 px | one column                                                  |
| Result, 640 px         | one centered column, the buttons right below the numbers    |
| Sign in, loading,      | one centered group                                          |
| unreachable, waiting   |                                                             |
| Cards                  | the phone column                                            |

`AppFrame`, `HomeScreen` and `ProfileScreen` also change the order of the page,
so that the order of the keyboard focus is the order on the screen.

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
