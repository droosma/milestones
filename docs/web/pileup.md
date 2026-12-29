# Milestones web app: Pile-up

Starting a Pile-up game (`pileup`), its table, the sheet after a hand, the
rules and the result. The rules are in [DESIGN.md](../../DESIGN.md#pile-up).

## Parts

| File                     | Content                                                       |
| ------------------------ | ------------------------------------------------------------- |
| `src/data/pileGame.ts`   | the table part over `gameConnection.ts` and the status line   |
| `src/screens/pileup/`    | the table, the other players, the hand, the cards, the colors |
| `src/data/pileScenes.ts` | made-up tables for the preview route                          |
| `src/data/passOn.ts`     | the remembered choice to pass on draw cards                   |

`GameScreen` draws `PileTable` for a game of Pile-up, by `GAME_SCREENS` of
`src/screens/games/`. The table uses the [shared table context](data.md#shared-table-context)
for the menu, the turn timer, the claim and the connection banner.

## Starting a game

Pile-up is a game with one version, so its title is "Pile-up" alone.
[Home](finding.md#home) gives it a card of its own, for 2 to 6 players
and against 1 to 5 bots. While the card is open, **Race** says "One hand: whoever
is out of cards first wins. No points." and the switch **Pass on draw cards** is
there too: "Answer a +2 or +4 with your own: the next player takes them all". It
is on at first and stored on this device (`milestones.passOn`). The invite of
Friends asks for the mode after the switches, so it always has **Pass on draw
cards**, with "In Pile-up, answer a +2 or +4 with your own and the next player
takes them all", and **Race** says "First to finish wins, no points: through all
milestones, or in Pile-up out of cards in one hand."

When it is off, each request for a new game of Pile-up sends `passOn: false`:
against bots, by link, for a group and with invites, also from the Friends page.
A search for a stranger sends no option, so **Find an opponent** says "Against
strangers draw cards can be passed on". The same holds for the bot that a live
search starts when nobody is there.

The wait for a friend, the [waiting room](groups.md) and the menu of the table
say "Draw cards cannot be passed on" when it is off.

The length on Home, about 60 minutes, comes from simulated games of the Normal
bot: a game of two to 500 points takes about 620 turns, at the 6 seconds per
turn that the 12 minutes of Express stand for. A race takes about 30 turns.

## Rules

`src/screens/pileup/PileRules.tsx` holds **How to play** and the deck with what
each card does; the page and the sheet are [shared](cards.md#how-to-play).
**How to play** in the menu of the table opens it in a sheet over the game, so
the game stays open. The [cards page](cards.md) of the mode is
`#/cards?mode=pileup`, which exists in a production build too. The preview
gallery `#/cards` has the same section. While the card of
Pile-up is open, Home links to the cards page (**How to play**), and the page
has **Back to Home**.

## Layout

The table is as high as the window and does not scroll. From the top:

- the header with the reaction button, the hand number, your points and the menu;
- the other players in the order of the seats, with their cards and points (no
  points in a race), and an arrow that shows the direction of play. With one
  opponent from the start, the tile is one row and there is no arrow. A group
  of which two players are left keeps the arrow;
- the draw pile, the top card of the pile in a ring of the color in play, the
  shape and the name of that color, the turn timer and the penalty (`+6`);
- the status line, which says the last move in words;
- the hand, in two rows when there are more than 10 cards on a phone or 24 on a
  wide window;
- the buttons.

On a low phone the turn ring is smaller than 92 px, and so is its text.

## Playing

- Only the cards that can be played can be tapped. They have a gold edge. Only
  the selected card stands up, with a thicker edge.
- A tap selects a card. A second tap, **Play**, a tap on the pile or a drag to
  the pile plays it.
- A tap on a Wild opens the choice of the four colors, each with its shape and
  name.
- After a draw of a card that fits: **Play it** or **Keep it**.
- With a penalty: add a draw card, or **Take 6**.
- With two cards on your turn, **Last card!** can be switched on before you
  play. A player who forgot it gets the button **Last card!**, and the others
  get **Catch!** with the name, until the next move.
- The sort button is the choice of the [hand](hand.md), by number or by color.

## End of a hand

A sheet over the table, over the next hand that is already dealt:

- who won the hand, or that nobody did (the draw pile ran out);
- per player the points won, the total on the way to 500 as a bar, and for the
  others what their cards are worth: the cards of 20, the cards of 50 and the
  sum of the numbers. A race shows no points;
- who starts, and **Next hand**.

The list of players scrolls, so **Next hand** stays in view.

The server says what the cards are worth in `held` of the `handEnded` event. A
reload shows the sheet again until it is closed. The hand that ends the game has
no sheet: the [result](result.md#pile-up) shows it.

## Anytime

On opening an [Anytime](finding.md#anytime-games) game, a line above the status line says what
the others did since your last turn.

## Motion and sound

See [motion](motion.md#pile-up).

## Preview

`#/pileup?scene=<id>` shows a made-up table, for development only. The scenes
are `turn`, `penalty`, `caught`, `six`, `duel` (one bot), `hand` (the sheet),
`sixhand` (the sheet of six players), `result` (two players) and `group` (four).
Only **Next hand** does something in a preview.
