# Milestones web app: groups

A game for 3 players or more (DESIGN.md sections 2 and 7). Express takes 3 at
most, Standard and Flip 6. A game of two works as described in the other files.
The server is in [server.md](../server.md#groups).

## Making a group

`createGroup` of `src/data/friendGame.ts` sends `POST /api/games` with `seats`.
A live group sends no `pace`.

- **Play with friends** (`src/screens/FriendChoice.tsx`) has a check for each
  friend. While nobody is checked, each friend also has **Invite**, which makes
  a game of two with one tap, as before. After a check one button replaces them.
  With one friend checked it reads "Invite Ben" and
  makes a game of two. With more it reads "Invite 3 friends" and
  makes a group with a seat for each player the mode takes, so that bots and the
  link can fill the rest. Express lets no more than 2 friends be checked and
  says "Express is for 2 or 3 players".
- **Players by link**, 2 at first, sets the number of seats of **Share a link**.
- **Bots:** on Home, 1 at first, sets the number of bots of **Play the bot**,
  all of the chosen level. With one bot it is a game of two.

## Waiting room

`src/screens/WaitingRoom.tsx`, on `#/game/<id>` while the server sends `room`
messages and before the deal. It lists every seat: a player as "In" (or "Away"
in a live game), "Invited", a bot with its level, or "Free seat".

The one who made the game has:

- **Remove** for a player or bot and **Take back** for an invite;
- **Add <name>** with a level, while a seat is free. The bots are named Milo,
  Luna, Otto, Pip and Fern (`nextBotName` of `@milestones/protocol`);
- **Share the link**;
- **Start**, from 2 seated players or bots. While somebody is still invited it
  asks "Start without waiting for Ben and Mia?" first. The question closes when
  nobody is invited anymore;
- **Cancel**, which asks first and ends the game.

The others read "Ana starts the game" and have **Leave**. A player who is
removed, or cannot sit, reads why and has **Home**. The game also starts by
itself when every seat is taken.

The link of **Share the link** adds `from=<name>` and one `with=<name>` for each
other person to the [game link](finding.md#game-links). The page before the game
then says "Ana invites you to play with Ben and Mia". The router keeps at most 5
names of 20 characters; they are only shown.

## How a group is named

`src/data/groupNames.ts`:

- An invite says "Ana invites you to play with Ben and Mia".
- Home and Games name an open or finished group "Ben and Mia" or "Ben, Mia and
  2 more". A bot of a running game is marked "(bot)".
- While the game runs they add "Your turn" or "Mia's turn" where the screen
  does not say it already. While a bot is on turn there is none.

## After the game

The result of a group has **Play again**: the first one opens a new waiting
room with the same settings, where everybody of the last game has a kept seat.
**Stats** counts the groups in a line of their own, "With 3 or more players: 8
games · 3 wins". **Find an opponent** stays for two.
