# Milestones: the engine

The developer guide to `packages/engine`. The engine holds the game rules and
nothing else: no I/O, no timers, no DOM. All examples import from
`@milestones/engine`. The entry point also exports `ENGINE_VERSION`, the
version of the rules, so a caller can store it with a game and know which
rules built it.

## Principles

- **Pure functions.** Every exported function returns a new value and never
  mutates its input. Cards, melds and RNG states are plain data that survive
  JSON serialization, so game state can be stored and replayed.
- **Deterministic.** The engine takes no clock and no random source. All
  randomness comes from a seeded `RngState` (see _Random numbers_). The same
  seed always produces the same deck order and the same games.
- **`Result` errors.** Functions that can fail return a
  `Result<T, E>` — `{ ok: true, value }` or `{ ok: false, error }` — built
  with `ok()` and `err()`. The error is a small string union, never a thrown
  exception, so callers decide how to handle failure.
- **Faces through `faceOf`.** A `Card` has up to two faces (the Flip deck is
  double-sided). Code that checks a card's rules never looks at `front` or
  `back` directly: it calls `faceOf(card, side)` to get the face in play.

## Cards and decks

From `cards.ts`.

| Function                                                                   | What it does                                                                                                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createDeck(deck: DeckId): Card[]`                                         | Builds an unshuffled deck: `'classic'` (108), `'express'` (54) or `'flip'` (104 double-sided cards). Card ids run from 0 in a fixed order.        |
| `faceOf(card: Card, side: Side): Face`                                     | The face in play: `card.front` for `'color'`, `card.back` for `'wild'` (falling back to the front when there is no back).                         |
| `penaltyParts(faces: readonly Face[], scoring: ScoringTable): PointPart[]` | How the penalty of `faces` is made up: one `{ kind, count, value }` per kind that is there (`low`, `high`, `wild`, `block`), highest value first. |
| `penaltyPoints(face: Face, scoring: ScoringTable): number`                 | Penalty for a face left in hand: `low` for numbers 1–9, `high` for 10–12, `wild` for any wild face, `block` for a block.                          |
| `isNumber(face: Face): face is NumberFace`                                 | Type guard for number faces.                                                                                                                      |
| `faceLabel(face: Face): string`                                            | Short label for logs and tests: `"amber-7"`, `"any-7"`, `"wild"`, `"amber-wild"`, `"block"`.                                                      |

Key types: `Color` (`'amber' | 'teal' | 'violet' | 'coral'`; the `COLORS`
constant lists the four), `Side` (`'color' | 'wild'`), `Face` (`NumberFace`
with a value and color, `WildFace` with an optional fixed color, or
`BlockFace`), and `Card` with `id`, `front` and an optional `back`. Every
`NumberFace` and `WildFace` carries a `flip` flag: the Flip deck marks the
cards that switch the side in play (see _Flip_).

```ts
import { createDeck, faceLabel, faceOf, type Color } from '@milestones/engine';

const deck = createDeck('classic'); // 108 cards, ids 0..107
const card = deck[0]!; // amber 1, copy 1
faceOf(card, 'color'); // { kind: 'number', value: 1, color: 'amber', flip: false }
faceLabel(card.front); // 'amber-1'

// The Flip deck is double-sided: front is the color side, back the wild side.
const flip = createDeck('flip');
faceOf(flip[0]!, 'wild'); // the fixed wild-side face paired with the color side
```

## Random numbers

From `rng.ts`. The generator is sfc32 (by Chris Doty-Humphrey) seeded with
cyrb128 (by bryc); both are short public-domain algorithms written into the
engine so it has no dependencies. The state is a plain object of four 32-bit
integers, so it can live in game state and survive JSON serialization. Every
function is pure: it returns the next state and never mutates its input.

| Function                                                             | What it does                                                                                                           |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `seedRng(seed: string): RngState`                                    | Seeds the generator from a string. Discards the first 15 outputs, as sfc32 usually does.                               |
| `nextFloat(state: RngState): [number, RngState]`                     | A float in `[0, 1)` and the next state.                                                                                |
| `nextInt(state: RngState, maxExclusive: number): [number, RngState]` | An integer in `[0, maxExclusive)` and the next state. Throws a `RangeError` when `maxExclusive` is not an integer ≥ 1. |
| `shuffle<T>(items: readonly T[], state: RngState): [T[], RngState]`  | Fisher-Yates shuffle. Returns a new array and the next state; `items` is not changed.                                  |

```ts
import { createDeck, seedRng, shuffle } from '@milestones/engine';

const [shuffled, next] = shuffle(createDeck('classic'), seedRng('game-42'));
// Same seed, same order, every time. Keep `next` as the game's RNG state.
```

The deck shuffles and the Flip front-to-back pairing both go through these
functions, so a recorded game can be replayed from its seed.

## Melds

From `melds.ts`.

| Function                                                                                                                         | What it does                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `formMeld(requirement: MeldRequirement, cards: readonly Card[], side: Side, options?: FormOptions): Result<LaidMeld, MeldError>` | Checks the cards, seen from `side`, against the requirement and returns the laid meld. More cards than `requirement.size` are allowed if every card fits. |
| `possibleStarts(requirement: MeldRequirement, cards: readonly Card[], side: Side): number[]`                                     | Every `runStart` that `formMeld` accepts for these cards, lowest first. Empty for the kinds that are no run.                                              |
| `runGapValues(requirement: MeldRequirement, cards: readonly Card[], side: Side): number[] \| null`                               | The number values a run kind still misses (see below). `null` for the kinds that are no run.                                                              |

A `MeldRequirement` pairs a `MeldKind` — `'set'`, `'run'`, `'colorRun'`,
`'color'`, `'odd'`, `'even'`, `'oddRun'`, `'evenRun'` or `'pairRun'` — with a
minimum size. A `FormOptions` can pin the start of a run with `runStart`;
without it, the lowest valid start is chosen.

Rules the function enforces (the player-facing version is in `docs/rules.md`):

- Fewer cards than `requirement.size` fail with `too-few-cards`.
- A block anywhere fails with `contains-block`; a block is never part of a meld.
- Every meld needs at least one number face (`no-number-card`). Wilds and
  Stars fill the remaining slots in the order they were given.
- Sets need the same number on every number face (`mixed-values`). Color
  groups and color runs need the same fixed color (`mixed-colors`). Odd and
  even groups and runs need the right parity (`wrong-parity`).
- Runs need distinct numbers (`duplicate-value`), must fit consecutively
  (`not-consecutive`), and stay within 1..12 without wrapping (`out-of-range`).
  Odd and even runs step by 2. A run of pairs needs an even count with each
  value at most twice (`not-pairs`).

The result is a `LaidMeld`: the cards in display order (runs from low to
high), the face of each card as laid, and the meld's `value` (sets), `color`
(color groups and color runs, `null` while undecided in Flip) and `start` and
`end` (runs).

```ts
import { createDeck, formMeld } from '@milestones/engine';

const deck = createDeck('classic');
const cards = [deck[0]!, deck[1]!]; // two amber 1s: a set of 1s
const meld = formMeld({ kind: 'set', size: 2 }, cards, 'color');
// `meld.value` is the LaidMeld; its `value` field is the set's number.
if (meld.ok) console.log(meld.value.value); // 1
```

`runGapValues` answers what a short or misfit run still misses, for the
status lines a client shows: of every start that keeps the run within 1..12
with the kind's parity (odd starts for `oddRun`, even starts for `evenRun`),
it returns the values of the window that misses the fewest of the number
values the cards hold, the lowest start on a tie. It returns `null` for the
kinds that are no run, and `null` when no card shows a number face: without
a number card there is no gap to name, only missing cards. The step, the
parity and the 1..12 window live here and nowhere else, so a hint built on
it cannot drift from `formMeld` when a run rule changes.

```ts
import { createDeck, runGapValues } from '@milestones/engine';

