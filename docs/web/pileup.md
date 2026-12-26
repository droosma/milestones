# Milestones web app: Pile-up

The table of a Pile-up game (`pileup`). The rules are in
[DESIGN.md](../../DESIGN.md#pile-up). Home does not offer the mode yet. The end
of a hand and the result screen, the motion and the sounds are not there yet:
once a game is over, the table names the winner and offers **Home**.

## Parts

| File                     | Content                                                       |
| ------------------------ | ------------------------------------------------------------- |
| `src/data/pileGame.ts`   | the table part over `gameConnection.ts` and the status line   |
| `src/screens/pileup/`    | the table, the other players, the hand, the cards, the colors |
| `src/data/pileScenes.ts` | made-up tables for the preview route                          |

`GameScreen` draws `PileTable` when the view of the game has the profile
`pileup`. The table uses the [shared table context](data.md#shared-table-context)
for the menu, the turn timer, the claim and the connection banner.

## Layout

The table is as high as the window and does not scroll. From the top:

- the header with the reaction button, the hand number, your points and the menu;
- the other players in the order of the seats, with their cards and points (no
  points in a race), and an arrow that shows the direction of play;
- the draw pile, the top card of the pile in a ring of the color in play, the
  shape and the name of that color, the turn timer and the penalty (`+6`);
- the status line, which says the last move in words;
- the hand, in two rows when there are more than 10 cards on a phone or 24 on a
  wide window;
- the buttons.

## Playing

- Only the cards that can be played can be tapped. They stand higher and have a
  gold edge.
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

## Preview

`#/pileup?scene=<id>` shows a made-up table, for development only. The scenes
are `turn`, `penalty`, `caught` and `six`. The buttons of a preview do nothing.
