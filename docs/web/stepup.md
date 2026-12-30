# Milestones web app: Step-up

Step-up (`stepup`). The rules are in [DESIGN.md](../../DESIGN.md#step-up).

## Starting a game

Step-up is a game with one version, so its title is "Step-up" alone.
[Home](finding.md#home) gives it a card of its own, after Pile-up and Blind
Dozen, for 2 to 6 players and against 1 to 5 bots. It can be played with
friends, by link, in a group and with a stranger, live and Anytime. While the
card is open, **Race** says "A short game: everybody's own pile has only 10
cards."

The length on Home, about 13 minutes, comes from 400 simulated games of two
Normal bots: a game takes about 130 turns, at the 6 seconds per turn that the
12 minutes of Express stand for.

## Rules

`src/screens/stepup/StepupRules.tsx` holds **How to play** and the deck: 1 to 12
and Wild with the number of cards of each. The page and the sheet are
[shared](cards.md#how-to-play). While the card of Step-up is open, Home links to
the rules page, `#/cards?mode=stepup`, which exists in a production build too.
**How to play** in the menu of the table opens the rules in a sheet over the
game. The preview gallery `#/cards` has the same section.

## Parts

| File                       | Content                                              |
| -------------------------- | ---------------------------------------------------- |
| `src/data/stepupGame.ts`   | the table part over `gameConnection.ts` and its text |
| `src/screens/stepup/`      | the table, the other players and the cards           |
| `src/data/stepupScenes.ts` | made-up tables for the preview route                 |
| `src/motion/`              | `useStepupMotion.ts` and `stepupMotions.ts`          |
| `src/sound/stepupCues.ts`  | which sounds a change brings                         |

`GameScreen` draws `StepupTable` for a game of Step-up, by `GAME_SCREENS` of
`src/screens/games/`. The table uses the [shared table context](data.md#shared-table-context)
for the menu, the turn timer, the claim and the connection banner.

## Layout

The table is as high as the window and does not scroll while its content fits.
From the top:

- the header with the reaction button and the menu;
- the other players, each with their name, the top card of their own pile, the
  number of cards left in it and the tops of their four discard piles. That top
  card shows one number with its shape, and is larger than the discard tops. A tap
  opens those piles with all cards. A gold edge marks whose turn it is;
- the draw pile, the four building piles with the number that each needs next,
  and the turn timer;
- in an Anytime game, the moves of the others since your last visit;
- what the last other player did, and what you can do now;
- your own pile with the number left, and your four discard piles with the
  covered numbers;
- your hand;
- **End turn**.

A lower window has smaller cards. A wide window has larger cards.

## Playing

- Cards that can be used have a gold edge. A tap on a card that fits one
  building pile plays it. Piles that need the same number count as one.
- A card that fits more places, such as a Wild, stands up and those piles are
  marked. A second tap chooses.
- **End turn**, then a card of the hand, then a discard pile ends the turn. With
  an empty hand **End turn** ends it at once. The turn does not end by itself
  when nothing fits.
- A card of the hand or of the own pile can also be dragged to a building pile.
  A card of the hand can be dragged to a discard pile. A drop outside a target
  lets go of the card.
- In **End turn** mode each card of the hand has the gold edge, and the own pile
  and discard piles do not.

The tab keeps the selected card and **End turn** over a reload or a lost
connection. Without a connection the controls that move a card are disabled and
the table says so.

## End of a game

A game of Step-up has one hand, so no sheet opens after it. The
[result](result.md#step-up) takes the place of the table. The
[motion and the sounds](motion.md#step-up) of the table are in that page.

## Preview

`#/stepup?scene=<id>` shows a made-up table, for development only. The scenes
are `turn`, `held` and `waiting` for two players, and `six`, `sixheld` and
`sixwaiting` for six. No control does anything in a preview.
`e2e/stepup-layout.spec.ts` checks the scenes of six at 320 x 568, 360 x 640,
390 x 844 and 1366 x 768.
