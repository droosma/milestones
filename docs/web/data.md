# Milestones web app: data clients

## Requests and lost connections

Each request to `/api/` goes through `apiFetch` of `src/data/api.ts`, and a test
allows no other `fetch`. A request has a time limit, which also covers the body:
10 seconds for reading (`READ_LIMIT_MS`) and 15 seconds for a change
(`CHANGE_LIMIT_MS`). A request over its limit fails as a network error does.
`me()` of the player brings its own limit. The WebSockets have no part in this.

A page that loads by itself loads again after a failure:

| What                  | Loads again                                                |
| --------------------- | ---------------------------------------------------------- |
| games, friends, links | on its own interval, and on `online`                       |
| stats, blocks         | on `online`, when the page becomes visible, and every 10 s |

`useMyGames()` and `useStats()` set `noConnection` when the last load got no
answer. Home then shows **No connection** while this is true of the games, which
it loads every 10 seconds.

### A start of a game without an answer

A change that was cut off may still have arrived. `createGame`, `createGroup`,
`searchOpponent` and `sendInvite` answer `no-answer` then. `guardedStart` of
`src/data/lostStart.ts` runs these starts. After a `no-answer`, the next start
first loads the games again:

- A game that was not listed before the lost start, and that the player did not
  open: nothing starts, and the player reads that a game or a search may have
  been made. The next tap starts one.
- A search that was not listed before: the same, unless the next start asks for
  that same search, which the server does not make twice.
- The list does not load: nothing starts. The player reads **No connection**
  only when no answer came.
- Otherwise the start runs.

A sent invite that nobody answered is an open game in the list, so the same
check stops the next start after a lost invite.

The list and that start share one limit of 15 seconds. This state is kept in
memory only; after a reload the list of games shows what there is.

