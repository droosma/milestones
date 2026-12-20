# Milestones: the engine

The developer guide to `packages/engine`. The engine holds the game rules and
nothing else: no I/O, no timers, no DOM. All examples import from
`@milestones/engine`.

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

| Function                                                   | What it does                                                                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `createDeck(deck: DeckId): Card[]`                         | Builds an unshuffled deck: `'classic'` (108), `'express'` (54) or `'flip'` (104 double-sided cards). Card ids run from 0 in a fixed order. |
| `faceOf(card: Card, side: Side): Face`                     | The face in play: `card.front` for `'color'`, `card.back` for `'wild'` (falling back to the front when there is no back).                  |
| `penaltyPoints(face: Face, scoring: ScoringTable): number` | Penalty for a face left in hand: `low` for numbers 1–9, `high` for 10–12, `wild` for any wild face, `block` for a block.                   |
| `isNumber(face: Face): face is NumberFace`                 | Type guard for number faces.                                                                                                               |
| `faceLabel(face: Face): string`                            | Short label for logs and tests: `"amber-7"`, `"any-7"`, `"wild"`, `"amber-wild"`, `"block"`.                                               |

Key types: `Color` (`'amber' | 'teal' | 'violet' | 'coral'`), `Side`
(`'color' | 'wild'`), `Face` (`NumberFace` with a value and color, `WildFace`
with an optional fixed color, or `BlockFace`), and `Card` with `id`, `front`
and an optional `back`. Every `NumberFace` and `WildFace` carries a `flip`
flag: the Flip deck marks the cards that switch the side in play (see
`DESIGN.md` section 5).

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

## Hits

From `hits.ts`. Once a milestone is down, players add cards to melds on the
table.

| Function                                                                                | What it does                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hit(meld: LaidMeld, card: Card, side: Side, end?: RunEnd): Result<LaidMeld, HitError>` | Returns a new meld with the card (seen from `side`) added. Never mutates `meld`. For the sequence kinds, `end` (`'low'` or `'high'`) picks the side a wild face joins; number faces fit on exactly one side and `end` is ignored. |
| `canHit(meld: LaidMeld, card: Card, side: Side): boolean`                               | `true` when `hit()` succeeds. `hit()` without `end` already picks the side with room (high first, then low), so one call is enough.                                                                                               |

What fits:

- **Sets** take a wild or the same number; **odd/even groups** take a wild or
  the right parity; **color groups** take a wild or the same color (or any
  color while the group's color is undecided).
- **Runs** (`run`, `colorRun`, `oddRun`, `evenRun`, `pairRun`) take a number
  one step below `start` or one step above `end`, within 1..12; the step is 2
  for `oddRun` and `evenRun`, 1 for the others. A wild joins the given `end`,
  else the high end when there is room, else the low end.
- A `pairRun` hit does not re-check the pair structure: one card extends the
  span by one value, so a hit can leave a single card at an end (`6, 6, 7, 7`
  plus an 8 becomes `6, 6, 7, 7, 8`). A second card of that value can never
  join afterwards, because the value is then inside `start`..`end`.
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
