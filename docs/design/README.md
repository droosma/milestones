# Design canvas

These files are a copy of the owner's UI design canvas ("Milestones game UI").
They are the visual reference for `apps/web`. `DESIGN.md` section 11 lists the
decisions behind them.

- Each `*.dc.html` file is one screen or component, drawn at the reference size
  of 390 x 844 px. Open a file in a browser to read its markup and styles. The
  files load `support.js` from the canvas tool, which is not in this repository,
  so they do not render on their own. Read them as a specification.
- `canvas.json` gives the order and the title of each screen on the canvas.
- The names, people and numbers in the screens are sample data.

| File                 | Screen                                                            |
| -------------------- | ----------------------------------------------------------------- |
| `Card.dc.html`       | One card face: number, Star, Wild, Block, back and the Flip faces |
| `Cards.dc.html`      | Every card face of the three decks                                |
| `Home.dc.html`       | Home: pick a mode                                                 |
| `Searching.dc.html`  | Searching for an opponent                                         |
| `MatchFound.dc.html` | Match found and coin toss                                         |
| `Main.dc.html`       | Game table                                                        |
| `LayDown.dc.html`    | Lay-down sheet                                                    |
| `Flip.dc.html`       | Flip table, wild side in play                                     |
| `Result.dc.html`     | Game result                                                       |
| `Profile.dc.html`    | Player profile                                                    |
| `Buddies.dc.html`    | Buddies                                                           |
| `Challenge.dc.html`  | Challenge a buddy                                                 |
| `Games.dc.html`      | My games (async)                                                  |

When the design changes, replace these files with a new copy of the canvas in
one commit, so the history shows what each screen was built against.
