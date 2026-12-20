# Milestones: the rules

These are the rules every mode shares, plus the card and meld rules of each
deck. `DESIGN.md` section 3 is the source of truth for the design; this page
describes what the engine implements.

## Cards

Each mode uses its own deck. Every card has a color — `amber`, `teal`,
`violet` or `coral` — and every color also has its own shape, so color is
never the only cue.

### Classic deck (Standard): 108 cards

| Card                 | Count | Notes                                   |
| -------------------- | ----- | --------------------------------------- |
| Number cards 1 to 12 | 96    | Two copies of each number in each color |
| Wild                 | 8     | Any number and any color                |
| Block                | 4     | Makes the opponent lose their next turn |

### Express deck: 54 cards

| Card                 | Count | Notes                                   |
| -------------------- | ----- | --------------------------------------- |
| Number cards 1 to 12 | 48    | One of each number in each color        |
| Wild                 | 3     | Any number and any color                |
| Block                | 3     | Makes the opponent lose their next turn |

### Flip deck: 104 double-sided cards

Every card has a **color side** and a **wild side**. A hand starts with the
color side in play.

| Side       | Cards           | Notes                                                                    |
| ---------- | --------------- | ------------------------------------------------------------------------ |
| Color side | 96 number cards | Two copies of each number in each color                                  |
| Color side | 8 Stars         | Two per color. Any number; the color is fixed                            |
| Wild side  | 96 number cards | Eight copies of each number. The number is fixed; the player picks color |
| Wild side  | 8 Stars         | Any number and any color                                                 |

- **Flip marks**: on the color side, one copy each of amber 1, 5, 9; teal 2,
  6, 10; violet 3, 7, 11; coral 4, 8, 12 (12 cards). On the wild side, one
  copy of each number 1 to 12, and one Star (13 cards).
- The color face printed on the back of each wild face is a fixed pairing,
  decided once and stored as data. It never changes.
- There are no Blocks in the Flip deck.

## Melds

A meld is a group of cards laid down together. The kinds are:

| Meld                   | Rule                                                         | Modes             |
| ---------------------- | ------------------------------------------------------------ | ----------------- |
| Set                    | Cards of the same number, any colors                         | All               |
| Run                    | Consecutive numbers, any colors                              | Standard, Express |
| Color run              | Consecutive numbers, all the same color                      | Express, Flip     |
| Color group            | All the same color, any numbers                              | Standard, Express |
| Odd group / Even group | All odd (or all even) numbers, any colors, repeats allowed   | Express           |
| Odd run / Even run     | Consecutive odd (or even) numbers, such as 1, 3, 5, 7        | Express           |
| Run of pairs           | Two cards of each of consecutive numbers, such as 6, 6, 7, 7 | Express           |

Shared rules:

- Runs go up to 12 and do not wrap from 12 back to 1.
- A meld needs at least one card with a printed number. Wilds and Stars fill
  the rest. A Wild or Star takes on a fixed number — and a fixed color, where
  the meld needs one — when it is laid down, and keeps it until the hand ends.
- A Block can never be part of a meld.
- Flip: a color run made only of wild-side cards has no color yet. The first
  color-side card added to it fixes its color.

## Adding to melds

Once your own milestone is down, you may add cards to any meld already on the
table — yours or your opponent's — if the card fits that meld.

- **Sets, color groups, odd and even groups**: a Wild fits any of them. A
  number card fits when its value or color matches: the same number for a
  set, the same color for a color group, the right parity for an odd or even
  group.
- **Runs**: a number card fits the next number below the lowest number or the
  next number above the highest number of the run — two apart for an odd or
  even run, one apart otherwise. A Wild fits on either end. The run never
  grows past 12 or below 1.
- **Run of pairs**: takes a hit like a run: one card below the lowest number
  or one above the highest number extends the span. Pairs are not re-checked
  on a hit, so a single card may sit at an end — 6, 6, 7, 7 plus an 8 becomes
  6, 6, 7, 7, 8 — and a second card of that number can never join later,
  because the number is then inside the span.
- A color run keeps one color: the added card's color must be free (a Wild) or
  equal to the run's color. A color group or color run that has no color yet
  takes the color of the first card added to it.
- A Block can never be added to a meld.
