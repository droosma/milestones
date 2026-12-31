# Milestones web app: finding a game

## Race

A race (DESIGN.md section 4) is an option of a game. The **Race** switch
(`src/screens/RaceSwitch.tsx`) stands in the open card on Home and in the invite
of Friends. On Home its line says what a race of the chosen version is. The invite
of Friends asks for the mode afterwards, so its line follows that choice. A race link
without a mode has one line for all games. It is off at first and stored on this device
(`src/data/race.ts`, `milestones.race`). `createGame` and `sendInvite` send
`race: true` when it is on.

A game has one or more versions (`GAMES` of `@milestones/engine`); a version is
a mode. `modeTitle(mode, race)` of `@milestones/protocol`, which the web app
calls `modeName` (`src/screens/modes.ts`), names a game in full, "Milestones ·
Express · Race"; a game with one version is not repeated, "Pile-up · Race".
`GameName` adds the Anytime tag after it, "Milestones · Express · Race ·
Anytime". The banners of Home, the invites and rematch requests, the searches, the waiting
pages, Games and the result use the full title. The header of a table has the
version alone, "Express · Race". The view and the lists carry the option. The waiting page
takes the mode from the list of open games or the remembered invite, and says
"Race" while it knows neither.

**Copy** of a race puts "Join my Milestones race: <link>" on the clipboard. A
normal game copies the link alone. Either link also says it to whoever opens it,
see [Game links](#game-links).

A race of [Blind Dozen](dozen.md#starting-a-game) is one hand, and the lowest
total wins. A race of [Step-up](stepup.md#starting-a-game) has own piles of 10
cards. A race of Milestones shows no points:

- The table header counts the milestones done, "You 3 · Ben 4".
- After your lay down the step line says that you are done while you wait for
  the other player and their time is not over. On your own turn it says how to
  end the turn. In a game over several days it keeps "You can leave, your game
  waits here."
- The hand-end sheet is titled "Both laid down" when the second lay down ended
  the hand, and lists only the next milestones.
- A lay down that ends the hand is celebrated over that sheet.
- The result says "You win the race!" or names the winner of the race.

## Game links

The link of the waiting page says what the game is:
`#/game/<id>?mode=<mode>&pace=<pace>&race=1`, with `race` only for a race. The
page takes these from the server, the list of open games or what the tab
remembers of the game it made (`src/data/friendGame.ts`). While it knows neither
the mode nor a race, the link is bare.

The words only show what the game is: the game itself decides. The router keeps
only known values and ignores the rest, and no text of the link is shown.

A link with a known mode or `race=1` opens `src/screens/InvitedScreen.tsx` before
the game: "You are invited to a game", the game such as "Milestones ·
Express · Race · Anytime", below it "like <name>" for the game (see
[Home](#home); not for a link without a mode), "Live" for a live game, one line about a race when it is one, **Play** and **No thanks**. **Play**
opens `#/game/<id>`, which joins. **No thanks** opens Home and tells nobody. A
bare link, as made before these words, joins at once. A player whose open or
finished games list the game, such as the one who made it, never sees the page.

## Find a game

The way from the mode pick to the table starts on Home (`#/`). It reads the
account with `useAccount`, takes the games from `PICKER_GAMES` of `src/screens/modes.ts` and moves
with `navigate` from `src/router.ts`.

### Home

`src/screens/HomeScreen.tsx`, the design of `docs/design/Home.dc.html`: the
player card, the games, a banner and the ways to start a game. Without
previews, some of these are gone (see [Hidden screens](running.md#hidden-screens)).

- The player card shows the name of the account and, from `useStats()`,
  **Games**, **Win rate** and **Streak**. Each shows `–` until the stats load.
  The avatar color comes from `account.me()`.
- Under **Choose a game**, `src/screens/GamePicker.tsx` shows a card per game
  of `GAMES`, made to be used by other screens too. One card is open, with a
  gold edge. Right behind the name, smaller and muted, a card says which
  well-known game it is like ("like <name>", `LIKE_TITLES` of
  `packages/protocol/src/titles.ts`). On a narrow screen this goes on its own
  line. A screen reader reads it as part of the name of the button, after a
  comma. A closed card shows the icon, the name, one line, and "3 versions"
  or, for a game with one version, its length. A tap opens it and closes the
  other. The open card of a game with several versions has a button per version
  with its name and length, and the description of the chosen one. Below stand
  **Race**, **Pass on draw cards** for [Pile-up](pileup.md#starting-a-game),
  on a phone **Bots:** (see [Play the bot](#play-the-bot)),
  and **How to play** where the game has that page. The games are Milestones,
  Pile-up, [Blind Dozen](dozen.md#starting-a-game) and
  [Step-up](stepup.md#starting-a-game), in that order. The cards are buttons with
  `aria-expanded` and `aria-pressed`, the versions a radio group.
- The device remembers the game chosen last and the version chosen last of each
  game (`src/data/gameChoice.ts`, `milestones.gameChoice`). The first time it is
  Milestones, Express. With a blocked storage the choice holds until a reload.
- A new game needs its entry in `GAMES`, its title in `TITLES`, its reference in
  `LIKE_TITLES`, its line and
  icon in `src/screens/modes.ts` and its versions in `MODES` there. The picker
  needs no change.
- On a phone, **Find an opponent**, **Play with friends** and **Play the bot**
  stay at the bottom of the window, right above the tab bar, and the games
  scroll behind them (`position: sticky`). The tab bar stays in view on Home
  too. When the page fits, the buttons stand where they would without this:
  from 780 px of height at the bottom of the window.
- The banners follow the open games of `useMyGames()`. Each
  [relaxed game](friends.md#relaxed-games) that waits for you has its own. Of the other
  open games, with one, "Back to your game with <opponent>" ("Back to your game"
  without a name) opens it, and with more, "You have N open games" opens
  `#/games`.
- **Find an opponent** asks first how to play, then searches for a stranger.
  See _Find an opponent_.
- **Challenge a buddy** opens Buddies, a preview.
- **Play with friends** always opens the choice of the pace and the friends to
  [invite](friends.md#invites). **Share a link** creates a game of the chosen version and
  pace on the server and opens it.
- **Play the bot**, beside it, does the same for a game against the bot. See
  _Play the bot_. **Find an opponent** has a row of its own above the two.
- In a low window (see [Low phone windows](windows.md#low-phone-windows)) the player card makes room while
  there is news of a search, and "Choose a game" is for screen readers only.

### Play the bot

The first time, **Play the bot** opens a sheet, `src/screens/LevelSheet.tsx`,
that asks for the level: Easy, Normal or Hard. The device remembers the choice.
**Bots:** sets how many, 1 at first; more make a [group](groups.md). On a phone
it stands with the options of the open game, on a wide window below the buttons.
After that one tap starts the game, and **Bot level: <level> · Change** below
the button opens the sheet again; a change there starts no game. The app sends
`POST /api/games` with `mode`, `"opponent": "bot"` and `level` and opens
`#/game/<gameId>`. The server deals at once (see _The bot_ in
[server.md](../server.md)), so there is no waiting screen: until the first state
arrives, the screen says "Opening your game…". The tab remembers that the game
is one against the bot for this. A refused start shows the same message on Home
as for **Play with friends**.

The seat of the bot, Milo, is marked `bot` in the server's messages, and the
view has `opponent.bot` and `opponent.level`. Everything that differs follows
from them:

- The table shows the level under the name of Milo, and Games shows it on open
  and finished games.

- Milo has its own avatar, `src/ui/BotAvatar.tsx`, with a small robot mark, on
  the table, the result and Games.
- The game has no turn timer: see [Table](table.md#table). Nothing shows seconds, and nobody
  can end the game for the other.
- The game menu says "You can leave, your game waits here." and has **Home**.
  Home then says "Back to your game with Milo".
- The result has no **Add friend** and no strike. **Rematch** starts at once,
  because the bot agrees at once.
- Games lists the open game with "Your turn": while nobody watches, the bot
  plays its turn at once, so a listed game waits for the player. The list of
  the server does not say whose turn it is.
- Stats counts the games and wins against the bot in one line of their own,
  "Against the bot: 3 games · 1 win", and below it the wins per level, once
  there is such a game. The other
  numbers count games against people only.

### Play with friends

`src/data/friendGame.ts` holds the create request of the link. It sends
`POST /api/games` with the mode, and `"pace": "relaxed"` for a game over several
days, and opens `#/game/<gameId>`. The server
gives the seat to the signed-in player, under the name of the account.

When the server does not create the game, Home says "Could not create the game.
Try again." A player at the limit of open games (HTTP 409) reads "You already
have 5 open games. Finish one first."

`src/screens/GameScreen.tsx` is that route. It creates the server client with
the name of the account; a player without a seat joins as the second player.

- Before the deal of an [invite](friends.md#invites) this browser sent: the wait for that
  friend.
- Else before the deal of a game a search found (`src/data/found.ts` remembers it
  in the tab): "You play Ben", and a second after the server answered
  without cards also "Waiting for Ben…". No link, no **Copy**. An Anytime game that was found at once
  has no name until the server says it: "Opening your game…".
- Else until the server answers, in a tab that neither made the link nor sent the
  invite: "Opening your game…".
- Else before the deal, while the other seat is empty: **Waiting for your friend**,
  the [game link](#game-links) and **Copy**. When the other player is in the game but not
  connected: **Waiting for** their name, and the game starts when they are back. A
  refused join shows the reason instead.
- After the deal: the table. The lay-down sheet opens on the same route.
- After the game: the result with the numbers of your seat and without a
  rating, because a game with a friend is unrated. **Rematch** sends `rematch`; when the server names
  the new game, the tab opens it. When the server refuses the rematch, the
  screen says why and **Rematch** is free again.

### Find an opponent

A search for a stranger (DESIGN.md section 8), of the chosen version and with
the switch **Race**. A Pile-up search always passes on draw cards, see
[Pile-up](pileup.md#starting-a-game). The sheet of `src/screens/FindOpponent.tsx` first asks the
way to play, **Live** or **Anytime**, with the last choice marked. It is the
choice of **Play with friends** (`milestones.pace`), so Live at first. The sheet
says what happens, with **Search** and **Cancel**.

#### Live games

**Search** opens `#/search`, `src/screens/SearchScreen.tsx`, after
`docs/design/Searching.dc.html` and `MatchFound.dc.html`, without the tab bar.
`src/data/liveSearch.ts` holds the WebSocket of
[`GET /api/search/live`](../server.md#get-apisearchlivemodemoderace1levellevel),
with the level of the bot when the player chose one.

| Moment                  | The page shows                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Searching               | the mode and race, a ring that fills in 60 seconds, the time waited, "If nobody is there within a minute, you play Milo, the bot", **Cancel**                         |
| A match                 | "You play Mia", with a sound and a short vibration when these are on; **Cancel** until the cards are dealt; after 1.5 seconds the table                               |
| Nobody after 60 seconds | "Nobody is searching right now. You play Milo, the bot.", the bot avatar, **Search again** and **Cancel**; after 3 seconds the game starts                            |
| The other did not join  | "Your opponent did not come. We search on", and the ring goes on with the time already waited                                                                         |
| The connection dropped  | "The connection dropped. We connect again.", until the server answers again; also after a match, until the cards are dealt                                            |
| The search ended        | "You did not join in time.", "Could not search. Try again." or that another tab searches, with **Search again** and **Home**; at 5 open games the limit, and **Home** |

The page joins the matched game itself and keeps the search socket open until
the first state of the game, as the server asks: only then can it say that the
other one did not come. A page in the background names the match in the title of
its tab ("You play Mia · Milestones") and opens the table once the player is
back. There is no vibration with reduced motion or with "Motion and vibration"
off, and the ring then steps each second instead of moving.

Leaving the page stops the search, and a notice says so for 5 seconds. **Cancel**
goes Home. Back from the table does not return to the search. A search that
stops while the connection is gone connects once more and closes normally, so
that the server ends it too; it tries for 60 seconds.

#### Anytime games

While a request is on its way, **Cancel** and Escape do nothing. While
notifications of this device are `off`, the sheet also offers **Turn on
notifications**, once per visit of the tab.

**Search** sends `POST /api/search`. When somebody was waiting, the game opens at
once. Otherwise the search waits and `src/screens/Searches.tsx` shows it on Home
and Games:

| News                                                                | Buttons                         |
| ------------------------------------------------------------------- | ------------------------------- |
| Looking for an opponent · Milestones · Express · Anytime            | **Stop**                        |
| Your game against Mia has started                                   | **Play**                        |
| Nobody wanted to play Milestones · Express this week. Search again? | **Search again**, **No thanks** |

A search that does not start says why in the sheet: the limit of 5 open games,
which counts waiting searches too, or "Could not search. Try again."

The server lists only the searches that wait. So this browser remembers them
(`milestones.search.<playerId>`, `src/data/search.ts`). `followSearches` reads
what became of one that is gone: a new Anytime game of its mode that the player
has not seen is the found one; a finished one that was dealt after the search was
asked for means that it was found too; after 7 days without one, nobody came; else it was
stopped elsewhere and is forgotten.

Games against a stranger look like other Anytime games.

### Block

A game against a person has **Block <name>** in the menu of the table and on the
result. It asks once: "You will not meet <name> again, and <name> is not told."
The Friends screen lists **Blocked**, only when there is one, each with
**Unblock**. The menu and the result remember a block for the tab
(`milestones.blocked`); an unblock forgets them all.
