# Milestones web app: the table

## Table

The two screens of a running game: the table and the result. On `#/table` and
`#/result`, `TableScreen` and `ResultScreen` build one fake client per scene;
on `#/game/<id>`, `GameScreen` uses the server client and, inside the shared
frame, the `MilestoneTable` of `src/screens/table/MilestoneTable.tsx`. Either way
the client sits in a `GameContext.Provider` for the table, and the parts of the
milestone table read the view with `useGameView()`. The parts that know no
milestones read the [shared table context](data.md#shared-table-context). Both table routes draw `AppFrame` without the tab bar.

### TableScreen

`src/screens/table/TableScreen.tsx`: the `Board` at the top and the hand
slot at the bottom, both drawn by `TableBody`, which the game route uses too.
The hand slot holds the milestone panel, the meld area,
the hand and the action bar, and owns the selection the hand and the action
bar share; the `key` of the scene resets it when the scene changes, and a
selection that left the hand, by a discard or a lay down, is gone. The meld
area shows the laid-down melds as small cards, or the hint "Lay down your
milestone to play cards here" before the lay down. The `sheet` parameter
`laydown` opens the lay-down sheet over the dimmed table. Once the client
reports a `result()`, after a resign for example, the screen shows that
game's result (see [Result](result.md#result)) in place of the table. The address stays
`#/table`.

The milestone panel (`MilestonePanel.tsx`) shows the milestone in progress
and how many cards are away (`Ready to lay down`, `1 card away`, `N cards
away`, `Laid down`); the ready words are green — the #6FE0B0 token of
docs/design/Flip.dc.html — the other away states keep the gold of
Main.dc.html. It draws the progress the client reports on the view
(`view.you.progress`), worked out by the engine's hand planner from the hand,
so it holds no rule of its own and updates live when the player draws or
discards. One have/need chip per group — the requirement in words, from
`requirementLabel`, and `have` of its size — the milestone label and the
trail complete the panel — except on the Flip table, where
docs/design/Flip.dc.html draws the panel without the chips and the trail
(`showProgress={false}`). On the wild side a note under the requirement:
"Wild side: pick the color when you lay the cards down."

### Board

`Board.tsx`, the middle of the table of `docs/design/Main.dc.html`:

- The header: the mode name and hand number, the points line ("You 20 pts ·
  Mira 35 pts"), the `FlipStatus` banner (see _Flip_) and the game menu (see
  _Resign_).
- Over the titles of the header, the connection banner (see _Connection
  banner_).
- The opponent strip: the avatar with the initials, in the avatar colour of
  the view, the name and rating (no rating in a server game) — or the card count in Flip, as
  docs/design/Flip.dc.html draws it — the
  milestone with its label and "laid down", and the hidden hand as card
  backs — or, in Flip, the other side of the opponent's hand as real cards,
  drawn on the side not in play. Below, the laid-down melds and the
  milestone trail.
- The piles around the turn timer: the draw pile and the discard pile as
  buttons, enabled only in the draw step, calling `draw('pile')` and
  `draw('discard')`. The discard pile is also disabled when it is empty or the
  engine says its top card cannot be taken (`canTakeDiscard`). A pile that can
  be tapped has a gold edge. In the play step with a card selected, the discard
  pile instead takes that card: it has a coral edge, and a tap discards, like
  **Discard**. The second tap of a double tap is ignored there, so a double tap
  that drew from the pile discards nothing. The draw pile names the cards left; in Flip it draws
  the other side of its top card (`drawTopOtherSide`) face up instead of the
  card back, with the "other side shown" label under it (DESIGN.md 5).
  The discard pile draws its top card and names it with `cardLabel`. The
  `TimerRing` shows the time left as a gold ring, labelled "Your turn", or
  with the opponent's first name ("Mira's turn") when the view's `step` is
  `'done'`. `TurnTimer` feeds it: it
  counts down to the view's `deadline`, holds while `paused`, and without a
  deadline, as in a scene, shows `secondsLeft` as it is. Against the bot it
  shows a calm mark of the same size in place of the ring: "Your turn" or "Milo
  is playing".

  The row is a grid with the timer in the middle. Both pile columns have a
  fixed width, so no event, name, card count or timer state moves the row
  sideways or moves one pile against the other. Below the label of each pile is
  one line of fixed height. Below the pile of the last draw it says who drew
  ("Mira drew", "You drew"); only a long name is cut. It comes from
  `view.lastDraw`, which stays until the next draw, is gone in a new hand and is
  empty after a reload or a reconnect without a draw among the moves you
  missed.

  Everything above the row, from the header to the opponent, has a height that
  follows the window and the mode only, so a lay down does not move the row. The
  connection banner takes no height. The opponent gives up height and scrolls in
  it; in a group on a phone only the opponent tiles scroll, not the header. An
  invite takes its line from it. On a phone the step line keeps room for three lines, and the text of a
  refused move stands in its place for five seconds. The `lastEvent` text is in the page for
  screen readers only. The fake scenes `express-drew-pile`,
  `express-drew-discard` and `express-drew-long` on `#/table` show the line, and
  `e2e/table-layout.spec.ts` checks the row in a browser.

### Groups

With one opponent the table is as above. With two and more (DESIGN.md 4) the
app counts seats from yours: 0 is you, 1 and up the others in the order of play.

- `Opponents.tsx` shows one tile each: avatar, name, number of cards, points
  (none in a race), milestone, "laid down", "blocked" and "out". The one who
  plays has the gold edge, and an arrow marks who comes next (`nextToPlay`).
  The header then has only your points.
- On a phone the tiles stand in one or two rows above the piles, and
  `TableGroups.tsx` lists below them the groups of everybody who laid down, one
  line per player. That area scrolls; the hand and the buttons stay.
- On a wide window the tiles stand side by side, each above its own groups.
- A hit goes to a group of any player.
- A discarded Block asks "Who loses a turn?" (`BlockChoice.tsx`) with those who
  are not blocked or out; **Cancel** keeps the card. With one choice, or with
  your last card, there is no question.
- Flip: the other side of one opponent's hand shows, the next player's at
  first; a tap on another tile shows theirs.
- The step line names who plays, adds "you are next", and says who blocked you
  until your turn starts. Once the time of a turn is over, **Go on without
  <name>** asks once. It is not there for a bot or when you are out.
- The hand-end sheet and the result list everybody with their place
  (`rankPlaces` of the engine, on the result the places of the server), and
  "Out" for who left. The result shows the points of each hand.
- The game menu and the result have **Add <name>** and **Block <name>** for
  each person. A person who is a friend or was asked shows that instead of
  **Add <name>** (`GET /api/games/:id/friend`).
- The recap of an Anytime game has one line for each player who moved
  (`describeGroupMoves`).
- A rematch opens a new waiting room; only who asked goes there.

The fake scenes `group-3`, `group-4`, `group-6`, `group-flip-6`,
`group-6-ready`, `group-flip-6-ready`, `group-3-hand-end`, `group-6-hand-end`,
`group-3-win` and `group-6-win` show a
group on `#/table` and `#/result`. `e2e/group-layout.spec.ts` checks the two
`-ready` scenes at 360 x 640 in a browser. Starting a group in the app is not
there yet.

### Waiting

A live turn has 60 seconds (DESIGN.md 6). When the view's `deadline` passes,
nothing happens by itself and the table shows that the game waits:

- The turn ring is full, in a calm colour, and says "Waiting". On your own turn
  the ring stands out in its last 15 seconds.
- On your turn the step line adds "Take your time, but <opponent> may now end
  the game" ("Your time is up: <opponent> may now end the game" in a
  [relaxed game](friends.md#relaxed-games)). Everything still works.
- On the opponent's turn the step line says "<opponent> has not played for a
  while" and `ClaimTimeout.tsx`, below it, offers **End game**. It asks once,
  "End the game? You win, and <opponent> gets a strike for not responding.",
  with **End game** and **Keep waiting**, and then calls `claimTimeout`. The
  server decides; a refused claim leaves the game open. The offer and the
  question are gone as soon as the opponent moves. While your own connection is
  lost, their buttons are disabled.

The app only compares the time of the state with its clock; the server decides
whether the game can be ended. The fake client shows both sides:
`#/table?scene=standard-late` and `#/table?scene=standard-waiting`.

### Step line

`StepLine.tsx`, below the piles, says what to do now (`role="status"`, so a
screen reader reads each new text). It derives the text from the view and the
engine's answers:

| When                                     | Text                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Draw step                                | Draw a card: tap the draw pile or the discard pile                                                 |
| Draw step, discard pile cannot be taken  | Draw a card: tap the draw pile                                                                     |
| Play step                                | Tap a card, then Discard to end your turn                                                          |
| Draw step, milestone ready               | Draw a card first, then you can lay down your milestone                                            |
| Play step, milestone ready               | Your milestone is ready: tap Lay down                                                              |
| Play step, laid down, a card fits a meld | Your milestone is down: tap a card to add it to a highlighted meld, or Discard it to end your turn |
| Play step, laid down, no card fits       | Your milestone is down. Tap a card, then Discard to end your turn                                  |
| Last card, it fits a meld                | Last card: add it to a highlighted meld or Discard it. Either one ends the hand                    |
| Last card, no card fits                  | Last card: tap it, then Discard to end the hand                                                    |
| Not your turn                            | <opponent> is playing                                                                              |

While the lay down of this turn can be changed, and the hand has more than the
last card or pair, the line reads "Your milestone is down. You can still change
it until you discard."

Once the time of the turn is over, the line says more; see _Waiting_.

When a Block skipped your turn in a game of two, the line starts with "Your turn
is skipped.".

A refused move or a move that did not arrive (`view.moveError`) shows its text
in place of the step line for five seconds or until the next state, whichever
comes first. A new move clears it too, so the same refusal shows again. The line
keeps its height, so the piles, the hand and the buttons stay.

A tap on a hand card in the draw step selects it and frames the line in gold,
with a short flash. Outside your turn the hand cards are disabled and none
shows as selected.

### Actions

`ActionBar.tsx`, the bottom of the hand slot: after the lay down of this turn,
while `you.takeBack` is there, **Lay down** reads **Change** and opens the same
sheet. **Lay down** opens the
lay-down sheet (the table route with `sheet=laydown`), enabled in the play
step before the milestone is laid down, with the ring of the sheet's button
while the hand can complete the milestone; **Discard <card>** discards the
selected card, enabled in the play step with a selection, and only then does
the label name the card with `cardLabel`. A disabled button has no fill and a
dashed edge in every mode. In every mode **Lay down** is the gold primary
button while the hand can complete the milestone in the play step
(`you.progress.away` is 0); otherwise **Discard** is the gold one and **Lay
down** stays available, but quiet.

### Hit

After your lay down, in the play step, select a hand card: every meld it can
join, yours or the opponent's, becomes a button ("Hit your meld 1", "Hit Mira's
meld 2"). Where the two ends of a run give different runs, **Low** and **High**
buttons pick the end, and name the number the Wild takes there ("Low · 5",
"High · 8"). A Wild in a laid-down run shows its number, small and in gold, and
is named "wild as 8"; `runNumbers.ts` reads it from the meld: from the start in a
run, and from the cards around the Wild in a run of pairs, where a number can be
there more than twice. `LaidCards.tsx` asks the engine (`canHit`, `hit`) which
melds take the card, and a tap calls `client.hit`. A refused hit shows its
reason above the hand until you select a card. A hit that empties your hand
goes out, with no discard.

A run of pairs also gets a target at the end where a pair of the next number
joins, when the selected card has a partner for it in the hand. Its text says
what a tap adds: "Both 11s", or "11 + Wild" when only a wild can be the partner.
The engine's `pairHits` picks the partner. Cards of such a pair are marked as
usable. With two cards left that form such a pair, the step line says that
adding both ends the hand.

### Resign

**How to play** in the game menu opens the [rules](cards.md#how-to-play) of the
version of the game in a sheet over the table, also in a race. **Close** or
Escape leads back to the running game. **How points work** stays in the menu.

`TableMenu.tsx`, the **Game menu** button of the header, has the switch
**Sound** (see [Sounds](motion.md#sounds)), **Home** and **Resign**. Above
**Home**, a line says what leaving does: "You can come back. The clock of your
turn goes on." in a live game, and "You can leave, your game waits here." against
the bot, in a [relaxed game](friends.md#relaxed-games) and when you are out.
**Resign** opens a sheet, "Resign this game?", with **Resign** and **Keep
playing**. Focus starts on Keep playing, and Escape keeps playing. **Resign**
calls `client.resign()`; the result follows. Against a person the menu has
**Block <name>** (see [Block](finding.md#block)).

### Quick reactions

In a game on the server against a person, `GameScreen` provides
`ReactionContext` (`src/data/reactions.ts`, with the six emoji and their names);
without it, as against the bot and on `#/table` and `#/result`, nothing of this
shows.

- `ReactionButton.tsx`, **Send a reaction**, opens the six; a tap sends one and
  closes them. On the table it takes the room left of the titles in the header
  and shows your avatar, so it covers no card and adds no height. The
  _Hand-end sheet_ has one too. The result screen has one in its top left
  corner while both players are connected.
- `ReactionPopups.tsx` shows a reaction large for 2 seconds beside the avatar
  of its sender (`data-reaction-anchor`), one per player, and a screen reader
  reads "Ben: clapping". It takes no tap. Without motion (reduced motion, or
  the switch on Stats) it only appears and goes.
- **Hide reactions** in the game menu hides those of the opponent; **Show
  reactions** brings them back. The choice stays on this device
  (`milestones.hideReactions` in `localStorage`).

The server client has `react(id)` and `onReaction(listener)`; a reaction makes
no new view of the table.

### Connection banner

`ConnectionBanner.tsx` shows "<opponent> disconnected" (under the header, and
on this table over its titles, between the two header buttons) while
the opponent is away for more than a second (at once on the result), so that a
page that changes its socket, as at the start of a game, shows nothing. A
disconnect ends nothing, so there is no countdown. Your own connection has the
banner of [No connection](#no-connection). The fake scenes `express-away`,
`flip-away`, `group-6-away` and `group-flip-6-away` show it.

### No connection

`ConnectionNotice` (`src/screens/ConnectionNotice.tsx`) is the banner about your
own connection. `GameScreen` decides what it says and gives that to every part in
`NoticeContext` (`src/data/offline.ts`), so another table can use these parts.

| State                                        | Banner                                                                |
| -------------------------------------------- | --------------------------------------------------------------------- |
| lost for less than 1 second                  | none                                                                  |
| lost for 1 second                            | "No connection. Trying again…", **Try now** and **Home**              |
| a game that opens, without an answer for 3 s | the same                                                              |
| a resignation waits for the connection       | "You resign as soon as the connection is back", **Undo** and **Home** |
| back after the banner showed                 | "You are back", for 2 seconds                                         |
| the page stopped following the game          | "This game stopped on this page" and **Home**, at once                |

On the table the banner lies over the header, left of the menu, so it covers no
card and nothing moves. The waiting screens, the waiting room of a group and the
result have it above their content.

While the banner of a lost connection shows, what needs the server is disabled:
the piles, **Lay down**, **Discard**, the targets of a hit, **End game**, the
reactions, **Block**, **Add friend**, **Rematch**, the invites and the buttons of
the waiting room. **Rematch** and **End game** are disabled as soon as the
connection is lost, before the banner shows. A page that stopped following the
game, for example because the game is open somewhere else, also disables
**Resign**. You can still select and sort your cards. The turn timer goes
on, because the clock of the server does.

A resignation that the server has not confirmed is kept in `localStorage`
(`milestones.resign.<player>.<game>`) for at most 24 hours
(`src/data/keptResign.ts`). The page sends it once after each `joined`, only
while the game runs and you are in it. A game that is over drops it, and so do
**Undo** and an error from the server. When you are not on the screen of that
game, `KeptResigns` (`src/screens/KeptResigns.tsx`) joins it in the background to
send it. Until then the row of the game on Home and My games says "Resigns when
you are online". While the list of games is not loaded, Home shows a row "Back to
your game" for each kept resignation. When a kept resignation is dropped, the
list of games loads again.

### Hand-end sheet

`HandEndSheet.tsx`, a bottom sheet over the table while the view has a
`handSummary`, that is after each hand but the last. After the last hand the
result screen comes instead.

A player who was away when the hand ended sees the sheet when they come back.
After a reload or a reconnect it comes back until this player closes it. When
two hands ended while away, only the last one shows.

- The title says how the hand ended: "You went out", "<opponent> went out" or
  "The draw pile ran out". A line explains it; after a lay down or a hit it
  says that no discard is needed.
- One row per player: the penalty points of the hand, the total, and
  "Milestone N next" or "Milestone N again". In a sudden-death hand both read
  "again".
- Under the points of each player, how they are made up, from the `parts` of
  the server (`points.tsx`, no counting in the app): "1 wild × 25 + 2 high (10
  to 12) × 10 + 3 low (1 to 9) × 5 = 60", or "No cards left, no points". In
  Flip a wild is a "star". A hand stored without `parts` shows only the total.
- "How points work" below the players opens the values of the mode's scoring
  table; a kind that scores 0 (the Block in Flip) has no row. The game menu has
  the same table, also during a hand. A race shows no points, no parts and no
  table.
- Who starts the next hand, and "It is your turn." once it is.
- **Next hand**, Escape and a tap beside the sheet close it, on this device
  only. It never closes by itself, and the other player can play while it is
  open.

Focus moves into the sheet and stays there, as in the [Lay-down sheet](hand.md#lay-down-sheet); both
use `src/ui/useSheetFocus.ts`. The fake client shows it with
`#/table?scene=standard-hand-won` and `#/table?scene=standard-hand-lost`.

### Flip

`FlipStatus.tsx`: only the Flip profile ever reaches the wild side, so the
banner draws there and nowhere else — a gold "WILD SIDE" pill with the flip
mark in the header. The `lastEvent` of the hand ("Mira flipped it") rides in
the banner's accessible name. With the wild side in play, the opponent strip shows the
other side of the opponent's hand (`otherSide`) and the card count beside
the name, the draw pile shows the other side of its top card
(`drawTopOtherSide`) face up, and the milestone panel carries the wild-side
note without the group chips and the trail.