A live search has no request. Before **Search** opens it, `guardedStart` does
the same check of the list, so that a match does not add to a lost start. The
socket of the search notices a dead connection as the socket of a game does (see
[Lost connections](#lost-connections)).

## Stats client

`src/data/stats.ts` is the seam to the numbers and the games of the signed-in
player. `stats()` and `games()` of a `StatsClient` answer null when signed out
(HTTP 401) and throw on any other failure, and so does `friends()`.
`acceptRematch(gameId)` and `declineRematch(gameId)` answer a
[rematch request](friends.md#rematch-requests); `askFriend(gameId)`, `acceptFriend(id)`
and `removeFriend(id)` of `src/data/friends.ts` are for [friends](friends.md#friends);
`sendInvite(mode, friendshipId)` and `endInvite(gameId)` of `src/data/invite.ts`
are for [invites](friends.md#invites). `search`, `stopSearch`, `block`, `blocks` and
`unblock`, of `src/data/search.ts`, are for [finding an
opponent](finding.md#find-an-opponent) and [blocking](finding.md#block):

| Method      | What it returns                                               |
| ----------- | ------------------------------------------------------------- |
| `stats()`   | `PlayerStats` of `GET /api/me/stats`                          |
| `games()`   | `MyGames` of `GET /api/me/games`: open, finished and requests |
| `friends()` | `MyFriends` of `GET /api/me/friends`                          |

Both types and their zod schemas are in `@milestones/protocol`;
`createStatsClient()` parses each reply with them (see [server.md](../server.md)).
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
a [relaxed game](friends.md#relaxed-games), an invite or a rematch request waits, with
their number, else "Milestones". The **Games** tab shows the number of relaxed
games that wait for you (`useWaitingCount()`, from the last answer).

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

## Game data

`src/data/game.ts` is the seam between the table screens and the game: every
table screen reads one `GameClient`. It has two implementations: the fake
client, driven by the scripted scenes of `src/data/scenes.ts`, behind
`#/table` and `#/result`, and the server client of `src/data/serverGame.ts`,
behind `#/game/<id>`. The server client is the table of the milestone modes on
top of the [connection](#game-connection).

### GameClient

The one interface every table screen reads:

| Method                                               | What it does                                                                                                                                                                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view()`                                             | the current `TableView`, the same object until the next change                                                                                                                                                                                                    |
| `subscribe(listener)`                                | registers a listener for the next change and returns the removal                                                                                                                                                                                                  |
| `draw(source)`                                       | draws one card, only in the draw step; `'pile'` takes the next scripted card into the hand, `'discard'` takes the discard top. Ignored otherwise.                                                                                                                 |
| `discard(cardId)`                                    | discards a card from the hand onto the discard top, only in the play step and when the card is in the hand. Ignored otherwise.                                                                                                                                    |
| `layDown(groups)`                                    | lays down the milestone: one group per requirement, each checked with `formMeld`. Returns a `Result<void, LayDownError>`.                                                                                                                                         |
| `takeBack()`                                         | takes back the lay down of this turn, with the cards added since. Ignored unless `you.takeBack` is there in the play step.                                                                                                                                        |
| `changeLayDown(groups)`                              | `takeBack` and `layDown` in one step, checked like `layDown`.                                                                                                                                                                                                     |
| `hit(cardId, owner, meldIndex, end?, secondCardId?)` | adds a hand card, or with `secondCardId` a pair, to a laid-down meld, yours (`owner` 0) or an opponent's (1 and up, in the order of play), only in the play step and after your lay down. `end`, `'low'` or `'high'`, picks the end of a run. Returns a `Result`. |
| `resign()`                                           | gives up the game, the opponent wins. Ignored when the game is over.                                                                                                                                                                                              |
| `arrangement()`                                      | the card ids per requirement that the lay-down sheet's Auto-arrange fills from, or null                                                                                                                                                                           |
| `result()`                                           | the `GameResult` end state of the game, or null while the game runs                                                                                                                                                                                               |
| `closeHandSummary()`                                 | drops `handSummary` from the view, on this device only                                                                                                                                                                                                            |

`createFakeGameClient(sceneId)` builds the fake client for a scene; an
unknown scene id throws.

### createServerGameClient

`createServerGameClient(gameId, playerId, name, checkSession, socketFactory?)` builds the client of one
game on the server, over `createGameConnection`. A test passes a fake socket as
`socketFactory`. The server is authoritative:

- `draw`, `discard`, `layDown`, `hit` and `resign` send a message. The view
  changes when the server sends the new state.
- `layDown` and `hit` first check the move with the engine and return the error
  without sending. When the message cannot be sent, they answer `wrong-step`.
- `arrangement()` comes from the engine's hand planner (`planMilestone`), not
  from a script.
- `lastEvent` describes the last event. Before the deal it holds the text of the
  last error; after it, `moveError` holds that text.
- `lastDraw` is who made the last draw and from which pile, from the `drew`
  event. A new hand sets it to null. A join takes it from the last draw of the
  current hand in `lastMoves`, else it is null.
- `handSummary` is set when the events of a change hold `handEnded` and
  `handStarted`, once the state of the next hand is here (see [Hand-end
  sheet](table.md#hand-end-sheet)). The points, their parts and who advances come from the event, the totals and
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
first state arrived, and the `ConnectedGame` of the connection, such as the
waiting room, the reactions and `close()`, which closes the socket for good.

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

### Game connection

`src/data/gameConnection.ts` is the part of a game on the server that knows no
table. `createGameConnection(gameId, checkSession, tableOf, socketFactory?)`
opens a WebSocket to `/api/games/<gameId>`, speaks the messages of
`@milestones/protocol` (see [server.md](../server.md)) and answers the
`connection` and the table part that `tableOf(connection)` built.

The connection holds:

- the socket (see [Lost connections](#lost-connections)), the check of the
  session and the end of a replaced socket;
- `joined`, the waiting room, the refusal and the seats;
- the connection state of all players and the deadline of the turn;
- the claim, the resignation, the rematch and the reactions;
- the hash of the shuffle and what the tab keeps of the game over a reload
  (`kept` and `keep`).

A table part (`TablePart`) gets:

| Method                           | When                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `state(message, previous, join)` | for each `state`; `join` is true for the first one of a socket               |
| `events(message)`                | for each `events`, before the state they lead to                             |
| `gameOver(message)`              | for `gameOver`                                                               |
| `expired()`                      | when the room of the game is gone                                            |
| `changed()`                      | when something changed: it draws its view anew before the listeners are told |

The mode of a game is known from the view of its first `state`, not before.
`createServerGameClient` of `serverGame.ts` gives each message to the table part
of the milestone modes or to that of [Pile-up](pileup.md) (`pileGame.ts`), and
`GameScreen.tsx` draws the table that `GAME_SCREENS` of `src/screens/games/`
has for the game of the mode. To add a game, see
[Adding a game](../engine.md#adding-a-game).

### Lost connections

`src/data/liveSocket.ts` is the socket of a game and of a live search. A
connection can die without a `close`, for example when a phone goes from Wi-Fi
to mobile data, so the page asks the server with the text `ping`. It does so
only when the server said `pings`.

| When                                                  | What the page does |
| ----------------------------------------------------- | ------------------ |
| 10 seconds without a message                          | sends `ping`       |
| a move without an answer for 3 seconds                | sends `ping`       |
| the page becomes visible, `pageshow` or `online`      | sends `ping`       |
| no message of any kind for 5 seconds after a `ping`   | lets the socket go |
| a new socket is not joined 8 seconds after it is made | lets the socket go |
| the browser says `offline`                            | lets the socket go |

A socket that is let go closes with the code `4001`. The page does not wait for
its `close` event and ignores what it still sends. A live search counts as
joined with its first message. A hidden page sends no `ping`.

The page never stops trying to connect while the game or the search is open. It
stops only after an error that no retry can fix and after a socket that another
one replaced. It tries after 0.5, 1, 2 and 4 seconds, then every 5 seconds in
the first minute of the loss and every 15 seconds after that. A hidden page
tries at most once a minute. On `online`, `pageshow`, a page that becomes
visible and `retryNow()`, it tries at once and the waits start again.

While your connection is lost, `connection.lostSince` holds when that began.
When a move had no answer before the loss and the first state after it has the
same view, the line says "You are back. Your last move did not arrive, play it
again." The line stays until your view changes or you send again. The page never
sends a move again by itself, except a resignation, which it keeps (see
[No connection](table.md#no-connection)) and which gets no line.

### Shared table context

`src/data/tableContext.ts` holds `TableContext`, the client of the running game
as the parts that know no milestones see it: the `SharedView` and the
`resign` and `claimTimeout` calls. The table menu, the turn timer, the claim
and the connection banner read it, so another table can use them.
`GameContext` is the same context, typed as a `GameClient`. The other shared
parts take what they need as props or from their own context: the reactions
(`ReactionContext`), the next game and, for the menu, the `help` on how the
game counts.

### TableView, GameContext and useGameView

`TableView` is everything one table screen renders: the mode and hand
number, the turn `step` (`'draw'`, `'play'` or `'done'`), the timer
(`secondsLeft` of `secondsTotal`), the `side` in play for Flip, the local
player as `YouView` (name, penalty points, milestone, hand, melds, laid
Down, and the `progress` of the milestone), `opponents`, a list of `OpponentView` in the order of play from your seat
(the same plus the rating, the avatar colour, the hidden hand only as
`handCount`, and Flip's `otherSide`), the draw count, Flip's
`drawTopOtherSide` — the other side of the draw pile's top card, as a face
only, the way the engine's `PlayerView` keeps the pile's ids and order hidden
— the discard top and count, the card drawn this turn (`drawnCardId`) and the
`lastEvent` text, `moveError` and `lastDraw`. It also carries the turn `deadline` (epoch milliseconds, or
null), `paused` and `connection`: whether you and each opponent are connected.
The screens show a duel: `onlyOpponent(list)` gives the entry of the only
opponent, and throws for any other number.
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
  `standard-hand3` (see [Waiting](table.md#waiting)): your time is over, or that of the
  opponent. In `standard-waiting`, **End game** ends the fake game.
- `standard-hand-won` and `standard-hand-lost` — `standard-hand3` with the
  [Hand-end sheet](table.md#hand-end-sheet) open: you went out, or the opponent did. The table behind
  it is that of `standard-hand3`.

Scenes are built from real engine cards (`createDeck`, `faceOf`,
`formMeld`), so a scene whose cards do not form the melds it claims fails to
load instead of drawing a wrong table.

To add a scene, write a factory that returns a `SceneData` — mode, hand
number, step, timer, side, the `you` view, the `opponents` views, `drawCount`,
`drawTopOtherSide` (or null), the `scriptedDraws` order, the `discardPile`,
the `arrangement` (or null) and the `result` (or null) — and register its id
in `SCENES`. Open it with
`#/table?scene=<id>`. The `arrangement` is the scripted placement of hand
cards into the milestone's requirement groups, one list of card ids per
requirement in order; ids of cards not in the hand, a scripted draw for
example, are skipped when the sheet applies it.
