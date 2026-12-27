# Milestones web app: the hand and the lay-down sheet

## Hand

`Hand.tsx`: the player's cards, 52 px on a phone, overlapping so a full hand
of twelve fits the 390 px reference screen (for the wide window, see [Wide
window](windows.md#wide-window)). The card drawn this turn
(`drawnCardId`) is raised until the first card is selected in the turn. It does
not rise again in that turn, also not when the selection goes away. A reload
can raise it again. Tapping a card selects it and lifts it, so after a selection
only the selected card stands up. With a mouse (`hover: hover` and
`pointer: fine`), the card under the pointer rises a little.

The hand is sorted (`handOrder.ts`, a pure function over the faces of the side
in play): by number, then color (amber, teal, violet, coral), or by color, then
number. Wild cards and then blocks stand at the right. The numbers of the Flip
wild side have no color, so both orders sort them by number. The button at the
hand ("Sorted by number" or "Sorted by color") switches. The device keeps the
choice; with a blocked storage it holds until the page closes. The drawn card
is raised at its sorted place, and the lay-down sheet uses the same order.

### Dragging

A hand card can be dragged with a finger or the mouse to the discard pile or to
a group that takes it (`useCardDrag.ts`). Taps and the keyboard work as without
it, and dragging adds no rule:

- A press that moves less than 9 px stays a tap.
- A drag selects the card as a tap does, so the same targets light up, also
  **Low**, **High** and the pair targets. Before the draw, the step line
  flashes. In the turn of the opponent nothing moves.
- A drop on a target (`data-drop`) clicks it. A drop elsewhere or a cancelled
  touch brings the card back.
- In a group, the area with the groups on the table scrolls while a card is
  held at its top or bottom edge.
- A press on a card neither scrolls nor selects text (`touch-action: none`).
  The rest of the page scrolls as before, so a target outside a small screen is
  scrolled into view before the drag.

A card that can be used now has a small gold pointer above it, and its name
ends in ", can be used". `usableCards.ts` takes every answer from the engine:

- Before the lay down, when the hand can complete the milestone, in the draw
  and the play step: the cards of the planner's arrangement
  (`you.progress.ready`).
- After the lay down, in your play step: the cards that fit a meld of any
  player (`canHit`).
- In the turn of the opponent: none.

The lay-down sheet marks hand cards too, see _Lay-down sheet_.

## Lay-down sheet

`LayDownSheet.tsx`, opened with `sheet=laydown`: a bottom sheet over the
dimmed table of `docs/design/LayDown.dc.html`, one row per requirement of
the milestone with its status. The assembly is local state: tapping a hand
card adds it to the highlighted group, tapping a card in a group returns it
to the hand, and Close, a lay down or Escape drops it all. **Auto-arrange**
fills the groups from `client.arrangement()`; **Lay down** calls
`client.layDown` and returns to the table when it succeeds. Focus moves into
the sheet when it opens and Tab wraps inside it, so the dimmed table stays
out of reach.

As **Change** the sheet opens with the groups as they were laid down and every
other card of `handBeforeLayDown` in the hand, also those added to melds since,
and then says "The cards you added this turn come back to your hand." **Lay
down** calls `client.changeLayDown`, **Take back** calls `client.takeBack`, and
Close changes nothing.

The cards of a ready run lie in its order, each Wild with the number it stands
for. When the cards allow more than one run (the engine's `possibleStarts`),
the group asks "Where does the wild go?" (or "Where do the wilds go?") with one
button per run, such as "5 6 7" and "6 7 8"; the chosen one has a check mark
and a heavier edge. The lowest run counts at first. A choice stays while the
cards allow it, a number card that extends only one of the runs selects that
run, **Change** opens on the run as laid, and **Lay down** sends the start of
each run.

The first group that is not complete is highlighted when the sheet opens. A
tap or an Auto-arrange that completes the highlighted group moves the
highlight to the next group that is not; a complete group picked by hand keeps
the highlight, so it can take extra cards where the rules allow it. When a card
leaves another complete group and opens it, the highlight moves from the
complete group to that one; an incomplete group keeps the highlight.

With every group complete, each hand card that still fits a group (`formMeld`)
is marked as in the _Hand_. A tap on it puts it in the highlighted group when
it fits there, else in the first group that it fits. No card is added by
itself, also not by Auto-arrange.

The line at the top (`role="status"`) says where the milestone stands:

| When                                 | Text                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Every group, and a card still fits   | Your milestone is complete. You can add the marked cards too, or press Lay down.                  |
| Every group forms its meld           | Your milestone is complete. Press Lay down.                                                       |
| The hand can complete it, groups not | Your cards can complete this milestone. Fill every group, then press Lay down.                    |
| The hand cannot complete it          | Not complete yet: you still need cards for 2 sets of 3. Close this sheet to go back to the table. |

The missing part comes from the engine's planner (`you.progress`). With every
group complete, **Lay down** carries a ring so it stands out.

**Auto-arrange** applies an arrangement only when it completes the milestone,
or when it only adds cards to the groups. When it finds no complete one, it
says "Auto-arrange found no way to complete the milestone. Your placed cards
stay where they are." (`role="status"`).

`groupStatus` gives each group its status line. A ready group names the meld
("Ready · 7s", "Ready · 3 to 6", "Ready · amber", "Ready · 3 pairs"); a
short group names the cards it still needs ("Needs a 7", "Needs 2 more
cards", and for a short run "Needs a 6 or a Wild"); every other failure
takes its text from `MELD_ERROR_TEXT`, one English text per `MeldError`
member. The table is typed with `satisfies Record<MeldError, string>`, so a
new `MeldError` member fails the type check until it gets a text here:

| `MeldError`       | Text                                |
| ----------------- | ----------------------------------- |
| `too-few-cards`   | Needs more cards                    |
| `contains-block`  | A block can never be part of a meld |
| `no-number-card`  | Needs at least one number card      |
| `mixed-values`    | The number cards do not match       |
| `mixed-colors`    | The colors do not match             |
| `wrong-parity`    | A number has the wrong odd or even  |
| `duplicate-value` | Two number cards share a value      |
| `not-consecutive` | The numbers do not form a run       |
| `out-of-range`    | The run does not fit 1 to 12        |
| `not-pairs`       | The cards do not form pairs         |
