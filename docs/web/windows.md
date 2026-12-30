# Milestones web app: low phone windows and wide windows

## Low phone windows

The browser bars of a phone leave about 640 to 740 px of the 844 px reference
height. Below the wide layout the game table is exactly as high as the visible
window (`100dvh`) and the page does not scroll. The instruction line with the
sort button, the hand and the two action buttons stay at the bottom. The
viewport keeps its default `viewport-fit`, so the browser itself keeps the page
inside the safe area of the phone. The part above takes what is left.

`sizesFor` in `src/ui/useSizes.ts` gives the step, and `TableFrame` marks the
table with it for the style sheets:

| Window height | Step | What changes                                                                                                                 |
| ------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| 780 px up     | 0    | the table as drawn                                                                                                           |
| 720 to 779 px | 1    | small gaps, a two-line milestone panel, no empty meld box, smaller piles and timer, the opponent on one line with the points |
| below 720 px  | 2    | still smaller piles and timer, in Flip no caption over the other side, and no milestone panel once laid down                 |

Flip is compact at every phone height, so step 0 draws it as step 1 does, with
the larger piles. When the laid cards are too many, only their areas scroll; a card held near the
top or bottom edge of such an area scrolls it. The other side of the
opponent's hand in Flip is one row that overlaps when there is no room. The
lay-down sheet keeps its title and buttons in sight and scrolls the groups and
the hand. The sheet after a hand and the result page keep their buttons in
sight too.

Home marks itself `data-short` in a phone window lower than 780 px. It then
draws everything closer together: the header is lower, each number of the player
card is one line, the cards of the games put their line below "3 versions" and
the switches their line below the switch. It leaves out "Welcome back" and the
description of the version, so that the games, the race switch and the buttons
fit 360 x 640. A higher phone window puts the ways to start at the bottom.
When the games do not fit, the start buttons and the tab bar stay at the bottom
of the window and the games scroll behind them, see [Home](finding.md#home). The
tab bar then has the height `--tab-bar-height` of `tokens.css`.
`e2e/home-layout.spec.ts` checks this with all games of the engine.

With three and more players on a phone, the tiles of the opponents keep their
height and the area with the groups takes what is left, at least one line.

Test a change of the table at 390 x 664, 360 x 640, 412 x 732 and
390 x 844 px, in Express, Standard and Flip, before and after laying down.

## Wide window

A window at least 900 px wide and 640 px high is wide. Below that, everything
draws as on the phone, which stays the reference. The script has the condition
in `src/ui/useSizes.ts` (`WIDE_MIN_WIDTH`, `WIDE_MIN_HEIGHT`); every `@media`
rule of the style sheets repeats it, and a test keeps them the same.

`sizesFor(width, height)` gives the sizes, and `useSizes()` follows a resize.
`Board`, `Hand`, `LaidCards`, `TimerRing` and `LayDownSheet` use it. The card
widths grow with the height of the window up to 880 px, for example the hand
from 72 to 112 px, and up to a quarter more on a large monitor. In a high,
narrow window the hand stays small enough for twelve cards side by side.

The game table (`GameScreen` and `TableScreen`) takes the window, up to
1240 px wide and up to 1480 px on a large monitor, and does not scroll:

1. the mode, hand number and points, with the menu;
2. the opponent with their card backs, and on the right their laid-down cards,
   in Flip also the other side of their hand;
3. your milestone, the piles around the timer, and your laid-down cards;
4. the line that says what to do, the hand and the buttons.

With three and more players, row 2 is a column for each opponent, with their
groups below the tile; the columns take the room the rest leaves and their
groups scroll.

Many laid-down cards wrap and scroll inside their own area. The milestone panel
and the meld area stand beside the piles, so `TableScreen` passes them to
`Board`: the order of the page and of the keyboard focus is the order on the
screen.

Lay down, the end of a hand, Resign, Change name, Delete account and Challenge
are centered dialogs, 480 px wide and Lay down 760 px. Their buttons stay in
sight while the rest scrolls.

The screens around the game use the window too, with text and buttons about 15
percent larger than on a phone. The sizes are in the style sheet of each screen.

| Screen                 | Wide layout                                                 |
| ---------------------- | ----------------------------------------------------------- |
| Tab bar                | at the top, each icon beside its text                       |
| Home, 1000 px          | the name and rematch requests over two columns: the player, |
|                        | open games and the buttons, then the games                  |
| Stats, 960 px          | two columns: the player, the modes and the finishing        |
|                        | numbers, then the stats list                                |
| Games, Friends, 760 px | one column                                                  |
| Result, 640 px         | one centered column, the buttons right below the numbers    |
| Sign in, loading,      | one centered group                                          |
| unreachable, waiting   |                                                             |
| Cards                  | the phone column                                            |

`AppFrame`, `HomeScreen` and `ProfileScreen` also change the order of the page,
so that the order of the keyboard focus is the order on the screen.
