# Milestones web app: sign-in, player and storage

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
there and answers `404` (see [server.md](../server.md#deploy-configuration)).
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
`dev=<name>` to every API address (see _Dev player_ in [server.md](../server.md)).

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

What the server removes is in _`DELETE /api/me`_ of [server.md](../server.md).

### Name

Other players see the display name of the account. While `nameChosen` is false,
as after the first sign-in with Google, every route shows `NameSheet` with the
suggested name, without the tab bar. Saving it leads on to the route. The test
players have their name already.

The profile screen has **Change name**, which opens the same sheet, **Sign
out** and **Delete account** (see [Profile](account.md#profile) and _Deleting the account_). A name is 1 to 20 characters after trimming.

### What the browser keeps

| Key                                         | Storage          | What it holds                                          |
| ------------------------------------------- | ---------------- | ------------------------------------------------------ |
| `milestones.dev`                            | `sessionStorage` | the test player of this tab, in development only       |
| `milestones.progress.<gameId>`              | `sessionStorage` | the seed hash of the deal, for the result              |
| `milestones.closedHand.<playerId>.<gameId>` | `localStorage`   | the hand whose end sheet the player closed             |
| `milestones.handOrder`                      | `localStorage`   | the order of the hand, `number` or `color`             |
| `milestones.motion`                         | `localStorage`   | `off` once the player turned motion off                |
| `milestones.sound`                          | `localStorage`   | `off` once the player turned sound off                 |
| `milestones.race`                           | `localStorage`   | `on` while the race switch is on                       |
| `milestones.bot.<gameId>`                   | `sessionStorage` | that the game is one against the bot                   |
| `milestones.link.<gameId>`                  | `sessionStorage` | what a game made for a link is                         |
| `milestones.invite.<playerId>`              | `localStorage`   | the last [invites](friends.md#invites) the player sent |
| `milestones.botLevel`                       | `localStorage`   | the level of the bot the player chose                  |

Deleting the account removes every `milestones.` key of both storages of this
tab. The app keeps no name. The sign-in cookie names the player,
so every tab and browser of the same player takes the same seat.

### Reconnects

After a reload or a dropped connection the client joins again as the signed-in
player, takes the same seat and draws the state the server sends. Before the deal
leaving costs nothing. A drop or a reload ends no game (see
[server.md](../server.md)).

- After a drop it retries after 0.5, 1, 2 and 4 s, then every 5 s. It gives up
  after 60 s with "Connection lost". It keeps trying only when it knows that the
  game is not dealt: the server seated it and sent no state. After a reload it
  does not know that until it joins again.
- When another socket takes the same seat, the server closes the old one. That
  client does not reconnect and says "This game is open somewhere else".
- The errors `room-full`, `too-many-games` and `expired` end
  the retries at once.

How long the server waits for a dropped player is in _Disconnects and
reconnects_ of [server.md](../server.md).
