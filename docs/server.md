# Milestones: the server

The developer guide to `apps/server`, the Cloudflare Worker with the `GameRoom`
Durable Object and the D1 database, and to the WebSocket messages of
`packages/protocol`.

## Run it

From the repository root:

```sh
npm run dev -w apps/server
```

This starts `wrangler dev`, which serves the Worker on
`http://localhost:8787`. It runs on your machine, Durable Objects and their
storage and the [database](#database) included. It first applies the database
migrations, and it allows the [dev player](#dev-player). You need no Cloudflare
account and no secret. Only [Sign in with Google](#sign-in-with-google) needs a
secret.

`npm run dev` starts the server and the web app together. Vite proxies `/api`
to port 8787.

## Deploy

The workflow `.github/workflows/deploy.yml` deploys, only when it is started by
hand, and only from `main`. [deploy.md](deploy.md) tells the owner how to set it
up and use it.

### Deploy configuration

`apps/server/wrangler.toml` is the configuration of local runs and tests.
`apps/server/scripts/deploy-config.mjs` writes `wrangler.deploy.toml`, which git
ignores, from it and adds:

- `database_id`, from the variable `D1_DATABASE_ID`. The workflow finds the D1
  database `milestones`, creates it when it is not there, and passes its id.
- `[assets]`: the Worker serves the web app of `apps/web/dist`, and runs first
  only for `/api/*`. A path without a file answers `404` with `404.html`, never
  the page of the app: the app uses hash routes, so only `/` and `/privacy`
  are pages.

It fails when `wrangler.toml` has no `[[d1_databases]]` table or names
`DEV_SIGN_IN` or `APP_ORIGIN`. With `--check` it needs no database id;
`npm run deploy:check` uses that for a dry run.

The workflow reads four secrets from the GitHub environment `production`:
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET`. The last two go to the Worker with the deploy
(`--secrets-file`), and so does `VAPID_PRIVATE_KEY` when the environment has it.
The variables `VAPID_PUBLIC_KEY` and `VAPID_CONTACT` of the environment go into
`[vars]` when both are there (see [Notifications](#notifications)). The migrations run before the new code is live and stay when
the deploy fails, so each one must also work with the old code.

### Version binding

`wrangler.toml` binds the
[version metadata](https://developers.cloudflare.com/workers/runtime-apis/bindings/version-metadata/)
of the Worker as `CF_VERSION`. `CF_VERSION.id` changes with each deploy.
[`GET /api/health`](#get-apihealth) shows it, and a room uses it to tell a
[socket lost to a deploy](#disconnects-and-reconnects) from a drop.

### Smoke test

`node scripts/smoke.mjs <url> [version]` checks a running site from the outside:

| Check                                        | Passes when                                     |
| -------------------------------------------- | ----------------------------------------------- |
| `/ gives the app`                            | `200` with the page of the app                  |
| `the bundle of the page is JavaScript`       | the script that `/` names: `200`, as JavaScript |
| `a missing file gives 404`                   | `404` for a file that is not there              |
| `/api/health is ok`                          | `200` with `ok: true`                           |
| `/api/me gives 401`                          | `401`                                           |
| `/api/me?dev=Ana gives 401`                  | `401`: the dev player is closed                 |
| `/api/auth/google/start redirects to Google` | `302` to Google, with the callback of this site |
| `/api/auth/config says dev: false`           | `dev` is `false`                                |

It repeats all checks every 2 seconds until they all pass or 60 seconds are up,
prints one `ok` or `FAIL` line for each, and exits `1` when one failed and `2`
without a URL. With a `version`, `/api/health is ok` also needs that
[version id](#version-binding), so the old version cannot pass. Without one, it
does not compare the version id. The workflow runs it on the address that the
deploy reports, with the version id that the deploy reports. On a local server
the two dev player checks fail, as they should.

## HTTP routes

Every other method and path answers `404`.

### `GET /api/health`

The health check: whether this version of the server can work. It needs no
sign-in. `apps/server/src/health.ts` answers:

- `200` with `{ "ok": true, "version": string }` when D1 answers and has the
  newest migration. `version` is the [version id](#version-binding).
- `503` with `{ "ok": false, "failed": "database" }` otherwise. Only the log says
  why.

A new migration must also become `NEWEST_MIGRATION` in `health.ts`;
`health.test.ts` fails when it does not.

### `POST /api/games`

Creates a game room with the caller in seat 0. The request body is JSON:

| Field           | Type            | Rule                                                                                                 |
| --------------- | --------------- | ---------------------------------------------------------------------------------------------------- |
| `mode`          | string          | `standard`, `express`, `flip`, [`pileup`](#pile-up), [`dozen`](#blind-dozen) or [`stepup`](#step-up) |
| `friendshipId`  | string, absent  | the [friend](#friends) to [invite](#game-invites), by id                                             |
| `opponent`      | string, absent  | `bot`: a game against the [bot](#the-bot)                                                            |
| `level`         | string, absent  | `easy`, `normal` (default) or `hard`, with `opponent` only                                           |
| `pace`          | string, absent  | `live` (default) or `relaxed`, not with `opponent`                                                   |
| `race`          | boolean, absent | `true`: a [race](#race), in any mode and with any opponent                                           |
| `passOn`        | boolean, absent | `pileup` only: `false` for no passing on of penalties                                                |
| `seats`         | number, absent  | 3 or more: a [group](#groups); at most what the mode takes                                           |
| `friendshipIds` | list, absent    | friends to invite to a group                                                                         |
| `bots`          | list, absent    | a level for each seat of a group that the bot takes                                                  |

The caller must be [signed in](#get-apime), as the
[dev player](#dev-player) too. Seat 0 belongs to that player under the account
name; other fields of the body are ignored. The request must follow the
[origin rule](#origin-rule).

Answers:

- `201` with `{ "gameId": string }`, the id of the `GameRoom` Durable Object.
- `400` when the body is not JSON or breaks a rule above, holds both
  `friendshipId` and `opponent`, holds `level` without `opponent`, or asks for `relaxed` with `opponent`, or holds `passOn` with another mode than `pileup`.
  With `seats` of 3 or more it takes neither `opponent`, `level` nor
  `friendshipId`, and `friendshipIds` and `bots` are fewer than `seats` together.
  Without it, or with 2, it takes neither `friendshipIds` nor `bots`.
- `401` when nobody is signed in.
- `403` when a signed-in caller breaks the [origin rule](#origin-rule).
- `404` with `{ "error": "not-a-friend" }` when `friendshipId` is not a
  friendship of the caller.
- `409` with `{ "error": "already-invited", "gameId": string }` when the two have
  an open [invite](#game-invites), whoever asked. `gameId` is its game, and no
  game is created.
- `409` with `{ "error": "too-many-games" }` when the caller has reached the
  [limit of open games](#open-games).
- `500` when the room could not be set up.
- `503` with `{ "error": "unavailable" }` when D1 fails, so the limit cannot be
  checked. No room is created.

```sh
curl -X POST 'http://localhost:8787/api/games?dev=Ana' \
  -H 'Origin: http://localhost:8787' \
  -d '{"mode":"express"}'
```

### `POST /api/games/:id/rematch`

Accepts the [rematch request](#rematch-requests) of the finished game `:id`. It
takes no body and follows the [origin rule](#origin-rule). Answers:

- `200` with `{ "gameId": string }`, the new game. A repeat gets the same one.
- `401` or `403` as `POST /api/games` does.
- `404` with `{ "error": "no-rematch" }` when the other player has no request
  that waits for the caller. A malformed id gets a plain `404`.
- `409` with `{ "error": "too-many-games" | "player-gone", "player": "you" | "opponent" }`
  when `player` cannot start the rematch.
- `503` with `{ "error": "unavailable" }` when D1 or the new room fails. The
  caller can send the request again.

### `DELETE /api/games/:id/rematch`

Declines the request. Answers `204`, or `401`, `403` and `404` as the `POST`
does. It clears both votes, and a connected player gets `gameOver` with the
refusal reason `declined`. It also works after an accept that got `503`, as long
as no new room exists.

### `POST /api/games/:id/friend`

Asks the other player of the game `:id` to be a [friend](#friends). The caller
needs a seat in the game, which is dealt; it may be finished. It takes no body
and follows the [origin rule](#origin-rule). Answers:

- `200` with `{ "friend": "asked" | "friend" }`. It is `friend` when the two are
  friends already, or when the other one asked first. A repeat changes nothing.
- `401` or `403` as `POST /api/games` does.
- `404` when there is no dealt game of that id with a seat for the caller.
- `409` with `{ "error": "player-gone" }` when the other account is gone.
- `409` with `{ "error": "blocked" }` when the caller [blocked](#get-apimeblocks)
  the other player. No request is stored.
- `409` with `{ "error": "too-many-friends" | "too-many-requests", "player": "you" | "opponent" }`
  at a [limit](#friends).

### `GET /api/games/:id/friend`

What the caller and the other player of the game `:id` are, with `?seat=` as for
the `POST`. It answers `200` with `{ "friend": "none" | "asked" | "friend" }`.
`asked` is a request of the caller, also one that was declined. It answers `401`
without a session, and `404` when the `POST` would, or when the other account is
gone.

### `POST /api/games/:id/invite`

Accepts the [relaxed invite](#relaxed-games) to the game `:id`, which deals it.
It takes no body and follows the [origin rule](#origin-rule). Nobody needs to be
connected. Answers:

- `200` with `{ "gameId": string }`. A repeat answers the same.
- `401` or `403` as `POST /api/games` does.
- `404` when the game has no relaxed invite for the caller. A live invite is
  accepted by a `join` only.
- `409` with `{ "error": "too-many-games" }` at the
  [limit of open games](#open-games). The invite stays.
- `503` with `{ "error": "unavailable" }` when D1 fails. The caller can send the
  request again.

### `DELETE /api/games/:id/invite`

Ends the [invite](#game-invites) to the game `:id`: the friend declines it, or
the player who asked takes it back. The creator of a game that waits by link,
live or [relaxed](#relaxed-games), ends it the same way. It takes no body and
follows the [origin rule](#origin-rule). The room decides, so of this request
and a `join` at the same moment only one succeeds. Answers:

- `204`. The game is over without a result.
- `401` or `403` as `POST /api/games` does.
- `404` when the game has no open invite of or for the caller and no waiting
  link of theirs, also once the other player joined.
- `503` with `{ "error": "unavailable" }` when D1 fails. The caller can send the
  request again.

### `GET /api/games/:id`

Opens the WebSocket of a game; see [Joining](#joining). Without
`Upgrade: websocket`, or with a malformed id, the answer is `404`. Without a
signed-in player it is `401`, and with a missing or other `Origin` it is `403`
(see the [origin rule](#origin-rule)).

### `GET /api/auth/google/start?returnTo=<hash route>`

Starts [Sign in with Google](#sign-in-with-google). Answers `302` to Google, or
`503` when the credentials are not set.

### `GET /api/auth/google/callback`

Where Google sends the player back. Always answers `302`: to `/` plus `returnTo`
with a session cookie, or to `/#/signin?error=1`. The failure redirect adds
`returnTo` when the attempt cookie can be read and its route is not `#/`.

### `GET /api/auth/config`

Answers `200` with `{ "dev": boolean }`: whether this request may use the
[dev player](#dev-player).

### `POST /api/auth/signout`

Ends the session of the cookie and answers `204` with a `Set-Cookie` that clears
it, also when there is no session. Answers `403` when the request breaks the
[origin rule](#origin-rule).

### `POST /api/search`

Searches for a stranger for an Anytime game. The body is
`{ "mode": string, "race"?: boolean }`; it follows the
[origin rule](#origin-rule). Answers:

- `201` with `{ "state": "matched", "gameId": string }`: somebody was waiting,
  and the game is [dealt](#relaxed-games).
- `202` with `{ "state": "waiting", "endsAt": number }`. A repeat keeps the first
  search, and matches it when somebody fits by now.
- `400` for another body, `401` or `403` as `POST /api/games` does.
- `409` with `{ "error": "too-many-games" }` at the
  [limit of open games](#open-games), of which each search is one.
- `503` with `{ "error": "unavailable" }` when D1 or the new room fails.

### `DELETE /api/search`

Stops the search of the same body. `204`, or `404` when there is none, also once
it found a game.

### `GET /api/search/live?mode=<mode>&race=1&level=<level>`

The WebSocket of a search for a [live game against a stranger](#live-searches).
`race` and `level` are optional; `level` is that of the bot, Normal without one.
It needs a signed-in player (`401`) and follows the [origin rule](#origin-rule)
(`403`); another query is `400`. The client sends nothing, and closing the socket
with code `1000`, `1001` or without a code ends the search. The server sends, as `LiveSearchMessage` of
`packages/protocol`:

| Message     | Fields                              | When                                                                                              |
| ----------- | ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| `searching` | `waitedMs`, `pings`?                | the search waits: on connect, and again when a match did not start because the other did not join |
| `matched`   | `gameId`, `bot`, `level`?, `pings`? | join the game within 15 seconds; `bot` says whether the opponent is the bot                       |
| `refused`   | `code`                              | the search ended; the socket closes with code `4000`                                              |

The codes of `refused` are `too-many-games` (5 open games), `replaced` (a newer
search of the player), `not-joined` (the player did not join the matched game in
time) and `unavailable`.

After `matched` the page keeps this socket open until it has the first `state`
of the game: closing it gives up the place in the queue. The server closes it
with `1000` 15 seconds after the match, when the game started. A socket that
closes without `refused` and before that was lost: the page connects again with
the same query and keeps its time waited.

### `POST /api/me/blocks` and `DELETE /api/me/blocks`

Blocks the other player of a game, or takes that back. The body is
`{ "gameId": string }`: a dealt game of the caller. Both follow the
[origin rule](#origin-rule). Answers `204`; `404` without such a game; `409` with
`{ "error": "player-gone" }`, or `{ "error": "too-many-blocks" }` above 200;
`503` when D1 cannot end an [invite](#game-invites) between the two.

A block ends the friendship, the requests of the blocked player and the open
invite between the two. Nothing tells the blocked player: a new request from
them is stored as declined and reads as asked, their rematch request is not
shown, and a [friend link](#friend-link) between the two answers `404`.

### `GET /api/me/blocks`

`200` with `{ "blocks": [{ "id", "name", "blockedAt" }] }`, newest first, and
`Cache-Control: no-store`; `401` when nobody is signed in. `id` names the block,
not the blocked player, `name` is the name that player has now and `blockedAt`
is in epoch milliseconds. A block of a deleted account is gone.

### `DELETE /api/me/blocks/:id`

Takes back the block with that id. It follows the [origin rule](#origin-rule).
Answers `204`, or `404` when the caller has no such block.

### `GET /api/me`

The signed-in player, from the [session](#sessions) cookie or the
[dev player](#dev-player). Answers:

- `200` with
  `{ "id": string, "name": string, "nameChosen": boolean, "createdAt": number, "showOnline": boolean }`
  and `Cache-Control: no-store`. `nameChosen` is false until the player confirms
  a name. `createdAt` is in epoch milliseconds. `showOnline` is false when the
  player turned "Show friends when I am online" off.
- `401` when nobody is signed in.

### `GET /api/me/stats`

The numbers of the signed-in player, computed from their saved games. Answers:

- `200` with `PlayerStats` (`apps/server/src/stats.ts`) and
  `Cache-Control: no-store`. A player without a finished game gets zero counts,
  and `null` for the streak, the rates, the median and the averages. `bot` holds
  the games, wins and losses against the [bot](#the-bot) and `botLevels` the
  same for each level; every other number
  counts the games against people only. Games of three and more count in `group`
  (games, wins, losses) and, for a strike, in `strikes`, and nowhere else.
- `401` when nobody is signed in.

### `GET /api/me/games`

The games of the signed-in player. Answers:

- `200` with `{ "open": [...], "finished": [...], "rematches": [...],
"friendRequests": [...], "invites": [...], "searches": [...] }` and
  `Cache-Control: no-store`.
  - `searches`: `{ "mode", "race"?, "endsAt" }` for each waiting
    [search](#searches), newest first. The server reads
    them after the games, so a game beside a waiting search is never the one
    that search found.
  - A [race](#race) has `"race": true` in `open`, `finished`, `rematches` and
    `invites`.
  - `open`: `{ "gameId", "mode", "openedAt", "opponent", "pace", "yourTurn",
"endsAt", "waits"? }` for each [open game](#open-games), newest first. `opponent` is
    null while nobody else has a seat. In a [group](#groups) it names all the
    others who still play, and in a dealt one the bots last, as `Milo (bot)`. `pace` is `live` or `relaxed`. `yourTurn`
    is false before the deal, and always true against the [bot](#the-bot), which
    plays at once. `endsAt` is when the time of the turn is over, which can be
    past; before the deal of an invite or of a [relaxed link](#relaxed-games) it
    is when that ends; else null. `waits` is there while a game with a person is not
    dealt and has no second player: `link` when it waits for whoever opens its link, `invite`
    when it waits for the invited friend.
  - `finished`:
    `{ "gameId", "mode", "startedAt", "endedAt", "won", "endReason", "opponent", "friend" }`
    for the last 50 finished games, newest first. `startedAt` is when the cards
    were dealt. `friend` says what the
    opponent is: `friend`, `asked` (by this player, also when they declined) or
    `none`. `pace` is `relaxed` for a relaxed game between two players, and
    absent otherwise. A game of three or more has `players`, the number of seats,
    and `opponent` names the others who have an account; `others` holds those
    names one by one, except against bots alone.
  - `rematches`: `{ "gameId", "mode", "opponent", "endsAt", "pace"? }` for each
    [rematch request](#rematch-requests) that waits for this player, newest
    first. `gameId` is the finished game, `opponent` the player who asks and
    `endsAt` the time the request is over. `pace` is `relaxed` for the rematch of
    a relaxed game, and absent otherwise.
  - `invites`: `{ "gameId", "mode", "opponent", "endsAt", "pace" }` for each
    [invite](#game-invites) that waits for this player, newest first. `gameId`
    is the game to join, `opponent` the player who asks and `endsAt` the time
    the invite is over.
  - `friendRequests`: the `requests` of
    [`GET /api/me/friends`](#get-apimefriends).
  - `opponent` is the name the other player has now, and null when their account
    is gone. A game against the [bot](#the-bot), open or finished, has the
    opponent `Milo`, `"bot": true` and the `level` of the bot. Times are in epoch milliseconds.
- `401` when nobody is signed in.

Neither route takes a player id: a player reads only their own data.

### `GET /api/me/friends`

- `200` with `{ "friends": [...], "requests": [...] }` and
  `Cache-Control: no-store`. Both hold `{ "id", "name" }`: the id of the
  friendship and the name the other player has now. A friend who is
  [online](#who-is-online) has `presence`, `online` or `in-game`. They come
  first in `friends`, then by name. `requests` holds the requests that wait for this player, newest first.
- `401` when nobody is signed in.

### `POST /api/me/friends/:id`

Accepts the request with that id. It follows the [origin rule](#origin-rule).
Answers:

- `204`, also when the two are friends already.
- `401` or `403` as `POST /api/games` does.
- `404` when no such request waits for the caller.
- `409` with `{ "error": "too-many-friends", "player": "you" | "opponent" }`.

### `DELETE /api/me/friends/:id`

Declines the request that waits for the caller, or ends the friendship for both.
It follows the [origin rule](#origin-rule). Answers `204`, `401`, `403`, or
`404` when the caller has no such request or friendship.

### Friend link

`src/friendLinks.ts` keeps up to 5 links per player: for each, an id, the SHA-256
of a code of 32 random bytes, the name the player gave it, when it was made, its
end after 7 days and how many became a friend through it. No reply holds a player
id, and only the reply that makes a link holds its code. All routes need a
signed-in player; those that change something, and `open`, `accept` and `own`,
follow the [origin rule](#origin-rule). The code travels in the body, never in an
address. The id is not the code and cannot open the link.

| Route                                  | Does                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/me/friend-links`             | `200` `{ "links": [{ "id", "name", "madeAt", "endsAt", "joins" }] }`                       |
| `POST /api/me/friend-links`            | a new link: `200` `{ "id", "code", "endsAt" }`, or `409` `{ "error": "too-many-links" }`   |
| `DELETE /api/me/friend-links`          | stops all links, `204`                                                                     |
| `POST /api/me/friend-links/own`        | `{ "code" }`: `200` `{ "id" }` of the own link with it, or `404`                           |
| `PATCH /api/me/friend-links/:id`       | `{ "name" }`: `204`                                                                        |
| `POST /api/me/friend-links/:id/extend` | 7 days from now, `204`                                                                     |
| `DELETE /api/me/friend-links/:id`      | stops this link, `204`                                                                     |
| `POST /api/friend-link/open`           | `{ "code" }`: `200` `{ "state": "ask" \| "own" \| "friends" \| "full", "name", "player" }` |
| `POST /api/friend-link/accept`         | `{ "code" }`: `204`, both are friends at once                                              |

- The list holds the working links only, the newest first. `name` is `null`
  without one.
- A name is trimmed and at most 30 characters; an empty one takes the name away.
- A change to one link gives `404` when the caller has no such link; rename and
  extend also when it is over.
- `joins` counts the accepts that made a friendship.
- `name` is that of the owner of the link; `own` has none. `player` comes with
  `full` only: `you` or `opponent` (the owner) has 100 friends.
- `open` and `accept` give `404` for a wrong, stopped or ended code alike.
- `accept` gives `409` with `{ "error": "own-link" | "already-friends" }` or
  `{ "error": "too-many-friends", "player" }`. A request or a decline from before
  becomes a friendship.
- After 10 wrong codes within an hour, both give `429` with
  `{ "error": "too-many-tries" }` until the hour is over.

### `PATCH /api/me`

The signed-in player chooses a name, or whether friends see that they are
[online](#who-is-online). The body is JSON with `name`, a string that is trimmed
and then 1 to 20 characters long, or with `showOnline`, a boolean. Answers:

- `200` like `GET /api/me`, with the new name and `nameChosen: true`, or the new
  `showOnline`.
- `400` when the body is not JSON or breaks the rule above.
- `401` when nobody is signed in.
- `403` when the request breaks the [origin rule](#origin-rule).

### `DELETE /api/me`

Deletes the account of the signed-in player. It takes no body. Answers:

- `204` with a `Set-Cookie` that clears the session cookie.
- `401` when nobody is signed in.
- `403` when the request breaks the [origin rule](#origin-rule).
- `409` with `{ "error": "open-games" }` while the player has an
  [open game](#open-games). Nothing is deleted.
- `503` with `{ "error": "unavailable" }` when D1 cannot end a game that waits
  for the player by [invite](#game-invites). The account stays.

In one transaction it removes the player, their identities, sessions, open
games, searches and blocks, and the invites, rematch requests, friend requests and friendships from or to them, and their friend links.
Before that, each game that waits for the player by invite ends as if they
declined. The finished games stay for the
opponents: the player's `player_id` in
`game_players` becomes NULL, so their name is gone from
[`GET /api/me/games`](#get-apimegames). A later sign-in creates a new player.

## Searches

`src/searches.ts` and `src/matchmaker.ts`. A waiting search is a row of
`searches`. A match is one D1 transaction: it takes the other search, removes
both and adds both [open games](#open-games), so two requests at the same moment
cannot give a player two games or lose one. Then the room is created with both
seats, the longer waiting player first, and dealt at once. When the room cannot
be set up, the open games go and the searches wait again. Whoever did not ask
gets the notification of a found opponent.

The other search has the same mode and race, is of another player and of nobody
in a block with them. The last stranger comes last, then a player of the other
kind (with or without strikes), then the longest waiting one goes first. Whether
a player has strikes (3 or more in their last 20 games against people) is stored
when the search starts; the two kinds meet once the one with strikes waited 24
hours. The `Matchmaker` instance `anytime` has an alarm for that moment, which
matches every waiting search that can be matched.

## Live searches

`src/liveQueue.ts` and `src/livePairs.ts`. All live searches are in one
`Matchmaker` Durable Object, the instance `live`, apart from the Anytime
searches, so a player can have both. Each has a hibernating WebSocket and an
entry `search:<playerId>` in the storage of the object. `choose` of
`livePairs.ts` is a pure function of these searches and the time:

- The longest waiting search chooses first, among those of the same mode and
  race, of another player and of nobody in a block with them. The last stranger
  comes last, then a player of the other kind (with or without strikes), then the
  longest waiting one.
- A player with strikes is open to everybody after 20 seconds
  (`LIVE_STRUCK_WAIT_MS`).
- After 60 seconds (`LIVE_BOT_AFTER_MS`) without a match the search gets the bot.

A match adds the [open games](#open-games) of both in one statement, sets up the
room and sends `matched`. A search that closed or was replaced meanwhile takes
the game back, and the other one waits on. The match is kept as `match:<gameId>`
for 15 seconds (`LIVE_JOIN_MS`). Then the object asks the room
(`POST /join-check`): a game of two players has started when it is dealt, one
with the bot when the player joined. A game that did not start is deleted with
its open games, so it has no result and no strike; who joined waits on with the
time already waited. Only a game that started sets the last stranger. When the
room cannot be set up, the open games go and the object tries again after 5
seconds (`LIVE_RETRY_MS`).

A socket that the page closed (code `1000`, `1001` or none) deletes its entry,
except when a deploy closed it. A lost connection (another code or a socket
error) keeps it, and a restart can also drop the sockets without a word. Such an
entry takes part in no new match; when
its page connects again, it keeps its time waited. It is deleted 60 seconds
(`LIVE_RESUME_MS`) after its time for the bot.

### Free plan

- **Requests.** Nobody polls, and the client sends no message. A match of two
  takes about 5 Durable Object requests: the two upgrades, the setup of the room,
  the join check and the alarm for it. A search that ends with the bot takes about
  5 too. The free plan has 100,000 a day, shared with the games.
- **Duration.** The sockets hibernate and there is no timer in memory: the object
  is awake only for a connect, a close and its one alarm, which fires when a
  player with strikes opens up (20 s), when a search gets the bot (60 s) and when
  a match is checked (15 s).
- **Storage writes.** About 10 rows for each match in the object (entries, match
  and alarm), of 100,000 a day. D1 gets 2 open games and the last stranger of
  both.
- **Time.** In a local test, 200 searches at once are matched into 100 games in
  under 1 second.

## Who is online

`src/presence.ts`. A player's page gives a sign of life with the request that it
makes anyway: [`GET /api/me/games`](#get-apimegames) with the header
`X-Milestones-Visible`, which only a visible page sends. The server stores the
time in `players.seen_at`, unless the stored one is younger than 60 seconds
(`SIGN_EVERY_MS`) or the player turned "Show friends when I am online" off
(`players.show_online`; off also clears the time).

The state is worked out when a friend asks
([`GET /api/me/friends`](#get-apimefriends)), and no reply holds the time:

- `online`: the time is less than 90 seconds (`ONLINE_MS`) old.
- `in-game`: online, and the room of one of their live [open games](#open-games)
  says that they are connected and the game runs (`POST /playing`, one call for
  each such game of an online friend). Games against the bot and relaxed games do
  not count.
- else no state.

**Writes.** A sign of life writes one row (the columns have no index), at most
one a minute per player, however many devices and tabs. A player with Milestones
visible all day writes at most 1,440 rows, so the 100,000 rows a day of the free
plan, which all other writes share, would hold about 1,600 hours of visible play
a day.

## Notifications

Web Push, for a player who does not have Milestones open. `src/push.ts` sends to
every device of a player; `src/webPush.ts` does the encryption (RFC 8291,
`aes128gcm`) and the VAPID signature (RFC 8292) with WebCrypto, without a
package.

The server needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (a secret) and
`VAPID_CONTACT`. When one is missing, it offers and sends nothing. For a local
run, put them in the git-ignored `apps/server/.dev.vars`;
`node apps/server/scripts/vapid-keys.mjs` makes a pair.
[deploy.md](deploy.md#notifications-optional) is the guide of the owner.

| Route                 | Does                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/push`       | `{ "publicKey": string \| null }`; no sign-in                                                                                     |
| `PUT /api/me/push`    | stores the device: `{ endpoint, keys: { p256dh, auth }, turns? }`. `204`, `400` for a refused address or keys, `404` without keys |
| `DELETE /api/me/push` | removes the device of the player: `{ endpoint }`. `204`                                                                           |

`PUT` and `DELETE` need a signed-in player and follow the
[origin rule](#origin-rule).

An address must be `https` of a public host name, on the default port: no IP
address, no `localhost`, `.local`, `.internal`, `.lan` or `.home.arpa`. The
server follows no redirect.

A player has at most 10 devices; the oldest goes first. A device belongs to the
player who turned it on last. It is removed on turn off, on sign out of the
session that turned it on, with the account, and when the push service answers
`404` or `410`.

| Message          | Sent when                                   | Kept by the push service |
| ---------------- | ------------------------------------------- | ------------------------ |
| Found opponent   | a [search](#searches) of theirs made a game | 3 days                   |
| Invite to a game | `POST /api/games` invited a friend          | as long as the invite    |
| Rematch request  | the first vote for a rematch is stored      | 10 minutes               |
| Friend request   | a new request is stored, not a repeat       | 28 days                  |
| New friend       | somebody accepted the friend link           | 28 days                  |
| Your turn        | a turn of a relaxed game starts             | until the turn is over   |
| Reminder of it   | 12 hours of the turn are left               | until the turn is over   |

A message names the game by its full title (`modeTitle` of
`@milestones/protocol`): the game, its version when it has more than one, and
"Race" for a race. "Anytime" (`PACE_TEXT`) follows for an Anytime game, such as
"Milestones · Express · Race · Anytime": "Ana invites you to a game of
Milestones · Express · Anytime", "Your turn against Ben · Pile-up · Anytime".

"Your turn" goes only to devices stored with `turns` not `false`
(`migrations/0011_push_turns.sql`), and only when the player on turn has no
joined socket in that room with a visible page. A client of a relaxed game says
with `visibility` when its page is hidden or shown again, so a tab in the
background or a locked phone does not count. Nor is a player told at a deal that they caused and
are about to see: the friend who accepts an invite, and at a rematch whoever
sees the old room or just answered. The room keeps the time of the reminder
(`remindAt`) and its alarm sends it once. Games against the bot and live games
send neither.

Only the other player is told, and of a rematch request only a player who has
no live connection to that room. Sending runs after the reply (`waitUntil`), with
a limit of 10 seconds for each push service, and a failure only logs the status
or the kind of error, never an address.

## Origin rule

The origin of the app is `APP_ORIGIN` when it is set, and the origin of the
request otherwise. `npm run dev` sets it to the address of Vite,
`http://localhost:5173`.

`PATCH /api/me`, `DELETE /api/me`, `POST /api/auth/signout`, `POST /api/games`,
`POST` and `DELETE /api/games/:id/rematch`,
`POST` and `DELETE /api/games/:id/invite`,
`POST /api/games/:id/friend`,
the changes under `/api/me/friend-links`,
`POST /api/friend-link/open` and `accept`, and
`POST` and `DELETE /api/me/friends/:id`,
`POST` and `DELETE /api/search`, `POST` and `DELETE /api/me/blocks` and
`DELETE /api/me/blocks/:id`
change something for the player, so their `Origin` header must equal the origin
of the app. A missing or other `Origin` gets `403`, and nothing changes. The dev player does not lift
this rule:

```sh
curl -X PATCH 'http://localhost:8787/api/me?dev=Ana' \
  -H 'Origin: http://localhost:5173' -d '{"name":"Ana B"}'
```

## Dev player

A developer can act as a test player without Google. `?dev=<name>` on
`/api/me` and the routes below it, `POST /api/games` or the upgrade picks that player, when both conditions hold:

1. The variable `DEV_SIGN_IN` is `true`. The `dev` script of `apps/server` sets
   it; `wrangler.toml` must not.
2. The host of the request is `localhost` or `127.0.0.1`.

The session cookie is then not read and no cookie is set, so two tabs of one
browser can be two players. The first use of a name creates the player, with
`nameChosen: true` and the name cut to the name rule; a later rename stays.
When a condition does not hold, `?dev` has no effect.

## Sign in with Google

`apps/server/src/google.ts` signs a player in with the authorization code flow
of OpenID Connect, with PKCE. It asks for the scope `openid profile`, never for
an email address.

It needs the variables `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` of a
Google OAuth client. For a local run, put them in `apps/server/.env`, which git
ignores. The redirect address of the client is `/api/auth/google/callback` on
the [origin of the app](#origin-rule). The callback redirects the player to that
origin too.

- The start route keeps `state`, `nonce`, the PKCE verifier and `returnTo` in
  the cookie `__Host-oauth` for 10 minutes. `returnTo` must start with `#/`,
  otherwise it is `#/`.
- The callback checks `state`, exchanges the code, and checks the claims `iss`,
  `aud`, `exp` and `nonce` of the ID token. The first sign-in of a subject
  creates the player, with `given_name` as the suggested name. It then creates
  the session and clears `__Host-oauth`.
- Every failure, a cancel at Google too, clears `__Host-oauth`, creates no
  session and logs the reason without the code, the tokens or the subject.

## Sessions

`apps/server/src/sessions.ts` creates, reads and ends a sign-in session.
[Sign in with Google](#sign-in-with-google) creates one, `/api/me` reads it and
`POST /api/auth/signout` ends it.

The cookie `__Host-milestones` holds 32 random bytes in base64url. The D1 table
`sessions` stores only the SHA-256 of that value. A session is valid for 30 days
after `seen_at`. A read more than a day after `seen_at` updates it and returns a
fresh `Set-Cookie` for the response, so the row is written at most once a day. A
read of an expired session deletes it. Creating a session also deletes every
expired one, so a session whose cookie never comes back does not stay.

## Database

Players, sessions, friendships, game invites, open games and finished games live in the D1 database `milestones`, bound as `DB` in
`apps/server/wrangler.toml`. `apps/server/src/players.ts` is the player store.

| Table                | Columns                                                                                                                                                       | Holds                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `players`            | `id`, `name`, `name_chosen`, `created_at`, `show_online`, `seen_at`, `last_stranger_id`                                                                       | one row per player                                                                 |
| `identities`         | `provider`, `subject`, `player_id`                                                                                                                            | who signs in as a player; `provider` is `google` or `dev`                          |
| `sessions`           | `token_hash`, `player_id`, `created_at`, `seen_at`                                                                                                            | one row per [session](#sessions)                                                   |
| `open_games`         | `game_id`, `player_id`, `mode`, `opened_at`, `moved_at`, `bot`, `relaxed`, `turn`, `ends_at`, `level`, `race`, `bots`                                         | one row per seated player of an [open game](#open-games)                           |
| `games`              | `id`, `mode`, `started_at`, `ended_at`, `starter`, `winner`, `end_reason`, `hands`, `seed`, `rematch_of`, `log`, `bot`, `relaxed`, `level`, `race`, `players` | one row per finished game; `log` is the event log as gzip-compressed JSON          |
| `game_players`       | `game_id`, `seat`, `player_id`, `ended_at`, `won`, `summary`                                                                                                  | one row per seat of a finished game; `player_id` is NULL when the account is gone  |
| `rematch_invites`    | `game_id`, `asker_id`, `asked_id`, `mode`, `asked_at`, `race`                                                                                                 | one row per open [rematch request](#rematch-requests)                              |
| `game_invites`       | `game_id`, `asker_id`, `asked_id`, `mode`, `asked_at`, `relaxed`, `race`                                                                                      | one row per open [invite](#game-invites)                                           |
| `friendships`        | `id`, `asker_id`, `asked_id`, `asked_at`, `state`                                                                                                             | one row per pair of [friends or request](#friends)                                 |
| `friend_links`       | `code_hash`, `player_id`, `ends_at`, `id`, `name`, `made_at`, `joins`                                                                                         | one row per [friend link](#friend-link)                                            |
| `searches`           | `player_id`, `mode`, `race`, `asked_at`, `struck`, `game_id`                                                                                                  | one row per waiting [search](#searches); `game_id` is set only while it is matched |
| `blocks`             | `id`, `blocker_id`, `blocked_id`, `created_at`                                                                                                                | one row per blocked player                                                         |
| `friend_link_misses` | `player_id`, `misses`, `since`                                                                                                                                | the wrong codes of a player in the hour                                            |

The schema is in the SQL files of `apps/server/migrations/`, applied in the
order of their numbers. Cloudflare can restore
deleted data for up to 30 days, in D1 by
[Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) and in a
`GameRoom` by
[point-in-time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
A schema change is a new file there. `npm run dev`
applies the new ones to the local database, and the server tests apply all of
them to their own database. To apply them by hand, run this in `apps/server`:

```sh
npx wrangler d1 migrations apply DB --local
```

`apps/server/src/games.ts` writes and reads the finished games. `saveGame` stores
a game and both its players in one batch, and a repeat changes nothing.
`readStatsCounts` and `listFinishedGames` read the games of one player, and
`readLog` gives the event log of a saved game. When and how often a room saves
is in [Saving and deleting a finished game](#saving-and-deleting-a-finished-game).

A row of `games`:

| Column       | Meaning                                                                            |
| ------------ | ---------------------------------------------------------------------------------- |
| `id`         | the id of the `GameRoom`                                                           |
| `mode`       | `standard`, `express` or `flip`                                                    |
| `started_at` | the time of the deal, epoch milliseconds                                           |
| `ended_at`   | the time of the change that ended the game                                         |
| `starter`    | the seat that the coin toss picked, `0` or `1`                                     |
| `winner`     | the winning seat                                                                   |
| `end_reason` | `completed`, `resign`, `timeout-forfeit` or `abandon`                              |
| `hands`      | the number of the last hand, also when the game ended within it                    |
| `seed`       | the shuffle seed                                                                   |
| `rematch_of` | the id of the game this is a rematch of, or NULL                                   |
| `log`        | the [event log](#sql-table-events): a gzip-compressed JSON list of `{ at, entry }` |
| `bot`        | `1` for a game against the [bot](#the-bot), whose `game_players` row has no player |
| `relaxed`    | `1` for a [relaxed game](#relaxed-games), and for one against the bot              |
| `level`      | the level of the bot; NULL against a person, and Normal in an older bot game       |
| `race`       | `1` for a [race](#race)                                                            |

A row of `game_players`, one for each seat:

| Column      | Meaning                                                |
| ----------- | ------------------------------------------------------ |
| `game_id`   | the game                                               |
| `seat`      | `0` or `1`                                             |
| `player_id` | the player of the seat; NULL when they have no account |
| `ended_at`  | as in `games`                                          |
| `won`       | `1` for the winner, else `0`                           |
| `summary`   | the [summary](#game-summary) of this seat, as JSON     |

### Game summary

`summarize` in `apps/server/src/summary.ts` derives the numbers of each seat
from the event log alone. They are stored in `game_players.summary`.

| Field            | Definition                                                                 |
| ---------------- | -------------------------------------------------------------------------- |
| `hands`          | hands that were scored (`handEnded` events), the same for both seats       |
| `milestones`     | scored hands in which the seat had laid down its milestone                 |
| `penalty`        | the sum of the seat's penalty points over the scored hands                 |
| `hits`           | `hit` events of the seat that stayed; a pair is one hit                    |
| `blocksPlayed`   | `blocked` events of the next seat: the Blocks the seat played              |
| `blocksReceived` | `blocked` events of the seat: a turn it lost to a Block                    |
| `timeouts`       | `timeout` entries of the seat, which only old logs have                    |
| `drops`          | `drop` entries of the seat, and returns that have no such entry            |
| `reconnects`     | `rejoin` entries of the seat, without those after a deploy                 |
| `turnMs`         | a list with the duration of each counted turn of the seat, in milliseconds |

A `tookBack` event removes the hits of its turn: only what stayed counts.

The log of a room dealt by an earlier version has no `drop` entry for a drop
before the deal. A `rejoin` entry without one, and not after a deploy, counts as
that drop too, so a seat never has more `reconnects` than `drops`.

A Block that starts the discard pile of a deal gives no `blocked` event, so the
turn that it costs counts in neither field.

A hand that is cut short by a resignation, a forfeit or an abandon is not
scored. It does not count in `hands`, `milestones` or `penalty`, although
`games.hands` includes it.

A turn starts at the deal, after a `timeout` entry of an old log, and after a move that
discards, goes out or deals a new hand. A turn counts in `turnMs` when a move of
its player ends it with a discard or by going out. Its duration is the time from
the start of the turn to that move. These turns are not counted:

- a turn that the timeout move of an old log ended,
- a turn in which the player dropped or came back, also when the drop was in an
  earlier turn or before the deal.

A drop of the other player does not leave a turn out.

The `PlayerStats` of [`GET /api/me/stats`](#get-apimestats) are computed in
`apps/server/src/stats.ts` from the player's saved games, in the order of their
end. [The database counts them](#how-the-stats-are-counted).

| Field                                 | Definition                                                         |
| ------------------------------------- | ------------------------------------------------------------------ |
| `total`, `modes`                      | `{ games, wins, losses }`, over all games and per mode             |
| `bot`, `botLevels`                    | the same for the games against the bot, together and per level     |
| `winRate`                             | wins divided by games                                              |
| `streak`                              | `{ won, length }`: the latest run of equal results                 |
| `longestWinStreak`                    | the longest run of wins                                            |
| `strikes`                             | games lost with the end reason `timeout-forfeit` or `abandon`      |
| `drops`, `reconnects`                 | the sums over all games                                            |
| `blocksPlayed`, `blocksReceived`      | the sums over all games                                            |
| `medianTurnMs`                        | the median of all `turnMs` of the last 20 live games               |
| `milestonesPerHand`, `penaltyPerHand` | the sum of `milestones` or `penalty` divided by the sum of `hands` |
| `hitsPerGame`                         | the sum of `hits` divided by games                                 |
| `winRateStarting`, `winRateSecond`    | the win rate of the games the player started, or did not start     |

A race counts as a game of its mode, with wins and streaks. `penaltyPerHand`
leaves races out, which have no penalty points.

Rates are fractions from 0 to 1.

### How the stats are counted

The saved games are the only source: no table stores totals. `readStatsCounts`
in `apps/server/src/games.ts` sends one batch of three statements, so all
numbers come from the same moment. `statsOf` in `apps/server/src/stats.ts` turns
the result into `PlayerStats`.

| Statement  | Rows to the Worker                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------- |
| sums       | one for each combination of mode, won, bot, level, race, group and starter that the player has    |
| streaks    | at most 1: the current streak and the longest winning streak, found with window functions         |
| turn times | at most 20: the `turnMs` of the last 20 live games of two against people (not relaxed, not a bot) |

The number of rows does not grow with the number of games. The statements find
the games with the index `game_players_player` and each game with its primary
key. The query plans show no scan of a whole table.

Measured on the local D1 of the tests (2026-12-25), for a player with ten turn
times in each game. "Before" is one row for each game, counted in the Worker.
"Request" is the median time of the queries and the count. "Parse" is the time
to parse the JSON of the rows in Node.

| Games  | Rows before / after | Bytes before / after | Request before / after | Parse before / after |
| ------ | ------------------- | -------------------- | ---------------------- | -------------------- |
| 100    | 100 / 40            | 34 kB / 5.9 kB       | 1 ms / 1 ms            | 0.1 ms / 0.01 ms     |
| 1,000  | 1,000 / 40          | 341 kB / 6.0 kB      | 6 ms / 4 ms            | 0.9 ms / 0.01 ms     |
| 10,000 | 10,000 / 40         | 3.4 MB / 6.2 kB      | 48 ms / 36 ms          | 8 ms / 0.01 ms       |

The database still reads every game of the player. D1 counts these reads for
[its limits](https://developers.cloudflare.com/d1/platform/pricing/): about 10
rows for each game in one request (96,000 for 10,000 games), where the query
before read about 3.

## Open games

A signed-in player has at most 5 open games. The D1 table `open_games` holds
one row for each seated player of each game. `apps/server/src/openGames.ts` is
its only reader and writer. [`GET /api/me/games`](#get-apimegames) lists them.

- Each waiting [search](#searches) counts as one of the 5 too.
- A row is added before the player gets the room or the seat: by
  `POST /api/games` for the creator, by the room for the player of a new seat,
  and by a finished room for both players of its rematch. One `INSERT` counts
  the player's rows and adds the new one, so requests sent at the same moment
  cannot pass the limit together. A repeat for a game the player is in is
  allowed.
- The row is removed again when the room of a new game or a rematch cannot be
  set up.
- The room removes the rows when it
  [saves the finished game](#saving-and-deleting-a-finished-game) and when the
  room is deleted.
- A move that comes an hour or more after the room last did so (or after the
  room was created) sets `moved_at` on the rows of the game, and so does each
  write of the turn. A row whose
  `moved_at`, or else `opened_at`, is older than 25 hours does not count, so a
  missed removal cannot lock a player out. A [room](#turn-timer) ends 24 hours
  after its last move, so a row counts as long as its room lives. A row of a
  game against the [bot](#the-bot) (`bot` = 1) counts for 30 days and 1 hour,
  one of a [relaxed game](#relaxed-games) for 14 days and 1 hour.
- At the deal and at each change of turn of a game between two players, the room
  writes `turn` (1 for the player on turn) and `ends_at` (the deadline). A write
  that fails is tried again by [alarm](#alarms) after 5 seconds, then twice as
  long each time, up to one hour, and with the next move. A relaxed game notes
  the pending write (`rowDue`) before it asks D1, so a restart repairs it too.
- When D1 fails, no game is created and no seat is given. A failed removal is
  logged and never stops a game.

At the limit, `POST /api/games` answers `409`, and a `join` for a new seat gets
`too-many-games`. A player who has a seat is let in.

An [invite](#game-invites) does not count for the friend until they join. At the
limit their `join` gets `too-many-games`, and the invite stays.

A [rematch](#game-over-and-rematch) is refused when a seated player is at the
limit. The finished game does not count, also while its row is still there.

## Game invites

A player can invite a [friend](#friends) to a game with the `friendshipId` of
[`POST /api/games`](#post-apigames). The room keeps the second seat for that
friend: any other player, also one with the link, gets `room-full`. The room
decides who may sit. The D1 table `game_invites` only shows the invite to the
friend, in [`GET /api/me/games`](#get-apimegames).
`apps/server/src/gameInvites.ts` is its only reader and writer, apart from the
deletion of an account.

- Two players have at most one open invite, whoever asked; a unique index holds
  this also for requests at the same moment.
- A friendship that ends later does not end an open invite.
- A live invite lives 10 minutes from the creation of the game, a relaxed one 7
  days. The friend joins it as any game, with a [`join`](#joining) on its socket,
  which removes the invite. A relaxed invite can also be
  [accepted over HTTP](#post-apigamesidinvite).
- Until then the invite ends by
  [`DELETE /api/games/:id/invite`](#delete-apigamesidinvite), by the deletion of
  the friend's account, or when its time is over. The room then removes the
  invite and the open game, deletes its storage and closes every socket with the
  close code 1008 after an `error`: `invite-declined` when the friend declined,
  `invite-expired` when the time is over, and `expired` when the player who asked
  took it back.
- When D1 fails at that moment, the room stays. A `DELETE` gets `503`, and an
  overdue invite is tried again after 5 seconds. The friend gets no seat
  meanwhile.

## Groups

A game of 3 to 6 seats (`POST /api/games` with `seats`; Express takes 3 at
most) first has a waiting room in its `GameRoom`. `apps/server/src/lobby.ts`
holds what it decides, `room.ts` does it. A game of two is as before.

Every `join` of a waiting room gets `joined`, with `opponentName` null, and the
`room` message, which is sent again to everybody after each change:

| Field      | Meaning                                                            |
| ---------- | ------------------------------------------------------------------ |
| `gameId`   | the game                                                           |
| `mode`     | `standard`, `express` or `flip`                                    |
| `pace`     | `live` or `relaxed`, as chosen                                     |
| `race`?    | `true`                                                             |
| `size`     | the number of seats; `size - seats.length` are free                |
| `you`      | the index of the receiver in `seats`                               |
| `host`     | the index of who made the game, or null without a seat             |
| `startsAt` | while a started live game waits: when it deals, epoch ms           |
| `revision` | changes when the seats do; `removeSeat` sends it back              |
| `seats`    | `{ state: joined, invited or bot, name, connected, bot?, level? }` |

- Whoever has the link takes a free seat. The seat of an invited friend is kept.
  Who cannot sit gets `room-full` with "This game is full": no seat is free, the
  host removed them, or a player who sits [blocked](#post-apimeblocks-and-delete-apimeblocks) them.
- The bots are named Milo, Luna, Otto, Pip and Fern; `addBot` takes the first
  name that no seat has.
- [`GET /api/me/games`](#get-apimegames) gives an open group with two or more
  others `others` and `turnName`, and an invite to a group `others`.
- Only the host sends `start`, `addBot` and `removeSeat`; others get
  `not-host`. `start` needs 2 seated players or bots (`too-few-players`), and
  `addBot` a free seat (`no-free-seat`). `removeSeat` with an old `revision`
  gets `seats-changed`. A removed player's socket gets `removed`, one of a
  player who left by themselves `left`.
- The game starts by itself when every seat is taken.
- **Live:** when a seated player is not connected at the start, the room waits
  15 seconds (`startsAt`). Then whoever is not there is taken out, without a
  loss. With fewer than 2, or no person, left, it waits on and keeps the seat of
  the host.
  Only invited players can still sit during the wait.
- **Anytime,** and one person with bots: dealt at the start.
- At the deal every socket gets `joined` again, because seats can have moved,
  and the invites that are left end.
- `POST /api/games/:id/invite` accepts an Anytime invite (`409`
  `room-full` when the game is full for the player). `DELETE` on it declines an
  invite or leaves the seat, and for the host ends the game.
- The invites end after 10 minutes or 7 days, as of two. A live waiting room
  ends 10 minutes after the last player sat down, an Anytime one 7 days after it
  was made.

In the running game:

- `claimTimeout` by any player who still plays means "go on without": the
  player on turn is out, with a loss and a strike. `resign` takes out the
  sender. The others go on; the last one left wins. A game that no person plays
  any more ends at once, with a bot as the winner.
- Who is out keeps their socket and view, and no longer has the game among their
  open games.
- One person with bots is a game against the bot: no clock, no strike, counted in
  `bot`. With two or more people the clock of the pace holds, and the bots move 1
  second apart.
- `gameOver` has `places` by seat: the winner first, then by milestones, then by
  points; equal seats share a place. [Pile-up](#pile-up) orders them otherwise.
- With three and more there is no one opponent: `POST /api/games/:id/friend`
  takes `?seat=` and `POST /api/me/blocks` takes `seat` in its body. Without
  one, or with your own seat, they answer `404`.

**Rematch:** the first `rematch` of a group opens a new waiting room with the
same mode, pace, race, size and bots. The sender is its host, and everybody else
of the last game has a kept seat. `gameOver` names it in `rematchGameId`, and the
others get a [rematch request](#rematch-requests): accepting answers with that
game, declining frees the seat.

### Free plan for 6 players

Simulated with the bot, a game of 6 takes about 400 to 950 moves in 120 to 410
turns (Standard 600 to 950 moves, Flip 400 to 500, a Standard race 580 to 900).

| Per live game of 6          | About            | Free plan a day | Games a day |
| --------------------------- | ---------------- | --------------- | ----------- |
| Durable Object requests     | 60 (messages/20) | 100,000         | 1,600       |
| Durable Object rows written | 3,000 (3 a move) | 100,000         | 33          |
| D1 rows written (2 a turn)  | 900              | 100,000         | 110         |

- The sockets hibernate, so 6 connected players cost no duration while nobody
  moves. Messages to the players are free.
- The rows written of the Durable Object are the limit: about 30 long games of 6
  a day, shared with all other games.
- A live group writes only the rows of who had and who has the turn, and all of
  them once an hour. An Anytime group writes a row for each player at every turn
  (about 2,400 a game, spread over its days), so that each list of games is
  right.

## Race

`POST /api/games` with `"race": true` creates a race: the first through all
milestones wins, without penalty points (see [the rules](rules.md#race)). The
room keeps it, deals the game with it and hands it on to a rematch. `joined`,
the `view`, `gameOver`, the list of games and the saved game say so. Turn time,
relaxed games, the bot, resigning and strikes work as in other games.

## Relaxed games

`POST /api/games` with `friendshipId` and `"pace": "relaxed"` invites a friend
to a game at their own pace. It is the same `GameRoom` with `pace: "relaxed"`.

- **By link.** Without `friendshipId` the second seat is for whoever opens the
  link first and joins. The link works for 7 days from the creation of the game,
  also after the creator came and went. Then the room deletes itself, and a
  `join` gets `expired`. Once the other player joined, anybody else gets
  `room-full`. While it waits it counts as an open game of its creator, who can
  end it by [`DELETE /api/games/:id/invite`](#delete-apigamesidinvite).
- **Deal.** For an invite, the room deals when the friend accepts, by
  [`POST /api/games/:id/invite`](#post-apigamesidinvite) or by a `join`. Neither
  player needs to be connected. A rematch keeps the pace and is dealt at once.
- **Turn.** A turn has 3 days. The [turn rules](#turn-timer) of a live game hold
  with that time: no automatic move, a late move is allowed and gives 3 new
  days, and after the time the other player can send `claimTimeout`.
- **End.** A game without a move for 14 days ends without a result.
- **Connections.** A closed socket is no drop: no `drop` or `rejoin` is logged,
  and a deploy changes no time.
- **Stats.** It counts as a game against a person, except for the median turn
  time.

## The bot

A game against the bot (`POST /api/games` with `"opponent": "bot"`) has the
player in seat 0 and the bot, `Milo`, in seat 1: a seat without a player and
without a socket (`apps/server/src/bot.ts`). The room deals at once, so the
player's first join gets the state of a running game.

Every reply that names the bot marks it: `opponentBot: true` in `joined`,
`bot: true` and `level` on its seat in `state`, and `bot: true` and `level` on the game in
[`GET /api/me/games`](#get-apimegames). Nobody else can take its seat, and it
cannot be asked to be a friend (`404`).

**Pace.** The room is _relaxed_: `state.deadline` is always `null`,
`claimTimeout` answers `claim-too-early`, and the game ends without a result
after 30 days without a move. It counts toward the limit of
[open games](#open-games) for all of that time.

**Level.** `easy`, `normal` or `hard`, set when the game is created and kept by
a rematch (see [engine.md](engine.md#bot)). The room keeps it in the key `room`;
a room or a row without one is Normal.

**Moves.** The bot chooses with `chooseAction` of the engine, from the player
view of seat 1, the level, the seed of the game (which only makes the mistakes
of Easy repeatable) and the cards the player visibly took from the discard pile
and still holds (`picked` in the key `game`). The room makes one move for each [alarm](#alarms), through
the same path as a move of a player, and logs it as a `move` of seat 1:

- The next move is due 1 second after the last change while the player is
  connected, and at once while they are not. When they leave, it is due at once.
- The first move of a new game waits 1 second also with nobody there, so that
  the player, who connects just after, sees it.
- `botAt` in the stored game holds when it is due, so a restart or a deploy goes
  on where the game was. A join sets the alarm again.
- When the bot fails or chooses an illegal move, the room logs an error and
  draws from the pile, or discards the first card of the hand, instead.

**Rematch.** The bot agrees at once: the `rematch` message of the player opens
the new game.

**Time.** A test (`apps/server/test/botOpponent.test.ts`) measures each alarm
with a move of the bot over full games of every mode and prints the longest. It
was about 30 ms on a developer machine, far below the 30 seconds of CPU time
that a Durable Object has for one event. The longest move of Hard in the
simulations of the engine was below one second.

## Pile-up

A room of the mode `pileup` plays the rules of DESIGN.md section 5,
[engine.md](engine.md) and the same room rules as the other modes: seats,
reconnect, turn time, leaving, bots, rematch and saving.
`apps/server/src/play.ts` is the one seam: it chooses the engine by the game of
the room, for the deal, a move, the view, a forfeit, the move of the bot, its
plain move and whether a turn ended. Each engine has its own file in
`apps/server/src/play/`.

- `passOn: false` of [`POST /api/games`](#post-apigames) makes a game in which
  penalties cannot be passed on. The key `room`, the `deal` entry of the log, a
  rematch and the `room` message keep it, and `joined` tells it.
- `call` and `catch` of a player who is not on turn are accepted, logged as a
  `move` and leave the deadline as it is.
- While a player can be caught, the bot waits 2.5 seconds instead of 1. It
  calls and catches only on its own turn.
- The bot moves with `choosePileAction`. When it fails, it takes the penalty,
  keeps the drawn card or draws.
- `gameOver.handPenalties` holds per hand the points that each seat won in it:
  only the winner of the hand has points, and nobody has any in a race.
- `gameOver.handWinners` holds per hand the seat that went out, or null. A hand
  can be won with no points.
- `gameOver.places` of a group is by points, the most first. In a race it is by
  the points left in the hand, the fewest first, and who left comes last.
- The [summary](#game-summary) has the hands, turn times, drops, reconnects and
  timeouts. `milestones`, `penalty`, `hits` and the Block numbers are 0.
- [`GET /api/me/stats`](#get-apimestats) counts a Pile-up game as every other
  one and has its own line in `modes`. It stays out of `milestonesPerHand`,
  `penaltyPerHand`, `hitsPerGame` and the Block numbers.
- [Notifications](#notifications) name the game "Pile-up", without a version.
- The [Anytime search](#searches) and the [live search](#live-searches), with
  its bot, take the mode. Such a game always allows passing on.
- `lastHandEnd` and `lastMoves` of [`state`](#state) work as in the other modes.

## Blind Dozen

A room of the mode `dozen` plays the rules of DESIGN.md section 5,
[engine.md](engine.md#blind-dozen) and the same room rules as the other modes:
seats (2 to 6), reconnect, turn time, leaving, bots, rematch, saving, both
searches and notifications. `apps/server/src/play/dozen.ts` is its file.

- The intents are `draw` (without a `source`), `takeDiscard`, `place`, `flip`
  and `resign`. Those of other games answer `wrong-step`.
- The engine chooses who starts, so the `starter` of the `deal` entry is that
  seat and not a coin toss.
- A card that lies face down is in no message. The `cardId` of `drew` goes only
  to who drew, also in `lastMoves`.
- The bot moves with `chooseDozenAction`. When it fails, it draws, or places the
  drawn card on its first card.
- `gameOver.handPenalties` holds per hand the points of each seat, after the
  doubling. There is no `handWinners`.
- `gameOver.columns` holds per seat the columns that left the game, and
  `gameOver.handsClosed` the hands that the seat closed.
- `gameOver.places` of a group is by points, the fewest first; who left comes
  last.
- The [summary](#game-summary) has the hands, turn times, drops, reconnects and
  timeouts. `milestones`, `penalty`, `hits` and the Block numbers are 0.
- [`GET /api/me/stats`](#get-apimestats) counts a game as every other one, with
  its own line in `modes`. `modes` has no `dozen` while the player has no such
  game, so a page that does not know the mode can still read the reply. It
  stays out of `milestonesPerHand`, `penaltyPerHand`, `hitsPerGame` and the
  Block numbers.
- [Notifications](#notifications) name the game "Blind Dozen".

The web app has no table for the mode yet and does not offer it. A page that
opens such a game asks to reload, as it does for a mode that it does not know.
In the lists, a mode that a page does not know is named "New game".

## Step-up

A room of the mode `stepup` plays the rules of DESIGN.md section 5,
[engine.md](engine.md#step-up) and the same room rules as the other modes:
seats (2 to 6), reconnect, turn time, leaving, bots, rematch, saving, both
searches and notifications. `apps/server/src/play/stepup.ts` is its file.

- The intents are `build`, `endTurn`, `endTurnEmpty` and `resign`. Those of
  other games answer `wrong-step`.
- The engine draws the starter by lot, so the `starter` of the `deal` entry is
  that seat.
- A card in another hand, in the draw pile or face down in an own pile is in no
  message. The `cardIds` of `drewCards` go only to who drew, also in
  `lastMoves`.
- The bot moves with `chooseStepupAction`, one move at a time. When it fails, it
  puts its first card on its first discard pile, or ends the turn with an empty
  hand.
- A game has one hand and no points: `gameOver.handPenalties` is empty and there
  is no `handWinners`.
- `gameOver.places` of a group is by the cards left in the own pile, the fewest
  first; who left comes last.
- The [summary](#game-summary) has the hands, turn times, drops, reconnects and
  timeouts. A completed game has one hand, and a game that a resign or a forfeit
  ends has none. `milestones`, `penalty`, `hits` and the Block numbers are 0.
- [`GET /api/me/stats`](#get-apimestats) counts a game as every other one, with
  its own line in `modes`. `modes` has no `stepup` while the player has no such
  game. It stays out of `milestonesPerHand`, `penaltyPerHand`, `hitsPerGame` and
  the Block numbers.
- [Notifications](#notifications) name the game "Step-up".

The web app has no table for the mode yet and does not offer it. A page that
opens such a game asks to reload, as it does for a mode that it does not know.

## Storage of `GameRoom`

Each game has one `GameRoom` with its own SQLite storage. The types are in
`apps/server/src/storage.ts`. A change to the schema must keep the rooms that
are already written readable.

### KV key `room`

Written when the game is created.

| Field            | Type            | Meaning                                                               |
| ---------------- | --------------- | --------------------------------------------------------------------- |
| `gameId`         | string          | the id of the Durable Object                                          |
| `mode`           | mode id         | `standard`, `express`, `flip`, `pileup`, `dozen` or `stepup`          |
| `createdAt`      | number          | creation time, epoch milliseconds                                     |
| `waitingSince`   | number, absent  | when the second player took the seat                                  |
| `seats`          | `Seat` per seat | seat 0 is the creator                                                 |
| `invitedId`      | string, absent  | the friend the second seat is kept for                                |
| `race`           | `true`, absent  | a [race](#race)                                                       |
| `passOn`         | `false`, absent | [Pile-up](#pile-up) without passing on                                |
| `rematchOf`      | string or null  | null for a new game                                                   |
| `rematchVotes`   | booleans        | one per seat, all `false` for a new game                              |
| `rematchGameId`  | string or null  | null for a new game                                                   |
| `rematchAskedAt` | number, absent  | when the first rematch vote came                                      |
| `ending`         | `Ending`        | absent until the game ends                                            |
| `summaries`      | summaries       | absent until the game ends; the [summary](#game-summary) of each seat |
| `record`         | object          | absent until the game ends; the times and penalties of `gameOver`     |

An `Ending` is what a finished room still has to do. Times are in epoch
milliseconds. A room that finished before games were saved has none until it
tries to open a rematch; it then gets one with `saved: true`.

| Field            | Type           | Meaning                               |
| ---------------- | -------------- | ------------------------------------- |
| `endedAt`        | number         | the end of the game                   |
| `saved`          | boolean        | whether the game is in D1             |
| `saveAttempts`   | number         | save attempts so far                  |
| `nextSaveAt`     | number or null | when to try the save again            |
| `rematchRetryAt` | number or null | when to try to open the rematch again |

A `Seat`:

| Field          | Type           | Meaning                            |
| -------------- | -------------- | ---------------------------------- |
| `playerId`     | string or null | null while the seat is empty       |
| `name`         | string or null | the player's name                  |
| `connected`    | boolean        | false for a new seat               |
| `version`      | string, absent | `CF_VERSION.id` at the last `join` |
| `lostToDeploy` | true, absent   | a deploy caused the last drop      |
| `bot`          | true, absent   | the seat of the [bot](#the-bot)    |

A relaxed room, and one against the bot, has `pace: "relaxed"` in the key
`room`; a live one has no `pace`. In the key `game`, `botAt` is when the next move of the bot is due, and
is absent when it is not the bot's turn. With a bot the key `room` also has its
`level`, and the key `game` has `picked`, the ids of the cards the player took
from the discard pile and still holds.

### KV key `game`

Absent before the deal. The deal writes it, and each accepted move updates it.

| Field           | Type           | Meaning                                                            |
| --------------- | -------------- | ------------------------------------------------------------------ |
| `state`         | engine state   | the whole game: `GameState`, or `PileState` of Pile-up             |
| `seed`          | string         | the shuffle seed                                                   |
| `seedHash`      | string         | the hash of the seed                                               |
| `deadline`      | number or null | when the time of the turn is over; null once ended, or with a bot  |
| `movedAt`       | number         | the time of the deal or of the last move                           |
| `tookBack`      | `true`, absent | the player on turn took a lay down back: the deadline stays        |
| `openRenewedAt` | number, absent | when a move last renewed the rows of the [open games](#open-games) |
| `rowDue`        | object, absent | `{ at, attempts }`: the next write of the turn to those rows       |

A running game that an earlier version wrote has no `movedAt`, and may have
`pausedRemaining` and `graceDeadline`. The room replaces them when it next reads
the game: the turn gets 60 new seconds and `movedAt` is that moment. Its seats
may still hold `graceUsed` and `graceDeadline`, which nothing reads.

### SQL table `events`

The event log, with enough to replay the game and to derive its
[summary](#game-summary). The room creates the table when it first uses it.

| Column | Type                | Meaning                       |
| ------ | ------------------- | ----------------------------- |
| `seq`  | INTEGER PRIMARY KEY | assigned by SQLite, the order |
| `at`   | INTEGER NOT NULL    | time of the entry, epoch ms   |
| `json` | TEXT NOT NULL       | one `LogEntry` (`src/log.ts`) |

The log entries:

| `type`    | Fields                     | Written when                                                                                 |
| --------- | -------------------------- | -------------------------------------------------------------------------------------------- |
| `deal`    | `starter`, `race`?         | the first hand is dealt; the first entry of every log                                        |
| `move`    | `seat`, `intent`, `events` | an intent is accepted, `resign` too                                                          |
| `forfeit` | `seat`, `events`           | the other player [ends the game](#turn-timer); `seat` did not respond                        |
| `timeout` | `seat`, `events`           | only in old logs: the timeout move was played for the seat                                   |
| `abandon` | `seat`, `events`           | only in old logs: the game was abandoned for the seat                                        |
| `drop`    | `seat`                     | a [drop](#disconnects-and-reconnects) in a running game, but not one by a deploy             |
| `rejoin`  | `seat`, `afterDeploy`?     | the seat comes back to a running game; `afterDeploy` is true when a deploy closed its socket |

`intent` is the client message, and `events` are the engine's events,
unfiltered. The `deal` entry of a Pile-up game without passing on has
`passOn: false`. A refused intent or claim, a replaced socket and a disconnect before
the deal or after the end write nothing. A room dealt by an earlier version can
have a `rejoin` without a `drop`.

### Replay

`replay(mode, seed, log)` in `apps/server/src/replay.ts` rebuilds a game. It
takes the entries without their times, deals from the seed and the `starter` of
the `deal` entry, and applies every `move`, `forfeit`, `timeout` and `abandon`
entry with the engine. `drop` and `rejoin` do not change the game and are skipped.

It returns the final state of the engine of the mode, or `{ index, error }` for the first entry that
does not fit: `no-deal` when the log does not start with a deal, `second-deal`,
`not-your-turn` for a forfeit or a timeout of the seat that is not on turn, or
the engine's
error. No route calls it.

## Saving and deleting a finished game

The change that ends a game stores `ending` in the room, with a save due in 5
seconds, so a room that restarts still saves. The room then broadcasts the
result and saves at once, without holding back other messages: `saveGame` writes the [database](#database) rows, and
the game is removed from the [open games](#open-games).

If either step fails, the room logs `could not save the game` with its id and
tries again by [alarm](#alarms). It waits 5 seconds after the first failed
attempt and twice as long after each next one, up to one hour. It keeps trying
until the save succeeds.

A saved room is deleted 24 hours after the end of the game: all of its storage
goes, and each open socket gets `expired` and is closed with code `1008`. A
later `join` gets `expired` too. The saved rows stay. A room that is not saved
is not deleted.

## Turn timer

A game against the [bot](#the-bot) has no turn timer. A live turn has the `turnSeconds` of the mode's profile: 60 seconds in
`standard`, `express` and `flip`. The timer starts at the deal. A `discard` and
the deal of a new hand start the next turn with the full time, also when a Block
gives the same player that turn.

When the time is over, nothing happens by itself: no move, no change of turn and
no loss. The player can still play. A draw, a lay-down or a hit does not add
time, with two exceptions: a move made after the time is over gives 60 new
seconds, and a move leaves at least 10 seconds before the other player can claim
the game.

A turn with a take back (`takeBack` or `changeLayDown`) keeps its deadline: no
later move of that turn adds time, also not one of those two exceptions, so
changing again and again cannot stretch the clock. The room keeps `tookBack` in
the key `game` until the turn ends.

The waiting player ends the game with `claimTimeout`. The room checks, after it
noticed any deploy:

| Refused when                 | `code`            |
| ---------------------------- | ----------------- |
| the game is not dealt        | `not-started`     |
| the game has ended           | `game-over`       |
| it is the claimer's own turn | `claim-own-turn`  |
| `deadline` has not passed    | `claim-too-early` |

A refusal changes nothing. Otherwise the claimer wins with the end reason
`timeout-forfeit`, which is one strike for the other player, and each connected
seat gets `gameOver` after its final `state`.

A running game without a move for 24 hours ends without a result: the room
deletes all of its storage and its [open games](#open-games), turns each socket
away with `expired`, and saves nothing. A message that arrives after those 24
hours gets the same answer, also before the alarm fired.

## Disconnects and reconnects

A seat is disconnected when its socket closes or fails. This ends no game and
does not change the time of a turn. In a running game the room logs the drop and
sends both seats a new `state`. The player reconnects with a `join` from a
socket of the same player, at any time while the room exists; the room logs the
`rejoin` and sends both seats the new `state`.

A `join` for a seat that is still connected replaces its socket: the room closes
the old one with code `4000`, and the client does not reconnect after it. This
is not a drop.

A socket lost to a deploy (the seat last joined an older `CF_VERSION.id`) is not
logged as a drop, and gives the player on turn 60 new seconds.

A connection can die without a `close`. So a client may send the text `ping`,
which the room and the live queue answer with `pong` through
`setWebSocketAutoResponse`: a sleeping object does not wake, and nothing changes
and nothing is logged. A `ping` is no message of the protocol and no move.
`joined`, `searching` and `matched` say `pings: true`, so that a client never
sends `ping` to a server that cannot answer it. See [Lost
connections](web/data.md#lost-connections) for when the web app does so.

## Alarms

A Durable Object has one alarm. The room sets it to the earliest time that is
due, and sets it again after a change to these times:

- **Before the deal:** 10 minutes after the room was created, and again 10
  minutes after the second player took the seat (`waitingSince`). A
  [relaxed link](#relaxed-games) waits 7 days instead. When it fires
  and the game is not dealt, the room deletes all of its storage and its
  [open games](#open-games), also when both seats are taken. A player who is
  connected to a deleted room gets `expired`, and the socket is closed with code
  `1008`. An open [invite](#game-invites) ends the same way, with
  `invite-expired`.
- **In a running game:** 24 hours after the last move, when the room is deleted
  (see [Turn timer](#turn-timer)), 14 days in a [relaxed game](#relaxed-games),
  or 30 days in a game against the [bot](#the-bot). A pending write of the
  [open games](#open-games) sets an earlier alarm. The end of a turn sets no alarm. On the turn of the bot, the
  alarm is for its next move.
- **After the end:** the earliest of these. A time that has passed fires at
  once, and when nothing is due the alarm is cleared.
  - the next [save attempt](#saving-and-deleting-a-finished-game), while the
    game is not saved;
  - the end of a rematch vote that got no answer (see
    [Rematch requests](#rematch-requests));
  - the next try to create a rematch room that could not be created (see
    [Game over and rematch](#game-over-and-rematch));
  - the deletion of the room, 24 hours after the end, once the game is saved.

## Protocol

`packages/protocol` defines every WebSocket message as a zod schema, shared by
the server and the web app. Each message is one JSON object with a `type`
field. A client opens the WebSocket with `GET /api/games/:id` and sends `join`
first.

**The server sends full `state` messages, never patches.** A client replaces
what it shows with the latest `state`. It does not build the game from
`events`.

`parseClientMessage` and `parseServerMessage` return the error `bad-json` for a
frame that is not JSON, and `bad-message` for JSON that is not a known message.

The web app ignores a server message that does not parse. So a page loaded
before a deploy drops a whole `events` message with an event type it does not
know, such as `tookBack`, and goes on with the `state` that follows. It misses
the line of that change, and after a change that went out also the summary of
the hand, until it joins again. `tookBack` is in no list of a `state`, so that
`state` still parses.

A player index (`seat`, `you`, `player`, `owner`, `winner`, `starter`, `host`)
is `0` to `5`, and `0` or `1` in a game of two. A `side` is `color` or `wild`. A color is `amber`, `teal`, `violet` or
`coral`. `?` marks an optional field.

### Client messages

| `type`          | Fields                                                  | Meaning                                            |
| --------------- | ------------------------------------------------------- | -------------------------------------------------- |
| `join`          | none                                                    | join a game, or reconnect to it                    |
| `draw`          | `source`?: `pile` or `discard`                          | take a card; Pile-up and Blind Dozen: no source    |
| `play`          | `cardId`, `color`?, `call`?                             | Pile-up: play a card                               |
| `keep`          | none                                                    | Pile-up: keep the drawn card                       |
| `take`          | none                                                    | Pile-up: take the penalty                          |
| `call`          | none                                                    | Pile-up: call the own last card                    |
| `catch`         | none                                                    | Pile-up: catch a player who did not call           |
| `takeDiscard`   | `slot`: 0 to 11                                         | Blind Dozen: swap the discard top with that card   |
| `place`         | `slot`                                                  | Blind Dozen: swap the drawn card with that card    |
| `flip`          | `slot`                                                  | Blind Dozen: discard the draw, turn that card up   |
| `build`         | `from`, `onto`: 0 to 3                                  | Step-up: play a card on a building pile            |
| `endTurn`       | `cardId`, `pile`: 0 to 3                                | Step-up: discard a card, which ends the turn       |
| `endTurnEmpty`  |                                                         | Step-up: end the turn with an empty hand           |
| `layDown`       | `groups`: list of meld groups                           | lay down the milestone                             |
| `takeBack`      | none                                                    | take back the lay down of this turn                |
| `changeLayDown` | `groups`: list of meld groups                           | change the lay down of this turn                   |
| `hit`           | `cardId`, `secondCardId`?, `owner`, `meldIndex`, `end`? | add a hand card, or a pair, to a laid meld         |
| `discard`       | `cardId`: number                                        | end the turn                                       |
| `resign`        | none                                                    | concede the game                                   |
| `claimTimeout`  | none                                                    | end the game after the time of the opponent's turn |
| `rematch`       | none                                                    | ask for a rematch                                  |
| `react`         | `reaction`: id of a [quick reaction](#quick-reactions)  | send a reaction to both players                    |
| `visibility`    | `hidden`: whether the page is hidden                    | a hidden page does not have the game open          |
| `start`         | none                                                    | start the game of a [waiting room](#groups)        |
| `addBot`        | `level`?                                                | give a free seat of a waiting room to the bot      |
| `removeSeat`    | `seat`: index in the `room` message, and its `revision` | free that seat of a waiting room                   |

- `layDown`: a meld group is `{ cardIds: number[], runStart?: number }`.
- `hit`: `cardId` is a number, `meldIndex` is an integer of 0 or more, and
  `end` is `low` or `high`, for a hit at one end of a run.
  `secondCardId` is the other card of a pair on a run of pairs. It is optional,
  so an older page and stored move logs stay valid.

### Server messages

A seat (`player`, `owner`, `starter`, `winner`, `from`) is a number from 0 to 5.
Every list per seat (`seats`, `view.players`, `rematchVotes`, each entry of
`handPenalties`) holds 2 to 6 entries. The `seats` of a `room` message are its
own: see [Groups](#groups).

#### `joined`

Sent once after a join.

| Field          | Type           |
| -------------- | -------------- |
| `seat`         | player index   |
| `gameId`       | string         |
| `opponentName` | string or null |
| `opponentBot`? | `true`         |
| `relaxed`?     | `true`         |
| `race`?        | `true`         |
| `pings`?       | `true`         |
| `passOn`?      | `false`        |

`opponentName` is the name of the other seat, and null while that seat is empty.
`relaxed` marks a [relaxed game](#relaxed-games) between two players.

#### `state`

The game as the receiving player sees it now.

| Field         | Type                           | Meaning                                               |
| ------------- | ------------------------------ | ----------------------------------------------------- |
| `view`        | `PlayerView` or `PileView`     | see below                                             |
| `seats`       | two seat infos                 | `{ name, connected, bot?, level? }` each              |
| `deadline`    | integer or null                | end of the turn, epoch ms; always null with the bot   |
| `seedHash`    | string or null                 | hex SHA-256 of the shuffle seed; null before the deal |
| `lastHandEnd` | list of game events, or absent | how the last hand ended, see below                    |
| `lastMoves`   | list of game events, or absent | what the other player did, see below                  |

In a seat info, `name` is a string or null. `deadline` stays after it passed,
also for a player who joins later, and is null before the deal and after the
end.

`lastHandEnd` comes only in the first `state` of a socket that
[joins](#joining) a running game after its first hand. It holds the
`discarded`, `wentOut`, `handEnded` and `handStarted` [events](#events) (and
the card events of Pile-up, Blind Dozen and Step-up) of the
change that ended the last hand, filtered for the receiving player. So it holds
nothing that the live `events` message did not hold.

`lastMoves` holds no `tookBack`, and no lay down or hit that was taken back.

`lastMoves` comes only in the first `state` of a socket that joins a
[relaxed game](#relaxed-games) between two players. It holds the events of the
other player since the last turn of the receiving player ended, from the event
log, filtered in the same way.

`profileId` tells the two views apart. `PileView` is the view of
[Pile-up](#pile-up), as `pileViewFor` of the engine builds it: `profileId`
(`pileup`), `you`, `hand`, `playable`, `players` (`handCount`, `points`,
`lacks`?, `out`?), `discardTop`, `color`, `direction`, `penalty`, `exposed`,
`drawCount`, `discardCount`, `current`, `step` (`play` or `drawn`), `passOn`,
`handNumber`, `handStarter`, `status`, `winner`, `endReason` and `race`?.
`DozenView` is that of [Blind Dozen](#blind-dozen): `profileId` (`dozen`),
`you`, `players` (`grid` of 12 slots, `points`, `out`?), `discardTop`,
`drawCount`, `discardCount`, `drawn`, `current`, `step` (`choose` or `drawn`),
`closer`, `lastTurns`, `handNumber`, `handStarter`, `status`, `winner`,
`endReason` and `race`?. A slot is a card `{ id, value }`, `down` or null.

The fields of `PlayerView`:

| Field               | Type                                                         |
| ------------------- | ------------------------------------------------------------ |
| `profileId`         | `standard`, `express` or `flip`                              |
| `you`               | player index                                                 |
| `side`              | side in play                                                 |
| `hand`              | list of cards                                                |
| `opponentOtherSide` | list of faces, or null                                       |
| `drawTopOtherSide`  | face, or null                                                |
| `players`           | two public players, by player index                          |
| `discardTop`        | card, or null                                                |
| `discardCount`      | number                                                       |
| `drawCount`         | number                                                       |
| `current`           | player index                                                 |
| `step`              | `draw`, `play` or `hand-over`                                |
| `handNumber`        | number                                                       |
| `handStarter`       | player index                                                 |
| `suddenDeath`       | boolean                                                      |
| `status`            | `playing` or `finished`                                      |
| `winner`            | player index, or null                                        |
| `endReason`         | `completed`, `resign`, `timeout-forfeit`, `abandon`, or null |
| `race`              | `true` in a [race](#race), else absent                       |
| `takeBack`          | absent, or `{ groups, added }`: card ids, see below          |

- A **card** is `{ id: number, face }`.
- A **face** is one of `{ kind: "number", value: number, color, flip: boolean }`,
  `{ kind: "wild", color, flip: boolean }` and `{ kind: "block" }`. `color` is a
  color or null.
- A **public player** is `{ handCount: number, milestone: number, laidDown:
boolean, melds: meld[], penalty: number }`.
- A **meld** is `{ kind, cards, faces, value, color, start, end }`. `kind` is
  `set`, `run`, `colorRun`, `color`, `odd`, `even`, `oddRun`, `evenRun` or
  `pairRun`. `cards` is a list of cards and `faces` a list of faces. `value`,
  `start` and `end` are a number or null; `color` is a color or null.
- `takeBack` is there only for the player on turn, while the lay down of this
  turn can be changed: `groups` are the cards of each laid group, `added` the
  cards added to melds since.

#### `events`

The events of the last change, filtered for the receiving player.

| Field    | Type                |
| -------- | ------------------- |
| `events` | list of game events |

Each game event has its own `type`:

| Event `type`  | Fields                                                                                |
| ------------- | ------------------------------------------------------------------------------------- |
| `drew`        | `player`, `source` (`pile` or `discard`), `cardId`                                    |
| `reshuffled`  | `drawCount`                                                                           |
| `laidDown`    | `player`, `milestone`                                                                 |
| `hit`         | `player`, `owner`, `meldIndex`, `cardId`, `secondCardId`?                             |
| `discarded`   | `player`, `cardId`; in Step-up also `pile`, `card`                                    |
| `flipped`     | `player`, `side`                                                                      |
| `blocked`     | `player`                                                                              |
| `turnSkipped` | `player`                                                                              |
| `wentOut`     | `player`                                                                              |
| `handEnded`   | `handNumber`, `wentOut` (player or null), `reason`, `penalties`, `advanced`, `parts`? |
| `handStarted` | `handNumber`, `starter`                                                               |
| `timedOut`    | `player`, `count`                                                                     |
| `gameEnded`   | `winner`                                                                              |

[Pile-up](#pile-up) also has these events. Its `handEnded` has `handNumber`,
`wentOut` and `scored` only, so `reason`, `penalties` and `advanced` are
optional in the schema.

| Event `type`      | Fields                                                                               |
| ----------------- | ------------------------------------------------------------------------------------ |
| `played`          | `player`, `cardId`, `face`, `color`                                                  |
| `drewCards`       | `player`, `count`, `reason` (`turn`, `penalty`, `last-card` or `caught`), `cardIds`? |
| `kept`            | `player`                                                                             |
| `turnEnded`       | `player`                                                                             |
| `directionTurned` | `direction` (`1` or `-1`)                                                            |
| `called`          | `player`                                                                             |
| `caught`          | `player`, `by`                                                                       |

[Blind Dozen](#blind-dozen) has `drew` (`source` `pile`), `reshuffled`,
`turnEnded`, `handStarted`, `left`, `gameEnded` and these events. Its
`handEnded` has `handNumber`, `wentOut`, `grids`, `points` and `doubled`.

| Event `type`    | Fields                                                               |
| --------------- | -------------------------------------------------------------------- |
| `swapped`       | `player`, `slot`, `source` (`discard`, `drawn`), `card`, `discarded` |
| `turnedUp`      | `player`, `slot`, `card`, `discarded`                                |
| `columnCleared` | `player`, `column`, `cards`                                          |
| `closed`        | `player`                                                             |

`penalties` is a list of numbers and `advanced` a list of booleans, one entry
per seat (2 to 6), by player index. `reason` is `went-out`, `both-laid-down`, `last-milestone` or
`no-cards`; the middle two happen in a [race](#race) only.

`parts` is a list per seat, by player index, how `penalties` are made up: each
entry is `{ kind, count, value }` with the `kind` `low`, `high`, `wild` or
`block`, only the kinds that are there, the highest value first. Every player
gets every list; they hold counts, never cards. It is absent in a race and in a
hand logged before the server kept it.

#### `error`

Why the server refused a message.

| Field     | Type       |
| --------- | ---------- |
| `code`    | error code |
| `message` | string     |

The error codes:

- From the engine, for an action: `game-over`, `hand-over`, `not-your-turn`,
  `wrong-step`, `card-not-in-hand`, `discard-pile-empty`, `cannot-take-block`,
  `already-laid-down`, `wrong-group-count`, `duplicate-card`,
  `must-lay-down-first`, `no-such-meld`.
- From the engine, for a meld: `too-few-cards`, `contains-block`,
  `no-number-card`, `mixed-values`, `mixed-colors`, `wrong-parity`,
  `duplicate-value`, `not-consecutive`, `out-of-range`, `not-pairs`.
- From the engine, for a hit: `card-does-not-fit`, `run-is-full`,
  `invalid-meld`.
- From the engine of Blind Dozen: `no-such-slot`, `slot-gone`, `card-face-up`.
- From the engine of Step-up: `no-such-pile`, `pile-empty`, `hand-not-empty`.
- From the server: `bad-message`, `not-joined`, `room-full`, `too-many-games`,
  `not-started`, `claim-too-early`, `claim-own-turn`, `expired`, `unavailable`,
  `invite-declined`, `invite-expired` (see [Game invites](#game-invites)).

#### `gameOver`

The end of the game.

| Field            | Type                                                      |
| ---------------- | --------------------------------------------------------- |
| `winner`         | player index                                              |
| `endReason`      | `completed`, `resign`, `timeout-forfeit` or `abandon`     |
| `seed`           | string, the revealed shuffle seed                         |
| `rematchVotes`   | a boolean per seat: who asked for a rematch               |
| `rematchGameId`  | string or null                                            |
| `rematchRefused` | absent, or `{ reason, seat }`: a rematch was just refused |
| `summary`        | the [summary](#game-summary) of the receiving seat        |
| `startedAt`      | the time of the deal, epoch milliseconds                  |
| `endedAt`        | the time of the change that ended the game, epoch ms      |
| `handPenalties`  | per scored hand, in play order, the penalties by seat     |
| `handWinners`?   | in Pile-up, per hand who went out, or null                |
| `columns`?       | in Blind Dozen, per seat the columns that left the game   |
| `handsClosed`?   | in Blind Dozen, per seat the hands that the seat closed   |
| `cardsPlayed`?   | in Step-up, per seat the cards played on building piles   |
| `race`?          | `true`                                                    |
| `places`?        | in a [group](#groups), the place of each seat             |
| `left`?          | in a group, the seats that resigned or were gone without  |

In [Pile-up](#pile-up), `handPenalties` holds the points won, `handWinners` says
who went out in each hand and `places` has another order.

`summary` never holds the numbers of the opponent. `startedAt`, `endedAt` and
`handPenalties` are the same for both seats: `recordOf` in
`apps/server/src/summary.ts` reads them from the event log. A hand that is cut
short is not in `handPenalties`. A room that finished without stored summaries
or record derives them from its event log.

## Joining

The first message on a socket must be `join`. Until then every other frame gets
`not-joined`, and the socket stays open. The
[upgrade](#get-apigamesid) needs a signed-in player, so every socket has one.

| `join` from                             | Result                     |
| --------------------------------------- | -------------------------- |
| the player of a seat                    | the socket takes that seat |
| another player, seat 1 empty            | the player takes seat 1    |
| another player, seat 1 taken            | `room-full`, then close    |
| not the [invited](#game-invites) friend | `room-full`, then close    |
| a new seat, [at the limit](#open-games) | `too-many-games`, close    |
| anyone, for a room that does not exist  | `expired`, then close      |
| a new seat, while D1 fails              | `unavailable`, then close  |

A refused socket is closed with code `1008`, and the error code is the close
reason. After `unavailable` the code is `1011`, and the client connects again. A room answers `expired` when it was never created or its storage was
deleted.

A seat is taken when it has a player id. A player who comes back keeps the
stored name. A joined socket cannot join again: a second `join` gets
`bad-message`.

The Worker authenticates the upgrade, and the room trusts only the Worker. The
Worker removes every `X-Player-*` header of the client and sets `X-Player-Id`
and `X-Player-Name` (the name with `encodeURIComponent`) from the signed-in
player.

The server answers `joined`. The room deals when both seats have a joined, open
socket, and each seat then gets its first `state`. This holds for a new game and
for a rematch. Until then a player can leave and come back freely. A join after
the deal gets the current `state`. After the first hand of a running game that
`state` has [`lastHandEnd`](#state), so a player who was away learns how the
hand ended. The room reads it from the [event log](#sql-table-events) and stores
nothing for it, so rooms written before this field have it too.

## Playing

`draw`, `layDown`, `takeBack`, `changeLayDown`, `hit`, `discard`, `play`,
`keep`, `take`, `call`, `catch` and `resign` are intents. The room applies an
intent with the engine of its mode (`applyAction` or `applyPileAction`), so the
engine decides every rule. An intent of the other kind of game gets
`wrong-step`.
`resign` is allowed for either player, also out of turn.

An accepted intent is stored first: the game and one row in the `events` table.
Then each connected seat gets, in this order:

1. `events`, filtered for that seat,
2. its own `state`,
3. `gameOver`, when the move ended the game.

### Errors

A refused message gets an `error`. Only the sender gets it, and nothing
changes.

| Case                                              | `code`            |
| ------------------------------------------------- | ----------------- |
| an intent before the deal                         | `not-started`     |
| `rematch` before the end of the game              | `not-started`     |
| an intent that breaks a rule                      | the engine's code |
| an intent after the end of the game               | `game-over`       |
| a second `join`, or a frame that is not a message | `bad-message`     |

A binary frame or text that is not JSON counts as not a message.

### The per-viewer event filter

A client never learns a hidden card. Two functions filter what leaves the
server:

- `viewFor` or `pileViewFor` of the engine builds the `view` of `state`. It holds the player's
  own hand, only the hand count of the opponent, and the size of the draw pile
  without its order. In Flip it also holds the faces of the other side that a
  player sees at a real table, without card ids.
- `eventsFor` in `apps/server/src/privacy.ts` filters `events`. A `drew` event
  of the opponent with `source: "pile"` has no `cardId`. All other events are
  public and pass unchanged. A `drewCards` event of another player has no
  `cardIds`.

The `events` table keeps the events unfiltered.

## Fair shuffle

The code is in `apps/server/src/shuffle.ts`.

- **Seed**: at the deal the room draws 32 bytes from `crypto.getRandomValues`
  and writes them as 64 hex characters. The engine shuffles from this seed.
- **Hash**: `seedHash` is the hex SHA-256 of the seed string (the 64
  characters, not the 32 bytes). Every `state` after the deal carries it.
- **Reveal**: the seed leaves the server only in `gameOver`, at the end of the
  game. A player checks that its SHA-256 equals the `seedHash` of the deal.

The starting player is a separate random coin toss, not part of the seed. A
rematch gets a new seed.

## Quick reactions

`react` carries one of the ids `clap`, `sweat`, `wow`, `party`, `think` and
`wave`, never text; any other id gets `bad-message`. The room sends
`reaction`, with `from` (the seat of the sender) and `reaction`, to the joined
sockets of both seats. It does this from the deal until the room is deleted,
also after the end. Before the deal and in a game against the bot the message
is dropped without an answer. A socket without a seat gets `not-joined`.

A reaction is no move: it is not stored, not in the event log or the stats, and
changes no alarm. A player who is away misses it. The room passes on at most 1
a second and 10 a minute for each seat and drops the rest without an error. For
this it keeps the times of the reactions of the last minute in the KV keys
`reactionTimes:0` and `reactionTimes:1`, so that neither hibernation nor a new
socket resets the limits. A page that does not know `reaction` ignores it.

## Game over and rematch

A game ends when a player wins or resigns, or the waiting player claims it.
After the end, a seat whose socket closes, or comes back after that, is shown
to the other seat with a new `state`; the app offers
[reactions](#quick-reactions) until then. Each connected seat
then gets the final `state` and `gameOver`, with the winner, the end reason,
the revealed seed and `rematchGameId: null`. A seat that joins after the end
gets `joined`, the final `state` and `gameOver`.

`rematch` is a vote, and it counts once per seat. A first single vote sends both
seats `gameOver` again, with `rematchVotes`. When both seats have voted, the room creates a new game room:

- the same mode, also a [race](#race) again, and the same players and names in the same seats,
- `rematchOf` set to the id of the finished game.

Both connected seats then get `gameOver` again, now with `rematchGameId`. Each
client opens that game and sends `join`. The new room deals when
both have joined. With the [bot](#the-bot) one vote is enough, and the new game
is dealt at once.

Before it creates the room, the finished room reads both players from D1 and
adds the [open game](#open-games) of each. It
creates no room when a player no longer exists (`player-gone`) or has 5
[open games](#open-games) (`too-many-games`). It then clears the votes, does not
try again by itself, and sends both connected seats `gameOver` with
`rematchRefused`. The result screen shows the reason. The players can vote
again.

- If D1 fails or the new room cannot be created, the votes are kept. The finished room
  tries again after 5 seconds, as long as a player is connected to it, until the
  [rematch request](#rematch-requests) is over.
- A new room that is not dealt within 10 minutes is deleted. The finished room
  notices this at the next `rematch` or join, and clears the link and the
  votes, so the players can ask again.

### Friends

`apps/server/src/friends.ts` is the only reader and writer of `friendships`,
apart from the list of finished games and the deletion of an account. A row is
one pair of players, whoever asked, with the `state` `asked`, `friends` or
`declined`. A request has no end date.

- A declined row stays. The player who asked cannot ask again and still reads
  `asked`. When the one who declined asks, both are friends at once, so that no
  new request tells the other one about the No.
- Ending a friendship removes the row, so both can ask again.
- A player has at most 100 friends, at most 100 open requests that they sent and
  at most 100 that wait for them.
- The other player comes from the saved game, or from the room of a game that is
  not saved. No reply holds their player id.

### Rematch requests

A rematch request also reaches a player who left the finished game. The first
vote writes a row to the D1 table `rematch_invites`
(`apps/server/src/rematchInvites.ts`), and
[`GET /api/me/games`](#get-apimegames) shows it to the player who is asked. That
player can vote with `rematch` on a socket of the finished game, or
[accept](#post-apigamesidrematch) or [decline](#delete-apigamesidrematch) it
without one. An accept counts as the second vote. The room alone decides: a row
opens no game.

- The row is removed when the rematch room is created, when a seated player
  cannot start it, when it is declined, with the account of either player and
  with the room. While D1 or the new room fails after the second vote, the row
  stays.
- A request is over after 10 minutes, also when both voted and no new room could
  be created. The room then clears the votes and sends the connected players
  `gameOver`, so the player can ask again, which makes a new request. A late
  accept gets `no-rematch`. Old rows are not listed, and the
  next new request removes them.
- A D1 failure is logged and changes nothing in the room: two connected players
  can still agree.
