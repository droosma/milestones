# Milestones web app: Blind Dozen

The table of Blind Dozen (`dozen`). The rules are in
[DESIGN.md](../../DESIGN.md#blind-dozen).

## Starting a game

Blind Dozen is a game with one version, so its title is "Blind Dozen" alone.
[Home](finding.md#home) gives it a card of its own, after Pile-up, for 2 to 6
players and against 1 to 5 bots. It can be played with friends, by link, in a
group and with a stranger, live and Anytime. While the card is open, **Race** says
"One hand, not up to 100 points: the lowest total wins."

The length on Home, about 11 minutes, comes from 400 simulated games of two
Normal bots: a game to 100 points takes about 110 turns, at the 6 seconds per
turn that the 12 minutes of Express stand for. A race takes about 30 turns.

## Rules

`src/screens/dozen/DozenRules.tsx` holds **How to play** and the deck, from -2 to
12 with the number of cards of each. The page and the sheet are
[shared](cards.md#how-to-play). While the card of Blind Dozen is open, Home links
to the rules page, `#/cards?mode=dozen`, which exists in a production build too.
**How to play** in the menu of the table opens the rules in a sheet over the
game. The preview gallery `#/cards` has the same section.

## Parts

| File                      | Content                                              |
| ------------------------- | ---------------------------------------------------- |
| `src/data/dozenGame.ts`   | the table part over `gameConnection.ts` and its text |
| `src/screens/dozen/`      | the table, the hand-end sheet and the cards          |
| `src/data/dozenScenes.ts` | made-up tables for the preview route                 |

`GameScreen` draws `DozenTable` for a game of Blind Dozen, by `GAME_SCREENS` of
`src/screens/games/`. The table uses the [shared table context](data.md#shared-table-context)
for the menu, the turn timer, the claim and the connection banner.

## Layout

The table is as high as the window and does not scroll while its content fits.
When it does not fit, for example with a claim and a connection banner on a low
window, the table scrolls. From the top:

- the header with the reaction button, the hand number, your points and the menu;
- the other players, each with a grid of 3 x 4, their name and points: one in
  full width, two or three side by side, four or five in two rows. In a wide
  window all of them stand in one row, and four or five use the full width of
  the table. A gold edge marks whose turn it is;
- the draw pile, the discard pile, the place of the held card and the turn timer;
- after a player closed: who did, and who is still to play;
- in an Anytime game, the moves of the others since your last visit; when the
  window is too low for all lines, they scroll;
- the last move in words and what you can do now, or whose turn it is;
- your 12 cards;
- the sum of your open cards, and **Discard it** or **Put it back**.

A wide window has larger cards. From 640 px high, a table of six with its
button and the line of who closed the hand fits without scrolling.

## Playing

- A tap on a pile takes a card. The card then lies held beside the piles.
- The cards that can be used have a gold edge. One tap on a card swaps it.
- A card of the discard pile can be put back until it is placed: tap the pile
  again or **Put it back**. The client sends nothing before the swap, and then
  only `takeDiscard` with the slot.
- After a draw, **Discard it** leaves only the face-down cards to tap. The tap
  turns one up (`flip`).
- A card can also be dragged from the discard pile or from the held place to a
  slot.

The tab keeps the held discard card and **Discard it** over a reload or a lost
connection. The server keeps a drawn card. Without a connection all controls are
disabled.

## End of a hand

A sheet (`DozenHandSheet.tsx`) covers the table. It says who closed the hand
and shows for each player the grid, the sum, **Doubled** with the doubled
points where it applies, the points of the hand and the total on a bar to 100.
The sheet says that fewer points is better. A race has no totals and no bar. A
player who left has no grid. **Next hand**, Escape or a tap beside the sheet
closes it.

The title and **Next hand** or **See result**, with the lines that go with it,
stay in view. Only the list of players scrolls. You come first. In each row the
grid, with small cards, is on the left, and the name, the sum, the points and
the bar are to its right. In a wide window two or three rows are side by side.
A card that turns up out of view does not scroll the list. The cards that were face down turn up, one player after the other
(see [motion](motion.md#blind-dozen)).

The sheet comes back after a reload or a reconnect (`lastHandEnd`) until you
close it. The browser keeps the closed hand in `localStorage`. After a reload
no card turns.

## End of a game

The sheet of the last hand names the winner, and **See result** opens the
[result](result.md#blind-dozen). A game that ends without a last hand, for
example by a resign or a timeout, and a game that you open after its end go to
the result at once.

## Preview

`#/dozen?scene=<id>` shows a made-up table, for development only. The scenes are
`turn`, `held`, `waiting` and `end` for two players, and `six`, `sixheld`,
`sixwaiting`, `sixrecap`, `sixclosed`, `sixcrowded` and `sixend` for six. `end`
and `sixend` show the sheet at the end of a hand. No control does anything in
a preview. `e2e/dozen-layout.spec.ts` checks that nothing overlaps in the scenes
of six at 320 x 568, 360 x 640 and 1366 x 768, that the table of `six`,
`sixheld` and `sixclosed` does not scroll at 1366 x 640 and 1366 x 768, and
that the table of `sixcrowded` scrolls to its last row at 360 x 640 and
844 x 390. It checks that the sheet of `end` and
`sixend` keeps **Next hand** in view at 320 x 568, 360 x 640, 390 x 664 and
1366 x 640.