const deck = createDeck('classic');
// A run of 4 holding the 9, the 10 and the 12 still misses the 11.
runGapValues(
  { kind: 'run', size: 4 },
  [deck[40]!, deck[90]!, deck[70]!], // teal 9, coral 10, violet 12
  'color',
); // [11]
runGapValues({ kind: 'set', size: 4 }, [deck[0]!], 'color'); // null: no run
```

## Hits

From `hits.ts`. Once a milestone is down, players add cards to melds on the
table.

| Function                                                                                        | What it does                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hit(meld: LaidMeld, card: Card, side: Side, end?: RunEnd): Result<LaidMeld, HitError>`         | Returns a new meld with the card (seen from `side`) added. Never mutates `meld`. For the run kinds, `end` (`'low'` or `'high'`) picks the side a wild face joins; number faces fit on exactly one side and `end` is ignored. A `pairRun` always ignores `end`.                           |
| `hitPair(meld: LaidMeld, cards: readonly [Card, Card], side: Side): Result<LaidMeld, HitError>` | Adds a pair of the next number to a `pairRun`: two number cards of the value `start - 1` or `end + 1`, within 1..12, or one of them with a wild. `start` or `end` moves by one. Two different numbers, two wilds, the same card twice and every other meld kind are `card-does-not-fit`. |
| `pairHits(meld: LaidMeld, card: Card, hand: readonly Card[], side: Side): PairHit[]`            | The pairs `card` can add with a partner from `hand`, low end first, as `{ end, value, partnerId, withWild }`. A number card takes a second number card before a wild; a wild takes a number card only when the hand holds just one of that number.                                       |
| `canHit(meld: LaidMeld, card: Card, side: Side): boolean`                                       | `true` when `hit()` succeeds. `hit()` without `end` already picks the side with room (high first, then low), so one call is enough.                                                                                                                                                      |

What fits:

