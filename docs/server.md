# Milestones: the server

The developer guide to `apps/server`, the Cloudflare Worker with the `GameRoom`
Durable Object, and to the WebSocket messages of `packages/protocol`.

## Run it

From the repository root:

```sh
npm run dev -w apps/server
```

This starts `wrangler dev`, which serves the Worker on
`http://localhost:8787`. It runs on your machine, Durable Objects and their
storage included. You need no Cloudflare account and no secret.

`npm run dev` starts the server and the web app together. Vite proxies `/api`
to port 8787.

## HTTP routes

Every other method and path answers `404`.

### `GET /api/health`

Answers `200` with `{ "ok": true }`.

### `POST /api/games`

Creates a game room with the caller in seat 0. The request body is JSON:

| Field  | Type   | Rule                                  |
| ------ | ------ | ------------------------------------- |
| `mode` | string | `standard`, `express` or `flip`       |
| `name` | string | trimmed, then 1 to 20 characters long |

Answers:

- `201` with `{ "gameId": string, "token": string }`. `gameId` is the id of the
  `GameRoom` Durable Object. `token` is a random UUID that proves seat 0.
- `400` when the body is not JSON or breaks a rule above.
- `500` when the room could not be set up.

```sh
curl -X POST http://localhost:8787/api/games \
  -d '{"mode":"express","name":"Ana"}'
```

## Storage of `GameRoom`

Each game has one `GameRoom` with its own SQLite storage. The types are in
`apps/server/src/storage.ts`. A change to the schema must keep the rooms that
are already written readable.

### KV key `room`

Written when the game is created.

| Field           | Type           | Meaning                           |
| --------------- | -------------- | --------------------------------- |
| `gameId`        | string         | the id of the Durable Object      |
| `mode`          | profile id     | `standard`, `express` or `flip`   |
| `createdAt`     | number         | creation time, epoch milliseconds |
| `seats`         | two `Seat`s    | seat 0 is the creator             |
| `rematchOf`     | string or null | null for a new game               |
| `rematchVotes`  | two booleans   | `[false, false]` for a new game   |
| `rematchGameId` | string or null | null for a new game               |

A `Seat`:

| Field       | Type           | Meaning                           |
| ----------- | -------------- | --------------------------------- |
| `token`     | string or null | null while the seat is empty      |
| `name`      | string or null | the player's name                 |
| `connected` | boolean        | false for a new seat              |
| `graceUsed` | boolean        | the once-per-game reconnect grace |

### KV key `game`

Absent before the deal. The deal writes it, and each accepted move updates its
`state`.

| Field             | Type               | Meaning                    |
| ----------------- | ------------------ | -------------------------- |
| `state`           | engine `GameState` | the whole game             |
| `seed`            | string             | the shuffle seed           |
| `seedHash`        | string             | the hash of the seed       |
| `deadline`        | number or null     | end of the current turn    |
| `pausedRemaining` | number or null     | time left on a paused turn |
| `graceDeadline`   | number or null     | end of the reconnect grace |

### SQL table `events`

The event log. The room creates the table when it starts. Each accepted move
appends one row.

| Column | Type                | Meaning                        |
| ------ | ------------------- | ------------------------------ |
| `seq`  | INTEGER PRIMARY KEY | assigned by SQLite, the order  |
| `at`   | INTEGER NOT NULL    | time of the move               |
| `json` | TEXT NOT NULL       | the move's events, a JSON list |

### Alarm

Creating a game sets an alarm 10 minutes ahead. When it fires and seat 1 is
still empty, the room deletes all of its storage.

After the deal, the alarm is set to the turn deadline, which is one live turn of
the mode after the turn started. When it passes, the room plays the engine's
timeout move and stores and broadcasts it like a move. Three timeouts in a row
by one seat forfeit the game. The end of the game clears the deadline and the
alarm, and each connected seat gets `gameOver` after its final `state`.

## Protocol

`packages/protocol` defines every WebSocket message as a zod schema, shared by
the server and the web app. Each message is one JSON object with a `type`
field. A client opens the WebSocket with `GET /api/games/:id` and sends `join`
first.

### Moves

`draw`, `layDown`, `hit`, `discard` and `resign` are moves. Before the deal a
move gets the error `not-started`. After it the room applies the move with the
engine:

- A refused move gets an `error` with the engine's code. Only the sender gets
  it, and nothing changes.
- An accepted move is stored. Each connected seat then gets an `events` message
  and its own new `state`. The events are not filtered per viewer yet.

A joined socket gets `bad-message` for anything that is not a move. `rematch` is
not handled yet.

**The server sends full `state` messages, never patches.** A client replaces
what it shows with the latest `state`. It does not build the game from
`events`.

`parseClientMessage` and `parseServerMessage` return the error `bad-json` for a
frame that is not JSON, and `bad-message` for JSON that is not a known message.

A player index (`seat`, `you`, `player`, `owner`, `winner`, `starter`) is `0`
or `1`. A `side` is `color` or `wild`. A color is `amber`, `teal`, `violet` or
`coral`. `?` marks an optional field.

### Client messages

| `type`    | Fields                                  | Meaning                         |
| --------- | --------------------------------------- | ------------------------------- |
| `join`    | `token`: string or null, `name`: string | join a game, or reconnect to it |
| `draw`    | `source`: `pile` or `discard`           | take the top card of that pile  |
| `layDown` | `groups`: list of meld groups           | lay down the milestone          |
| `hit`     | `cardId`, `owner`, `meldIndex`, `end`?  | add a hand card to a laid meld  |
| `discard` | `cardId`: number                        | end the turn                    |
| `resign`  | none                                    | concede the game                |
| `rematch` | none                                    | ask for a rematch               |

- `join`: `token` is null on the first join. `name` is trimmed and must then
  hold 1 to 20 characters.
- `layDown`: a meld group is `{ cardIds: number[], runStart?: number }`.
- `hit`: `cardId` is a number, `meldIndex` is an integer of 0 or more, and
  `end` is `low` or `high`, for a hit at one end of a run.

### Server messages

#### `joined`

Sent once after a join.

| Field    | Type         |
| -------- | ------------ |
| `seat`   | player index |
| `token`  | string       |
| `gameId` | string       |

#### `state`

The game as the receiving player sees it now.

| Field      | Type            | Meaning                                                   |
| ---------- | --------------- | --------------------------------------------------------- |
| `view`     | `PlayerView`    | see below                                                 |
| `seats`    | two seat infos  | `{ name: string or null, connected, graceUsed }` each     |
| `deadline` | integer or null | end of the turn, epoch ms; null before deal and after end |
| `paused`   | boolean         | whether the turn timer is paused                          |
| `seedHash` | string or null  | hex SHA-256 of the shuffle seed; null before the deal     |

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

#### `events`

The events of the last change, filtered for the receiving player.

| Field    | Type                |
| -------- | ------------------- |
| `events` | list of game events |

Each game event has its own `type`:

| Event `type`  | Fields                                                            |
| ------------- | ----------------------------------------------------------------- |
| `drew`        | `player`, `source` (`pile` or `discard`), `cardId`                |
| `reshuffled`  | `drawCount`                                                       |
| `laidDown`    | `player`, `milestone`                                             |
| `hit`         | `player`, `owner`, `meldIndex`, `cardId`                          |
| `discarded`   | `player`, `cardId`                                                |
| `flipped`     | `player`, `side`                                                  |
| `blocked`     | `player`                                                          |
| `turnSkipped` | `player`                                                          |
| `wentOut`     | `player`                                                          |
| `handEnded`   | `handNumber`, `wentOut` (player or null), `penalties`, `advanced` |
| `handStarted` | `handNumber`, `starter`                                           |
| `timedOut`    | `player`, `count`                                                 |
| `gameEnded`   | `winner`                                                          |

`penalties` is a pair of numbers and `advanced` a pair of booleans, by player
index.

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
- From the server: `bad-message`, `not-joined`, `room-full`, `unknown-token`,
  `not-started`, `expired`.

#### `gameOver`

The end of the game.

| Field           | Type                                                  |
| --------------- | ----------------------------------------------------- |
| `winner`        | player index                                          |
| `endReason`     | `completed`, `resign`, `timeout-forfeit` or `abandon` |
| `seed`          | string, the revealed shuffle seed                     |
| `rematchGameId` | string or null                                        |