- **Sets** take a wild or the same number; **odd/even groups** take a wild or
  the right parity; **color groups** take a wild or the same color (or any
  color while the group's color is undecided).
- **Runs** (`run`, `colorRun`, `oddRun`, `evenRun`) take a number one step
  below `start` or one step above `end`, within 1..12; the step is 2 for
  `oddRun` and `evenRun`, 1 for the others. A wild joins the given `end`, else
  the high end when there is room, else the low end.
- A **`pairRun`** takes a number with `start <= value <= end`, any number of
  times, placed next to the cards of its number; any other number is
  `card-does-not-fit`. A wild always fits and goes last; `end` is ignored and
  `run-is-full` never happens. `start` and `end` never change: the next number
  below or above joins only as a pair, two cards at once, with `hitPair`. A meld from a running game may hold a single card at an
  end; it stays valid and that value counts as in the run.
- **Color runs** keep one color: the added face's color must be `null` or
  equal to the meld's color. A color group or color run whose color is still
  undecided takes the added face's color.

Errors are `HitError`: `card-does-not-fit`, `run-is-full` (a wild hit with no
side having room), `contains-block`, or `invalid-meld` (a hand-made sequence
meld with no bounds — `formMeld` never produces one).

```ts
import { canHit, createDeck, formMeld, hit } from '@milestones/engine';

const deck = createDeck('classic');
// Ids run by color, value 1..12, two copies each: amber 1 is 0, teal 2 is 26,
// violet 3 is 52, violet 4 is 54.
const r = formMeld(
  { kind: 'run', size: 3 },
  [deck[0]!, deck[26]!, deck[52]!], // amber 1, teal 2, violet 3
  'color',
);
if (!r.ok) throw new Error(r.error);
const meld = r.value;
const card = deck[54]!; // violet 4
hit(meld, card, 'color').ok; // true: extends the run to 1..4
canHit(meld, deck[1]!, 'color'); // false: amber 1 does not fit around 1..3
```

## Profiles

From `profiles.ts`. A mode is data, not code: `PROFILES` holds the three
profiles of DESIGN.md section 5, and adding a fourth mode means adding a
profile here.

| Function                                 | What it does              |
| ---------------------------------------- | ------------------------- |
| `getProfile(id: ProfileId): GameProfile` | The profile of a mode id. |

Key types: `ProfileId` (`'standard' | 'express' | 'flip'`), `Milestone`
(`{ id, label, requirements }`, the `MeldRequirement`s of the milestone, in
order) and `GameProfile` (`{ id, deck, handSize, maxPlayers, milestones,
scoring, turnSeconds }`). `maxPlayers` is how many the mode takes: 3 for Express,
6 for Standard and Flip. `turnSeconds` is the live turn timer; async deadlines are a
server setting.

| Profile    | Deck                      | Hand | Scoring (low/high/wild/block) | Turn timer |
| ---------- | ------------------------- | ---- | ----------------------------- | ---------- |
| `standard` | `classic` (108)           | 10   | 5 / 10 / 25 / 15              | 60 s       |
| `express`  | `express` (54)            | 5    | 5 / 10 / 25 / 15              | 60 s       |
| `flip`     | `flip` (104 double-sided) | 10   | 5 / 10 / 20 / 0               | 60 s       |

Each profile lists ten milestones with ids 1 to 10; the milestone lists are in
`docs/rules.md` (_Game modes_).

```ts
import { PROFILES, getProfile } from '@milestones/engine';

getProfile('express').handSize; // 5
PROFILES.flip.milestones[0]!.label; // '2 color runs of 2'
```

## Game state

From `state.ts`. Every game starts in `newGame`: the server seeds the rng with
a secret seed and passes the coin-toss result as the starter. All functions
are pure: they return a new state and never mutate their input. The state is
plain data that survives JSON serialization, so a game can be stored and
replayed.

| Function                                                                           | What it does                                                                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `newGame(profileId, seed, starter, { race = false, players = 2 } = {}): GameState` | Builds a new game: seeds the rng with `seed` and deals the first hand. `race` makes it a [race](#race). It throws for fewer than 2 `players` or more than the profile's `maxPlayers`. |
| `dealHand(state: GameState, starter: PlayerIndex): GameState`                      | Deals a hand into `state`: used by `newGame` and by `endHand` when the next hand is dealt.                                                                                            |
| `activeSeats(state: GameState): readonly PlayerIndex[]`                            | The seats that still play, in the order of play: `state.active`, or every seat.                                                                                                       |
| `nextActive(seat: PlayerIndex, active: readonly PlayerIndex[]): PlayerIndex`       | The seat of `active` that plays after `seat`, which may have left.                                                                                                                    |
| `nextSeat(seat: PlayerIndex, players: number): PlayerIndex`                        | The seat that plays after `seat`.                                                                                                                                                     |
| `otherSeats(seat: PlayerIndex, players: number): PlayerIndex[]`                    | Every other seat, in the order of play from `seat`.                                                                                                                                   |
| `duelOpponent(seat: PlayerIndex, players: number): PlayerIndex`                    | The only opponent, for what means a duel; throws unless `players` is 2.                                                                                                               |
| `allCardIds(state: GameState): CardId[]`                                           | All card ids in the game, for conservation checks in tests.                                                                                                                           |

`dealHand` shuffles the profile's deck with the state's rng, deals `handSize`
cards to each player who still plays, one at a time, in seat order, the starter first, from the
top of the shuffled deck, and flips the next card to the discard pile. The
rest is the draw pile. Per-hand fields reset; the milestone, penalty and
timeout counters carry over, so the next hand keeps the players' progress. A
Block as the first discard makes the starter lose the first turn.

Key types: `PlayerIndex` (a seat number from 0 to 5), `GameState` and
`PlayerState`. A table has `MIN_PLAYERS` (2) to `MAX_PLAYERS` (6) seats, and
every list per player (`players`, `penalties`, `advanced`, `parts`) holds one
entry per seat, in seat order. A game of two is the case where both seats
always play; see [More than two players](#more-than-two-players).

`GameState` holds:

| Field                           | What it holds                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profileId`                     | The mode of the game.                                                                                                                                 |
| `rng`                           | The RNG state; the deal and the reshuffles go through it.                                                                                             |
| `players`                       | A `PlayerState` per seat.                                                                                                                             |
| `drawPile`, `discardPile`       | The piles; the top is the last element.                                                                                                               |
| `side`                          | The side in play: `'color'` or `'wild'`. Always `'color'` outside Flip; in Flip a discarded flip-marked card switches it (see _Flip_).                |
| `current`                       | Whose turn it is.                                                                                                                                     |
| `step`                          | `'draw'`, `'play'` or `'hand-over'`.                                                                                                                  |
| `drawnCardId`                   | The card drawn this turn.                                                                                                                             |
| `handNumber`                    | The hand number, 1-based.                                                                                                                             |
| `handStarter`                   | Who started the hand.                                                                                                                                 |
| `wentOut`                       | Who went out this hand; `null` while nobody has.                                                                                                      |
| `reshufflesThisHand`            | Reshuffles so far this hand; at most one for each active player but one. The next run-out of the draw pile ends the hand.                             |
| `active`                        | The seats that still play, in the order of play; absent while every seat plays, so always in a game of two.                                           |
| `blocked`                       | The seats that lose their next turn; absent when there is none.                                                                                       |
| `suddenDeath`                   | `true` once both players completed the final milestone with equal penalty totals; the game then plays sudden-death hands (see _Winning_).             |
| `race`                          | `true` in a [race](#race); absent in a normal game, and so in games stored before races.                                                              |
| `status`, `winner`, `endReason` | The end of the game: `endHand` sets them on a win; resign, a timeout forfeit and an abandon set them too (see _Winning_ and _Timeout and resigning_). |

`PlayerState` holds:

| Field            | What it holds                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hand`           | The cards in hand.                                                                                                                                                                                        |
| `milestone`      | The index of the next milestone to complete, into the profile's list.                                                                                                                                     |
| `laidDown`       | Laid down this hand.                                                                                                                                                                                      |
| `melds`          | The melds laid down this hand.                                                                                                                                                                            |
| `penalty`        | Total penalty points so far; `endHand` adds the points of the hand that just ended.                                                                                                                       |
| `timeoutsInARow` | Timeouts in a row; `applyTimeout` raises it, any valid move clears it — the lay-down, the hit or the discard, also when it goes out — and it carries over to the next hand (see _Timeout and resigning_). |

`beforeLayDown` is optional: the hand of the player on turn, the melds of every
player and the card ids of the laid groups, as they were before the lay down of
this turn. `layDown` sets it; the discard and the end of a hand remove it.

When a hand is over, `endHand` scores it, advances the players and either ends
the game or deals the next one (see _Ending a hand_ and _Winning_).

## Actions

From `actions.ts`. `applyAction` is the only way to change a playing hand: the
server validates each intent and applies it. All functions are pure: they
return a new state and never mutate their input.

| Function                                                                                                                             | What it does                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `applyAction(state: GameState, player: PlayerIndex, action: Action): Result<{ state: GameState; events: GameEvent[] }, ActionError>` | Applies `action` for `player` to `state`: the new state and the events of what happened, or the first rule the action breaks. |
| `canTakeDiscard(top: Face): boolean`                                                                                                 | `true` when the face on top of the discard pile may be drawn: every face but a block.                                         |
| `currentMilestone(state: GameState, player: PlayerIndex): Milestone`                                                                 | The milestone the player must lay down this hand: `profile.milestones[players[player].milestone]`.                            |

The contract:

- `resign` is checked right after the game is checked to be playing: it is
  allowed at any time, also when it is not the player's turn and also between
  hands, and it ends the game (see _Timeout and resigning_).
- Every other action runs the checks in a fixed order: the game must be
  playing (`game-over`), the hand must not be over (`hand-over`), and the
  acting player must be the current player (`not-your-turn`).
- `takeBack` and `changeLayDown` need no step check: they need the
  `beforeLayDown` that `layDown` puts in the state, which is there only between
  a lay down and the discard of that turn (`nothing-to-take-back` otherwise).
- Each other action then checks the step: `draw` needs the `draw` step; `layDown`,
  `hit` and `discard` need the `play` step. Otherwise `wrong-step`.
- A rejected action leaves the state untouched. An accepted one returns a new
  state plus the `GameEvent`s of what happened, in order.
- When a hand ends — a player went out, the draw pile ran out for the second
  time in the same hand, or neither pile can supply a draw — `applyAction`
  calls `endHand`, which scores the hand and either ends the
  game or deals the next one (see _Ending a hand_): the events hold the
  hand's own events, then a `handEnded`, and either the `handStarted` of
  the next hand or the `gameEnded` of a win.
- Any valid move clears the acting player's streak of timeouts in a row: the
  lay-down, the hit or the discard clears it, also when it goes out and ends
  the hand; the draw never breaks the streak, and only `applyTimeout` grows
  it (see _Timeout and resigning_).
- A `layDown` error can be any `MeldError` and a `hit` error any `HitError`,
  from `formMeld` and `hit` (see _Melds_ and _Hits_).

The `Action` type has eight members. `PlayerAction` is every one but `leave`:
what a player can ask for.

| Action          | Fields                                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `draw`          | `source: 'pile' \| 'discard'`                           | Takes the top card of the draw pile or of the discard pile into the hand. Taking a Block from the discard pile fails (`cannot-take-block`); an empty discard pile fails (`discard-pile-empty`). An empty draw pile reshuffles the discard pile, except its top card, into a new draw pile (`reshuffled`), at most once per hand between two (once for each active player but one); when the draw pile runs out once more in the same hand, or the discard pile holds at most that top card, the hand ends with nobody going out. |
| `layDown`       | `groups: MeldGroup[]`                                   | Lays down the current milestone: one group per requirement, each group checked against it. A `MeldGroup` is `{ cardIds, runStart? }`; `runStart` pins the start of a run group. Fails with `already-laid-down`, `wrong-group-count`, `card-not-in-hand`, `duplicate-card` or a `MeldError`. If the lay down empties the hand, the player goes out.                                                                                                                                                                               |
| `takeBack`      | —                                                       | Puts the hand, in its order, and the melds of all players back to just before the lay down of this turn, so cards added since come back too. The player has not laid down (`tookBack`).                                                                                                                                                                                                                                                                                                                                          |
| `changeLayDown` | `groups: MeldGroup[]`                                   | `takeBack` and `layDown` in one step (`tookBack`, `laidDown`). When the new groups are not valid, nothing changes and the error is that of `layDown`. It may go out.                                                                                                                                                                                                                                                                                                                                                             |
| `hit`           | `cardId`, `secondCardId?`, `owner`, `meldIndex`, `end?` | Adds the card to the meld at `meldIndex` of `owner`'s melds, as in _Hits_; `end` picks the end a wild joins. Needs the player's own lay down (`must-lay-down-first`); fails with `no-such-meld`, `card-not-in-hand` or a `HitError`. With `secondCardId` both cards join as a pair (`hitPair`, `end` is ignored) and leave the hand in one move; the same id twice is `duplicate-card`. If the hit empties the hand, the player goes out.                                                                                        |
| `discard`       | `cardId`, `target?`                                     | Discards a card from the hand onto the discard pile and passes the turn. Passing the last card ends the hand (`wentOut`). Discarding a Block that is not the last card makes a player lose their next turn (`blocked`, and `turnSkipped` when that turn comes): between two the same player acts again. With more than two active, `target` names who (see _More than two players_). Discarding a flip-marked card in Flip switches the side in play (`flipped`, see _Flip_).                                                    |
| `resign`        | —                                                       | The player is out. At a table of two the other player wins at once (`gameEnded`). Allowed at any time, also when it is not their turn and also between hands (see _Timeout and resigning_).                                                                                                                                                                                                                                                                                                                                      |
| `leave`         | —                                                       | The same as `resign`, for a player whom the others go on without. A client cannot ask for it.                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### ActionError

Every `ActionError`:

| Error                      | When it is returned                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| `game-over`                | The game is finished.                                                                       |
| `hand-over`                | The hand is over.                                                                           |
| `not-your-turn`            | The acting player is not the current player.                                                |
| `wrong-step`               | The action does not fit the step.                                                           |
| `card-not-in-hand`         | The card is not in the acting player's hand.                                                |
| `discard-pile-empty`       | A draw from an empty discard pile.                                                          |
| `cannot-take-block`        | The top of the discard pile is a Block.                                                     |
| `already-laid-down`        | A second lay down in the same hand.                                                         |
| `wrong-group-count`        | The group count does not match the milestone's requirements.                                |
| `duplicate-card`           | The same card is in two groups, or given twice in a `hit`.                                  |
| `must-lay-down-first`      | A hit before the player has laid down.                                                      |
| `no-such-meld`             | `owner` and `meldIndex` name no meld.                                                       |
| `nothing-to-take-back`     | No lay down of this turn can be taken back, also in a game stored before this was possible. |
| `block-target-missing`     | A Block at a table with more than two active, with somebody to choose and no `target`.      |
| `block-target-not-allowed` | `target` is the player, is out or blocked already, or the card is no Block.                 |
| `player-out`               | `resign` or `leave` of a player who no longer plays.                                        |

A `layDown` can also return any `MeldError` and a `hit` any `HitError`; both
unions are listed in _Melds_ and _Hits_.

### GameEvent

Every `GameEvent`:

| Event         | Fields                                                               | When it is emitted                                                                                                                          |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `drew`        | `player`, `source`, `cardId`                                         | A card was drawn from the pile or the discard pile.                                                                                         |
| `reshuffled`  | `drawCount`                                                          | The draw pile was empty; the discard pile, except its top card, was shuffled into it; at most once per hand for each active player but one. |
| `laidDown`    | `player`, `milestone`                                                | The player laid down the milestone; `milestone` is the player's milestone index.                                                            |
| `tookBack`    | `player`                                                             | The player took back the lay down of this turn.                                                                                             |
| `hit`         | `player`, `owner`, `meldIndex`, `cardId`, `secondCardId?`            | A card, or a pair, joined a meld on the table.                                                                                              |
| `discarded`   | `player`, `cardId`                                                   | A card went to the discard pile.                                                                                                            |
| `flipped`     | `player`, `side`                                                     | Flip: the player discarded a flip-marked card; the side in play switched to `side` (see _Flip_).                                            |
| `blocked`     | `player`                                                             | The player loses the next turn: the one chosen for the discarded Block.                                                                     |
| `turnSkipped` | `player`                                                             | The player's turn was skipped.                                                                                                              |
| `wentOut`     | `player`                                                             | The player has no cards left; the hand is over.                                                                                             |
| `handEnded`   | `handNumber`, `wentOut`, `reason`, `penalties`, `advanced`, `parts`? | The hand ended: the hand number, who went out (or `null`), the points each player scores this hand, how they are made up and who advances.  |
| `handStarted` | `handNumber`, `starter`                                              | The next hand was dealt: the new hand number and its starter.                                                                               |
| `timedOut`    | `player`, `count`                                                    | The player ran out of time; `count` is their streak of timeouts in a row (see _Timeout and resigning_).                                     |
| `left`        | `player`                                                             | A player is out, at a table of more than two.                                                                                               |
| `gameEnded`   | `winner`                                                             | The game ended and `winner` won: a completed final milestone, a resign, a timeout forfeit or an abandon (see _Winning_).                    |

### An example of a turn

```ts
import { applyAction, newGame } from '@milestones/engine';

// The server seeds the rng with a secret seed and passes the coin-toss
// result as the starter.
let state = newGame('standard', 'game-42', 0);
const player = state.current;

// Draw the top card of the draw pile: the step becomes 'play' and the
// events hold one 'drew'.
const drew = applyAction(state, player, { type: 'draw', source: 'pile' });
if (!drew.ok) throw new Error(drew.error);
state = drew.value.state;

// Play is optional. Lay down the current milestone, one group per
// requirement, and hit a meld once your own milestone is down:
//   applyAction(state, player, { type: 'layDown', groups: [{ cardIds: [...] }] })
//   applyAction(state, player, { type: 'hit', cardId, owner, meldIndex })

// Discard one card from the hand: the turn passes to the other player and
// the events hold one 'discarded' — or two, if it was the last card.
const cardId = state.players[player]!.hand[0]!.id;
const discarded = applyAction(state, player, { type: 'discard', cardId });
if (!discarded.ok) throw new Error(discarded.error);
state = discarded.value.state;
```

## Ending a hand

From `scoring.ts`. When a hand ends — a player went out, the draw pile ran out
for the second time in the same hand, or neither pile can supply a draw —
`endHand` scores it, advances the players and either ends the game or deals the
next one. All functions are pure: they return a new state and
never mutate their input.

| Function                                                               | What it does                                                                                                                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `endHand(state: GameState): { state: GameState; events: GameEvent[] }` | Ends the hand `state` is in: scores the hands, advances the players, ends the game on a win or deals the next hand.                                                    |
| `rankPlaces(standings: readonly Standing[]): number[]`                 | The place of each entry of a group (`Standing`: `winner?`, `milestone`, `penalty`): the winner first, then by milestones and then points; equal entries share a place. |

What `endHand` does, in order:

1. Each player's hand is worth the penalty points of the cards left in hand on
   the side in play (`faceOf` + `penaltyParts`, with the profile's scoring
   table). The player who went out has an empty hand and scores 0. The
   `parts` of `handEnded` are the `penaltyParts` of each hand, by player index;
   the points are the sum of `count * value` over them. A race has no `parts`.
2. The hand points are added to each player's penalty total, and a player who
   laid down this hand advances to the next milestone; a player who did not
   repeats it.
3. A player who advanced past the final milestone wins the game (see
   _Winning_): `status` becomes `'finished'`, `winner` and
   `endReason: 'completed'` are set, `step` becomes `'hand-over'` and the
   events hold the `handEnded` and a `gameEnded`. No hand is dealt. When more
   than one player advanced past it in the same hand, the player with the lower
   penalty total wins; when the totals are equal nobody wins: `suddenDeath`
   becomes `true`, all players are set back to the final milestone and a
   sudden-death hand is dealt — the events hold a `handEnded` and a
   `handStarted`, and no `gameEnded`. A sudden-death hand is decided by going
   out, not by scoring: the player who went out wins even with a higher
   penalty total, with a `handEnded` and a `gameEnded`; when nobody went out,
   another sudden-death hand is dealt even if a player laid down, with a
   `handEnded` and a `handStarted`.
4. Otherwise the next hand is dealt with `dealHand`: the next player starts,
   `handNumber` grows by one and `side` resets to `'color'`. The events hold a
   `handEnded` (hand number, who went out or `null`, the points each player
   scores, who advances) and a `handStarted` (the new hand number and its
   starter).

`applyAction` calls `endHand` when an action ends the hand, so the server
usually does not call it directly. A finished game refuses every action
(`game-over`), so no hand is ever dealt after a win.

```ts
import { applyAction, endHand, newGame } from '@milestones/engine';

// A hand in the hand-over step, or any state: endHand scores and deals on —
// or ends the game when a player completed the final milestone.
const state = newGame('standard', 'game-42', 0);
const { state: next, events } = endHand(state);
// events[0] is a 'handEnded', events[1] a 'handStarted' for hand 2.
```

## Winning

From `scoring.ts`, inside `endHand`. The game ends when a player completes the
final milestone — the milestone with the highest id in the profile's list:

- **One player completes it this hand**: that player wins.
- **More than one completes it in the same hand**: of those, the player with
  the lower penalty total wins.
- **The penalty totals are equal too**: the players play a sudden-death hand.
  `suddenDeath` becomes `true`, all players are set back to the final
  milestone and the next hand is dealt. In a sudden-death hand the player who
  went out wins; when the hand ends with nobody going out, another
  sudden-death hand is dealt.

A win sets `status` to `'finished'`, `winner`, `endReason` to `'completed'` and
`step` to `'hand-over'`, emits a `gameEnded` event and deals no hand. The
player who went out in a sudden-death hand wins even with a higher penalty
total: the sudden-death result is decided by going out, not by scoring.

A finished game refuses every action with `game-over`, for either player.

## More than two players

The order of play is the list of active seats (`activeSeats`); a game of two is
the case with two entries. The player-facing rules are in `docs/rules.md`.

- **Blocks**: `discard` takes `target`, any active seat but the player's own and
  those already in `blocked`. It is needed while more than two are active and
  somebody can be chosen; with two it makes itself. With nobody to choose, the
  Block is a plain discard. The blocked seat is skipped (`turnSkipped`) when its
  turn comes.
- **Leaving**: `resign`, `leave` and `applyTimeoutForfeit` take a player out
  (`removePlayer(state, seat, endReason)`). Their hand goes to the bottom of the
  draw pile, their melds stay until the next deal and the turn passes on when it
  was theirs. In a race the hand ends when everybody who is left has laid down.
  The last active player wins. At a table of two no card moves and there is no
  `left` event: the game just ends.
- **Deciding hand**: only the players with the equal lowest total stay in
  `active`.
- **Reshuffles**: at most one per hand for each active player but one.

## Race

A game started with `race: true`. `actions.ts` ends its hand in `applyLayDown`,
with the lay down of the last active player who had not, or the lay down of the final milestone; `endHand`
scores no points when the state is a race, so only one player can ever complete
the final milestone. The `reason` of `handEnded` says why any hand ended:

| `reason`         | The hand ended because                                |
| ---------------- | ----------------------------------------------------- |
| `went-out`       | a player had no cards left                            |
| `both-laid-down` | race only: everybody has laid down                    |
| `last-milestone` | race only: a player laid down the final milestone     |
| `no-cards`       | the draw pile ran out, or neither pile could give one |

The view of a race has `race: true`. The bot plays as in a normal game: once it
is down it hits what fits and goes for going out. Hard holds no card back for
points; its discards still let high cards go first among equal ones, which
makes it stronger also in a race.

## Flip

From `actions.ts` and `state.ts`. The Flip deck is double-sided, so a Flip game
tracks the **side in play** — `'color'` or `'wild'` — in `state.side`. The
hands and the discard top are read through the side in play with `faceOf`.

**Discarding a flip-marked card** — a card whose face on the side in play has
`flip: true` — switches the side in play:

- The discard pile turns over: the card just played ends up at the bottom.
- The draw pile turns over as well.
- From now on both hands are seen through the new side.
- The events hold the `discarded` and a `flipped` with the new side.

What does not turn over:

- **Melds on the table keep the side they were laid with.** A meld card shows
  the face it was laid with, never the face of the current side in play (see
  _Player views_).
- **A new hand always starts with the color side in play**: `endHand` deals
  through `dealHand`, which resets `side` to `'color'`.

No flip happens when:

- the flip-marked card is the card that starts the discard pile — it is dealt,
  not discarded;
- the flip-marked card is the last card of the hand — going out ends the hand
  before the flip, and the next hand starts on the color side.

The new side stays in play until another flip-marked card is discarded. In
Standard and Express no card carries a flip mark, so `side` is always
`'color'`.

## Player views

From `view.ts`. The server is authoritative: it sends each client only that
player's view, never the `GameState`. A player must never be able to read
hidden information from network traffic, so `viewFor` returns everything the
player may see and nothing else.

| Function                                                     | What it does                                   |
| ------------------------------------------------------------ | ---------------------------------------------- |
| `viewFor(state: GameState, player: PlayerIndex): PlayerView` | Builds the view of `state` for `player`; pure. |

What stays hidden, and what the view carries instead:

| Hidden                             | Shown instead                                                          |
| ---------------------------------- | ---------------------------------------------------------------------- |
| The rng                            | Nothing: the deal order must not leak.                                 |
| The draw pile                      | `drawCount`, the pile's size; its order and ids stay hidden.           |
| The rest of the discard pile       | `discardTop` (id and the face on the side in play) and `discardCount`. |
| `drawnCardId`                      | Nothing: which card was drawn this turn stays out of the view.         |
| The opponent's hand, ids and faces | `handCount` only.                                                      |
| The player's own other side        | The hand is shown on the side in play only.                            |
| The other side of a laid meld card | The meld shows the face that lies up (see below).                      |

What the view holds: `profileId`, `you`, `side`, the player's own `hand` (id
and face on the side in play), `players` — a `PublicPlayer` for each seat,
holding the `handCount`, `milestone`, `laidDown`, `melds` and `penalty` —
`discardTop`, `discardCount`, `drawCount`, `current`, `step`, `handNumber`,
`handStarter`, `suddenDeath`, `status`, `winner` and `endReason`. A `PublicPlayer` has
`blocked: true` while that seat loses its next turn and `out: true` when it no
longer plays. In Flip, a table of two has the other side of the opponent's hand
in `opponentOtherSide`; a bigger table has `null` there and `otherSide` on each
opponent in `players`.

The player on turn also gets `takeBack` while the lay down of this turn can be
changed: `groups`, the card ids of each laid group, and `added`, the ids of the
cards added to melds since. All are their own cards, face up on the table.
`beforeLayDown` itself is never in a view.

Meld cards are reduced to a `VisibleCard`: the card's id and the face that lies
up on the table — the face the card was laid with, which after a Flip is not
always the face of the side in play. The other side of a laid card stays face
down. `ViewMeld` lists the meld's fields one by one, so a new field on
`LaidMeld` does not reach the client on its own.

In Flip each player legitimately sees the other side of the opponent's hand and
of the draw pile's top card: `opponentOtherSide` holds the opponent's other-side
faces — no ids, in a fixed order that does not reveal the hand order — and
`drawTopOtherSide` the top card's other-side face. Both are `null` outside
Flip.

## Bot

From `bot/index.ts`. The bot is one pure function that turns a view into the
next action at one of three levels: no I/O, no state, and deterministic for a
given view, level and memory.

| Function                                                                         | What it does                                                                                                                  |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `chooseAction(view: PlayerView, level = 'normal', memory = NO_MEMORY): Action`   | The bot's next action for `view`: the draw of step `'draw'`, and of step `'play'` a lay-down, a hit or a discard.             |
| `notePickups(ids: CardId[], events: GameEvent[], player: PlayerIndex): CardId[]` | The cards `player` took from the discard pile and still holds, after the events of a move. A flip and a new hand forget them. |
| `recall(view: PlayerView, seed: string, ids: CardId[]): BotMemory`               | The memory for the bot in the seat of `view`: those cards with their faces, without any that lie on the table.                |

`BOT_LEVELS` lists the `BotLevel`s: `easy`, `normal`, `hard`. A `BotMemory` is
`{ seed, pickedUp }`; `NO_MEMORY` has neither. The seed of the game only makes
the mistakes of Easy repeatable.

The **view-only rule**: `chooseAction` reads only the `PlayerView`, the same
public data a client receives, and what everybody saw.
The bot plays at every size. It hits the melds of every player; at a table of
more than two it blocks the player with the fewest cards (`bot/table.ts`), and
Hard watches the next player in order. It never sees the
`GameState`, the hidden hand of the opponent or the order of the draw pile.
Never call `chooseAction` when it is not the bot's turn (`view.current` is not
`view.you`) or the game is over (`view.status` is `'finished'` or `view.step` is
`'hand-over'`): the caller drives the bot only on the bot's own turn, while the
hand is still in play.

**Easy** (`bot/easy.ts`) is Normal with mistakes: it misses a lay-down now and
then, misses half of the hits, takes a useful discard only one time in four, and
at times discards any card.

**Hard** (`bot/hard.ts`) draws as Normal does, and:

- Discards the card whose loss leaves the fewest cards missing; among those, one
  that does not fit a laid group of the opponent (once they laid down, any group)
  and does not go with what they picked up; among those, the one that keeps the
  most cards of the deck that would help.
- Holds a Block until the opponent laid down or has 4 cards or fewer, or until
  its own turn can finish something.
- Searches the hits, both ends of a run for a wild and every order, for a way to
  go out.

**Strength.** The share of simulated games won, 400 per mode with fixed seeds
and the seats swapped every other game (`winRate`, `bot/strength.ts`):

| Mode     | Normal against Easy | Hard against Normal |
| -------- | ------------------- | ------------------- |
| Standard | 97.0%               | 74.0%               |
| Express  | 90.5%               | 64.0%               |
| Flip     | 95.3%               | 56.5%               |

In races:

| Mode     | Normal against Easy | Hard against Normal |
| -------- | ------------------- | ------------------- |
| Standard | 95.5%               | 71.3%               |
| Express  | 89.8%               | 64.8%               |
| Flip     | 81.5%               | 57.0%               |

**Measure with every change of the bot:** run `npm run bot:strength`
(`scripts/bot-strength.ts`), put its table in the pull request and in the tables
above. It takes many minutes and fails when Normal wins less than 65% against
Easy or Hard less than 55% against Normal. `npm test` does not measure the
strength: `bot/strength.test.ts` plays a few games with fixed seeds and compares
their exact results, so that a change of the bot is noticed.

The heuristics of Normal, each decided by one module:

- **The draw** (`chooseDraw`, `bot/draw.ts`): the top of the discard pile is
  taken only when it beats the draw pile. A Block never is. Before the milestone
  is down, a wild face is always taken, and another card when it lowers the
  number of cards the best plan still misses. Once the milestone is down, any
  card, a wild too, is taken only when it can hit a meld on the table, yours or
  the opponent's: two bots that swap useless wilds would never end the hand.
- **The plan** (`planMilestone`, `bot/plan.ts`): the analysis both the draw and
  the play build on. It finds the combination of one meld shape per milestone
  requirement that leaves the fewest cards missing, breaking ties by the lower
  penalty of the cards used, and reports the cards the best plan uses (`useful`)
  so the bot keeps them. `planMilestone` returns a `MilestonePlan`: the groups
  of the complete lay-down (`null` while cards are still missing), the number of
  cards missing, the useful cards and how many cards the plan places in each
  requirement, so a caller can show one have/need figure per requirement. A plan
  with nothing missing is the complete lay-down, checked with `formMeld` before
  it is reported. The search stays inside the bot's 5 ms budget per call:
  `plan.test.ts` warms the JIT, then times an 11-card hand — the most cards a
  hand holds mid-turn — against the largest milestone in rounds of 100 calls and
  requires the best round under 5 ms per call.
- **The play** (`choosePlay`, `bot/play.ts`): before the lay-down, the milestone
  goes down as soon as the plan completes it. After it, the first card in hand
  that fits a meld on the table is hit — number faces before wild faces, and
  the bot's own melds before the opponent's. When no single card fits, the next
  pair goes onto a run of pairs. A hit needs the milestone down, so
  before the lay-down the bot discards, and a hand that fits no meld discards
  too.
- **The discard** (`chooseDiscard`, `bot/discard.ts`): a Block goes first, because
  a discarded Block makes the opponent lose their next turn; else the
  highest-penalty card the plan drops and that is not a wild face — wild faces
  are kept while a card the plan drops can go; else the highest-penalty card
  that is not a wild face, even one the plan uses; else any card. Equal penalties
  keep the hand order.

```ts
import { applyAction, chooseAction, newGame, viewFor } from '@milestones/engine';

// The server builds the view with viewFor (see Player views) and passes it to
// the bot on the bot's turn only.
let state = newGame('standard', 'game-42', 0);
const view = viewFor(state, state.current);
const action = chooseAction(view);
const result = applyAction(state, state.current, action);
if (!result.ok) throw new Error(result.error);
state = result.value.state;
```

## Simulation

From `simulate.ts`. `simulateGame` plays a full bot-versus-bot game with
`chooseAction` driving both players, so every rule works together over many
turns. It is the test helper that catches stuck games, illegal actions and
lost cards that unit tests miss. Pure: no I/O, and deterministic for a given
seed — the coin toss that picks the starter comes from the seed, so the same
seed always gives the same game.

| Function                                                                                                                              | What it does                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `simulateGame(profileId: ProfileId, seed: string, levels = ['normal', 'normal'], maxActions = 20000, options = {}): SimulationResult` | Plays a full game with the bot for every player (one per entry of `levels`), each at the level of its seat; throws on an illegal action, a lost card, a hand that ends while the game plays, or a game that passes `maxActions` without finishing. |

`SimulationResult` holds `winner` (the `PlayerIndex` who won), `hands` (the
hand number the game ended on), `actions` (the number of actions played),
`turns` (the number of draws),
`flips` (how many times the side in play switched) and `final` (the finished
`GameState`). After every action the simulation checks the conservation of the
deck: every card of the deck is in the game exactly once, and none is lost or
duplicated.

In tests, run the profiles over a set of fixed seeds and assert on the result:

```ts
import { simulateGame } from '@milestones/engine';

// Same seed, same game: the result is deterministic.
const result = simulateGame('standard', 'sim-7');
expect(result.final.status).toBe('finished');
expect(result.winner).toBeDefined();

// Over many seeds every profile finishes with a winner, no illegal action
// and no lost card — a thrown error fails the test.
for (const seed of ['sim-0', 'sim-1', 'sim-2']) {
  expect(simulateGame('flip', seed).final.status).toBe('finished');
}
```

## Pile-up

The folder `pileup/` holds the rules of Pile-up (DESIGN.md, "Pile-up"). It has
its own state, actions, events and view. `GameState`, `ProfileId` and
`PROFILES` are for the milestone modes only.

`ModeId` is `ProfileId | 'pileup' | 'dozen' | 'stepup'` and `MODE_IDS` lists all of them.
`maxPlayersOf(mode)` and `turnSecondsOf(mode)` answer for both kinds.
`GAMES` lists the games in order, each with the modes that are its versions:
`milestones` has express, flip and standard, `pileup` has pileup, `dozen` has
dozen and `stepup` has stepup. A game with `unreleased` is not offered by the
web app: Blind Dozen and Step-up have it until their screens are complete.
`gameOf(mode)` gives the game of a mode.

| Function                                 | What it does                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `newPileGame(seed, starter, options?)`   | Deals the first hand. Options: `players`, `race`, `passOn` (on by default). |
| `applyPileAction(state, player, action)` | Applies a move and returns `{ state, events }` or a `PileActionError`.      |
| `applyPileForfeit(state)`                | Takes out the player on turn with `endReason: 'timeout-forfeit'`.           |
| `pileViewFor(state, player)`             | What one player may see.                                                    |
| `createPileDeck()`, `pilePoints(face)`   | The 108 cards and what a card scores.                                       |
| `simulatePileGame(seed, options?)`       | Plays a whole game with random legal moves and checks that no card is lost. |
| `choosePileAction(view, level?)`         | The bot's next action, or `null`. See _The bot of Pile-up_.                 |

**Also exported**: `pileActiveSeats(state)` (the seats that still play),
`allPileCardIds(state)` (for checks that no card is lost) and the numbers
`PILE_HAND_SIZE` (7), `PILE_MAX_PLAYERS` (6), `PILE_TURN_SECONDS` (60),
`PILE_TARGET_POINTS` (500) and `PILE_CAUGHT_CARDS` (4).

**Actions**: `play { cardId, color?, call? }` (`color` for a Wild and a Wild +4
only), `draw`, `keep`, `take`, `call`, `catch`, `resign` and `leave`. `call`,
`catch`, `resign` and `leave` do not need the turn. `step` is `drawn` after a
draw of a card that fits, and `play` otherwise.

**Events**: every end of a turn gives `turnEnded`. `drewCards` has a `reason`:
`turn` (a draw), `penalty`, `last-card` (the penalty after a hand's last draw
card) or `caught`. Its `cardIds` are for that player only, so a server removes
them for the others. The other events are `played`, `kept`, `turnSkipped`,
`directionTurned`, `called`, `caught`, `reshuffled`, `wentOut`, `handEnded`,
`handStarted`, `left` and `gameEnded`. `newPileGame` returns no events.

**View**: the own hand, `playable` (the cards that can be played now), the card
count and points of each seat, the top card, the color in play, the direction,
the penalty, who is exposed and the size of both piles. It holds no other hand,
no card under the top one and no rng.

**Public memory**: `lacks` of a seat, in the state and the view, lists the colors
that the player did not have when everybody could see it: the color in play at a
draw, or at a Wild +4. A color goes away when the player plays it. The list goes
away when the player is given cards (a penalty, a catch) and at a new deal. It is
a guess, because a drawn card can be of that color.

### The bot of Pile-up

From `pileup/bot/index.ts`. `choosePileAction(view, level = 'normal')` reads only
the `PileView` of its seat. It is pure: the same view and level give the same
answer. It returns a `PileAction`, or `null` when the seat has nothing to do.
The levels are the `BOT_LEVELS`.

Call it for the seat on turn. While a player is exposed, call it for every seat
also: a seat out of turn answers `call`, `catch` or `null`, and the seat on turn
can also answer with its turn action.

"Half of the time" and "one of four" are worked out from public numbers: the
hand number, the size of the draw pile, the seat and a card id.

- **Easy** plays the first card that fits. It passes a penalty on only half of
  the time. It forgets to call the last card in about one of four, and does not
  call it later. It never catches.
- **Normal** plays an action card when the next player holds 2 cards or less,
  and keeps a Wild while something else fits. It chooses the color that it holds
  most of. It always passes a penalty on when it can, preferably with a +2, and
  always calls. It catches an exposed player about half of the time.
- **Hard** attacks as Normal does, and also:
  - gets rid of the most expensive card when somebody holds 1 card (not in a
    race, which has no points);
  - prefers a color that the next player could not follow (`lacks`);
  - keeps the card that can bring the play back to another of its colors;
  - keeps its only +2 or Wild +4 while somebody holds 2 cards or less, the next
    player holds more than 1 and something else fits;
  - does not turn the direction toward a player with fewer cards;
  - draws instead of playing a Wild while it holds more than 3 cards, the next
    player is not low and no colored card fits;
  - always catches.

`pileup/bot/play.test.ts` measures the levels with fixed seeds: hands of one
race each, with the two levels in alternate seats. Each level must win more than
51.5 % of the hands against the level below, with 2 and with 4 players. It also
plays points games with 2 players: Hard must win more than 67 % of them against
Normal. This case fails without the rule about the most expensive card.

## Blind Dozen

The folder `dozen/` holds the rules of Blind Dozen (DESIGN.md, "Blind Dozen").
It has its own state, actions, events and view. The server plays the mode
`dozen`; the web app does not offer it yet.

| Function                                  | What it does                                                                |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `newDozenGame(seed, options?)`            | Deals the first hand and picks the starter. Options: `players`, `race`.     |
| `applyDozenAction(state, player, action)` | Applies a move and returns `{ state, events }` or a `DozenActionError`.     |
| `applyDozenForfeit(state)`                | Takes out the player on turn with `endReason: 'timeout-forfeit'`.           |
| `dozenViewFor(state, player)`             | What one player may see.                                                    |
| `createDozenDeck()`, `dozenColor(value)`  | The 144 cards and the color of a number.                                    |
| `simulateDozenGame(seed, options?)`       | Plays a whole game with random legal moves and checks that no card is lost. |
| `chooseDozenAction(view, level?)`         | The bot's next action, or `null`. See _The bot of Blind Dozen_.             |

**Also exported**: `dozenActiveSeats(state)`, `allDozenCardIds(state)` and the
numbers `DOZEN_ROWS` (3), `DOZEN_COLUMNS` (4), `DOZEN_SLOTS` (12),
`DOZEN_MAX_PLAYERS` (6), `DOZEN_TURN_SECONDS` (60) and `DOZEN_TARGET_POINTS`
(100).

**State**: `players` holds a `grid` of 12 slots and the `points` of each seat. A
slot is `{ card, up }`, or `null` when the card is gone; slots count row by row.
`drawn` is the card held, `closer` who closed the hand and `lastTurns` who still
has a turn. The piles have their top at the end.

**Actions**: `takeDiscard { slot }`, `draw`, `place { slot }`, `flip { slot }`
(discards the drawn card and turns that one up), `resign` and `leave`. `resign`
and `leave` do not need the turn. `step` is `drawn` while a card is held and
`choose` otherwise. The errors are `game-over`, `player-out`, `not-your-turn`,
`wrong-step`, `no-such-slot`, `slot-gone` and `card-face-up`.

**Events**: every end of a turn gives `turnEnded`. The `cardId` of `drew` is for
that player only, so a server removes it for the others. All cards in `swapped`,
`turnedUp`, `columnCleared` and `handEnded` lie open. `drew` has the `source`
`pile`. `handEnded` has `wentOut` (who closed), the `grids`, the `points` of the
hand by seat and `doubled`. The other events are `closed`,
`reshuffled`, `handStarted`, `left` and `gameEnded`. `newDozenGame` returns no
events.

**View**: the grids of all seats, where a slot is the card, `'down'` or `null`;
the points; the top of the discard pile; the size of both piles; `drawn` for its
holder only (the others see `step: 'drawn'`); `closer` and `lastTurns`. A card
that is face down is in no view, also not in the view of its owner.

### The bot of Blind Dozen

From `dozen/bot/index.ts`. `chooseDozenAction(view, level = 'normal')` reads only
the `DozenView` of its seat. It is pure: the same view and level give the same
answer. It returns a `DozenAction`, or `null` when the seat is not on turn or the
game is over. The levels are the `BOT_LEVELS`.

A "random-looking" card is worked out from public numbers: the hand number, the
size of both piles, the top card and the seat. The "average" of a face-down card
is the average of all cards that the seat cannot see.

- **Easy** takes the top of the discard pile only when it is 2 or less. It swaps
  that card, or the drawn card, with a random-looking card that is face down. It
  does not look at columns.
- **Normal** completes a column of numbers above 0 when it can. Else it swaps out
  its highest card face up when the new card is at least 3 lower. Else it puts a
  card of 4 or less on a card that is face down. On its last turn it swaps out
  the card with the highest number, with a face-down card at its average, when
  the new card is lower.
- **Hard** compares the expected total after each swap, with face-down cards at
  their average, and also:
  - plans columns: it values two equal cards above 0 in a column;
  - does not turn up a card without a reason, so it swaps out a face-down card
    only for a clearly low card;
  - avoids to discard a card that the next player needs to complete a column,
    when that player still has a turn;
  - closes a hand only when its expected total is below the expected total of
    each other player. When it holds a drawn card and has one card face down, it
    swaps out a card face up instead, unless that costs too much.

`dozen/bot/play.test.ts` measures the levels with fixed seeds: 300 whole games
for each pair, with the two levels in alternate seats. Normal must win more than
90 % against Easy, and Hard more than 70 % (2 players) and 65 % (4 players)
against Normal.

## Step-up

The folder `stepup/` holds the rules of Step-up (DESIGN.md, "Step-up"). It has
its own state, actions, events and view. The server plays the mode `stepup`;
the web app does not offer it yet.

| Function                                   | What it does                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| `newStepupGame(seed, options?)`            | Deals the game and picks the starter. Options: `players`, `race`.           |
| `stepupPileSize(players, race)`            | The cards of each own pile at the deal.                                     |
| `applyStepupAction(state, player, action)` | Applies a move and returns `{ state, events }` or a `StepupActionError`.    |
| `applyStepupForfeit(state)`                | Takes out the player on turn with `endReason: 'timeout-forfeit'`.           |
| `stepupViewFor(state, player)`             | What one player may see.                                                    |
| `createStepupDeck()`                       | The 160 cards.                                                              |
| `simulateStepupGame(seed, options?)`       | Plays a whole game with random legal moves and checks that no card is lost. |

**Also exported**: `stepupActiveSeats(state)`, `allStepupCardIds(state)` and the
numbers `STEPUP_TOP_NUMBER` (12), `STEPUP_HAND_SIZE` (5), `STEPUP_MAX_PLAYERS`
(6), `STEPUP_TURN_SECONDS` (60), `STEPUP_BUILD_PILES` (4),
`STEPUP_DISCARD_PILES` (4), `STEPUP_PILE_SIZE` (20),
`STEPUP_BIG_TABLE_PILE_SIZE` (15) and `STEPUP_RACE_PILE_SIZE` (10).

**State**: `players` holds the `hand`, the own `pile`, the four `discards` and
the number of `turns` of each seat. `building` holds the four building piles and
`aside` the cards of full piles. All piles have their top at the end. `stuck` is
true when the player on turn could neither draw nor play at the start of the
turn, and `stalled` counts such turns in a row. `step` is always `play`, and
`handNumber` is always 1.

**Actions**: `build { from, onto }`, where `from` is `{ kind: 'hand', cardId }`,
`{ kind: 'own' }` or `{ kind: 'discard', pile }`; `endTurn { cardId, pile }`,
`endTurnEmpty`, `resign` and `leave`. Piles are 0 to 3. `resign` and `leave` do
not need the turn. The errors are `game-over`, `player-out`, `not-your-turn`,
`no-such-pile`, `pile-empty`, `card-not-in-hand`, `card-does-not-fit` and
`hand-not-empty`.

**Events**: `built` (with the `number` that the card counts as), `pileTurned`,
`setAside`, `drewCards` (with the `reason` `turn`), `reshuffled`, `discarded`,
`turnEnded`, `left`, `handEnded` and `gameEnded`. A completed game gives one
`handEnded` with `wentOut`, which is null when nobody emptied their pile. Every
end of a turn gives `turnEnded`. The `cardIds` of `drewCards` are for that
player only, so a server removes them for the others.
`newStepupGame` returns no events.

**View**: the own hand; `fits`, the builds that the player can do now; for each
seat the number of cards in the hand, the top and the size of the own pile and
all discard piles; the building piles with their top card and number; and the
size of the draw pile and of the cards put aside. No view holds another hand or
a card of a pile face down, also not of the own pile.

### The bot of Step-up

From `stepup/bot/index.ts`. `chooseStepupAction(view, level = 'normal')` reads
only the `StepupView` of its seat. It is pure: the same view and level give the
same answer. It returns one `StepupAction`, or `null` when the seat is not on
turn or the game is over. The levels are the `BOT_LEVELS`.

A "random-looking" choice is worked out from public numbers: the seat, the hand
number, the size of the draw pile and of the cards put aside, and for each seat
the size of the own pile and of the discard piles.

All levels play the own pile when it fits. When the hand is empty, there is
nothing to draw, so each level then plays a card from a discard pile that fits,
and takes a Wild only when nothing else fits. This rule makes each game end.

- **Easy** else plays the first card of the hand that fits. It discards a
  random-looking card on a random-looking pile.
- **Normal** else plays cards from the hand or the discard tops only when they
  make a run on one building pile up to its own pile, or when they empty the
  hand. A run takes a card with the right number first, and a Wild only when no
  such card is there. It discards a number on the same number, else one lower
  on a higher one, else on an empty pile, else on any higher number. It keeps
  its Wilds.
- **Hard** plays like Normal, and also:
  - searches all rows of plays over the hand, the discard piles, the Wilds and
    all building piles that free the own pile. It prefers fewer Wilds. The
    search starts from the row of Normal and has a limit of 500 steps, so at the
    limit it still has a row that is at least as good;
  - does not leave a building pile one below the top card of the own pile of the
    next player, when it can avoid it: it raises such a pile with a card that is
    not a Wild, and chooses where its own card goes.

`stepup/bot/play.test.ts` plays 200 whole games for each level with 2 to 6
players. `stepup/bot/strength.test.ts` measures the levels with fixed seeds: 100
games for each pair and number of players. With 4 players, two seats have one
level and two seats the other. Normal must win more than 80 % against Easy, and
Hard more than 70 % (2 players) and 65 % (4 players) against Normal.

## Adding a game

A game has its own files in each package and one entry in each table by game.
Most tables are a `Record` keyed by `GameId`, `ModeId` or `SceneGame`, so the
compiler names each missing entry. The compiler does not name a missing id in
`MODE_IDS`, a missing member of the unions in `play/engine.ts` or a missing name
in the text of `raceLine`.

Add these files:

- Engine: `packages/engine/src/<game>/` with the rules, the view and the bot,
  and its export in `src/index.ts`.
- Protocol: `packages/protocol/src/views/<game>.ts` with the schema of its view,
  told apart by `profileId`. Add its messages and events to `client.ts` and
  `server.ts`.
- Server: `apps/server/src/play/<game>.ts` with a `ServerGame`: the engine with
  the intents it takes (`defineEngine`), the places of a finished game, the
  options of a new game and whether it counts milestones. The shared check
  answers `wrong-step` to the intents of other games.
- Web: `apps/web/src/screens/<game>/` with the running table, the preview, the
  rules, the card gallery and the result parts, and its table part in
  `src/data/`.

Extend these tables:

| Where                                    | What                                                             |
| ---------------------------------------- | ---------------------------------------------------------------- |
| `packages/engine/src/modes.ts`           | `GameId`, `ModeId`, `MODE_IDS`, `GAME_MODES`, `MODE_LIMITS`      |
| `packages/protocol/src/titles.ts`        | `TITLES`                                                         |
| `packages/protocol/src/views/index.ts`   | `VIEWS`                                                          |
| `apps/server/src/play.ts`                | `SERVER_GAMES`                                                   |
| `apps/server/src/play/engine.ts`         | `AnyState`, `AnyEvent`, `MoveError`, the return of `Engine.view` |
| `apps/web/src/gameRoutes.ts`             | `SCENE_SAMPLES`, `RULES_NAME_GAME`                               |
| `apps/web/src/screens/games/index.tsx`   | `GAME_SCREENS`, `PREVIEW_TABLES`                                 |
| `apps/web/src/screens/games/results.ts`  | `GAME_RESULTS`                                                   |
| `apps/web/src/screens/games/options.tsx` | `GAME_CHOICES`                                                   |
| `apps/web/src/screens/modes.ts`          | `MODES`, `GAME_CARDS`, the `'any'` text of `raceLine`            |
| `apps/web/src/data/serverGame.ts`        | the table parts and `pileClients`                                |
| `apps/web/src/data/passOn.ts`            | `NEW_GAME_FIELDS`                                                |
| `apps/web/src/data/stats.ts`             | the sample stats of each mode                                    |

A game with a new option of a new game also adds it to `GAME_OPTIONS` in
`apps/server/src/play/engine.ts` and to `CreateGame` in
`apps/server/src/index.ts`.

## Timeout and resigning

From `timeout.ts`, `abandon.ts` and `actions.ts`. The engine holds no clock and
plays no turn for a live player: when the profile's `turnSeconds` are over, the
server does nothing until the other player ends the game, and then it calls
`applyTimeoutForfeit`.

| Function / constant                                                                                                   | What it does                                                                          |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `applyTimeoutForfeit(state: GameState): Result<{ state: GameState; events: GameEvent[] }, 'game-over'>`               | The player on turn did not respond and is out; between two the other player wins.     |
| `applyTimeout(state: GameState): Result<{ state: GameState; events: GameEvent[] }, TimeoutError>`                     | Replay of old logs: plays the timed-out player's turn for them and counts it.         |
| `TIMEOUTS_TO_FORFEIT`                                                                                                 | Replay of old logs: timeouts in a row that forfeit the game, `3`.                     |
| `applyAbandon(state: GameState, player: PlayerIndex): Result<{ state: GameState; events: GameEvent[] }, 'game-over'>` | Replay of old logs: ends a running game for a player who left; the other player wins. |

**A timeout forfeit** by `applyTimeoutForfeit` at a table of two moves no card: the other player
wins, `endReason` is `'timeout-forfeit'` and the events hold a `gameEnded`. The
caller decides when the time is over and who may ask. On a finished game it
fails with `game-over`.

At a bigger table the forfeit takes the player on turn out and the others go on.
`applyTimeout` and `applyAbandon` are for games of two.

**Resigning** is the `resign` action of `applyAction`: allowed at any time by
either player, also when it is not their turn and also between hands, while the
game is `'playing'`. Between two the game ends at once: the other player wins, `endReason`
is `'resign'` and the events hold a `gameEnded`. On a finished game it fails
with `game-over`.

```ts
import { applyAction, applyTimeoutForfeit, newGame } from '@milestones/engine';

const state = newGame('standard', 'game-42', 0);

// The waiting player claims the game after the time of the turn is over.
const forfeited = applyTimeoutForfeit(state);
// forfeited.value.state.status is 'finished', endReason 'timeout-forfeit'.

// Either player may resign at any time; the other player wins.
const resigned = applyAction(state, 1, { type: 'resign' });
// resigned.value.state.status is 'finished', winner is 0, endReason 'resign'.
```

### Old rules

`applyTimeout` and `applyAbandon` are the rules that games saved before were
played under; `replay` of the server uses them. `applyAbandon` ends the game
with `endReason: 'abandon'` and fails with `game-over` on a finished game.

`applyTimeout` reuses `applyAction`, so every rule — Block, Flip, going out —
applies:

- In the `draw` step the player draws from the draw pile and discards the card
  it drew. When the draw ends the hand, there is nothing to discard.
- In the `play` step the player discards the card it drew when that card is
  still in hand, and the last card in hand otherwise; with an empty hand only
  the timeout itself counts.
- When a rule rejects the preferred card, the timeout falls back to another
  legal card in hand and still counts.

The timeout grows the player's streak of timeouts in a row
(`timeoutsInARow`); any valid move clears it — the lay-down, the hit or the
discard, also when it goes out — and the streak carries over to the
next hand. When the streak reaches `TIMEOUTS_TO_FORFEIT` the game
ends: the other player wins with `endReason: 'timeout-forfeit'`, and the
events hold a `timedOut` — with the count — and a `gameEnded`.

`TimeoutError` has two members:

| Error                            | When it is returned                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `game-over`                      | There is no turn to time out: the game is finished or the hand is over.                                                                         |
| `{ type: 'move-failed', cause }` | No forced move can be applied. `cause` is the rule that rejected it, so the server never mistakes a turn it cannot advance for a finished game. |
