# Milestones web app: account screens

## Account screens

The screens around the account: Profile (`#/profile`), Friends (`#/friends`,
see [Friends](friends.md#friends)), Buddies (`#/buddies`), the Challenge sheet (`#/buddies?challenge=<id>`) and My
games (`#/games`). They move with `navigate` from `src/router.ts`. Profile and
My games show the real numbers and games of the [Stats client](data.md#stats-client). The rest comes
from the fake account client of `src/data/account.ts`, with the sample data of
`docs/design/` (see [Account data](data.md#account-data)), and is hidden without previews (see [Hidden
screens](running.md#hidden-screens)).

On the fake data every action is local only: the screens keep what the player
picks in their own state, nothing reaches a server, and the fake client serves
the same data on every call. **Change name**, **Sign out** and **Delete
account** on Profile reach the server.

### Profile

`src/screens/ProfileScreen.tsx`, the design of `docs/design/Profile.dc.html`,
the screen the Stats tab opens:

- The header: the name of the signed-in player (`usePlayer()`), the avatar with
  its initials in the avatar color of `account.me()`, and, once the stats load,
  the games played and the month the account was created ("12 games · since
  March").
- **Change name** opens `NameSheet`, which can be cancelled here. **Sign out**
  ends the session and shows the sign-in screen; when it fails, the screen says
  so.
- **Delete account**, above the **Privacy** link. See [Deleting the account](sign-in.md#deleting-the-account).
- Above it, where the browser can install the app, **Install on this phone** or
  the line for an iPhone. See [Install on a phone](install.md#install-on-a-phone).

The numbers come from `useStats()`. While they load, the screen says so; when
they fail, **Try again** loads them again. A player without a finished game reads
"Play your first game to see your stats." Otherwise the screen shows:

- One block per played game, with its name, games, wins and win rate over all
  its versions. A game with more than one version has one line per version below
  them, with wins, losses and games. A game with one version has only the block.
  A game never played is not shown.
- In the block of Milestones, the numbers that only Milestones has: milestones
  per hand, average penalty per hand, hits per game, and blocks played and
  received.
- **Finishing games**: **Strikes**, the games that ended because you did not
  respond, and reconnects of drops. Only you see them.
- The stats list: median turn time, win rate starting first and second, and the
  longest win streak.

The screen makes the sums of a game from `modes` of `GET /api/me/stats`.

The definition of each number is in _Game summary_ of [server.md](../server.md).

### Buddies

`src/screens/BuddiesScreen.tsx`, the design of `docs/design/Buddies.dc.html`:
the title with Add, the invite panel, the pending buddy requests and the
buddy list.

- **Share link** in the invite panel, and **Add** in the header, call
  `shareInvite(code, navigator)`: the Web Share API when the browser has one,
  the clipboard otherwise. A status line reports the outcome — shared, copied,
  or not shared when the share sheet is dismissed.
- The invite link is `<origin>/#/buddies?join=<code>`, the code from
  `account.inviteCode()`. It is a placeholder: the router does not read
  `join` yet, so a receiver lands on Buddies without the code becoming a
  buddy request. Joining by link or friend code is the accounts goal
  (DESIGN.md section 7).
- Each pending request from `account.buddyRequests()` shows **Accept** and
  **Decline**. Accept moves the player into the list with an online presence,
  Decline hides the request; both live in the screen's state only, and the
  fake client keeps asking the same request until the account client serves
  them.
- Each buddy from `account.buddies()` shows the avatar, the presence dot
  (online, in a game or offline, each with an accessible label), the status
  line with the record against you, and **Challenge**, which opens
  `#/buddies?challenge=<id>`: the list stays visible and the Challenge sheet
  shows over it, dimmed.

### Challenge sheet

`src/screens/ChallengeSheet.tsx`, the design of `docs/design/Challenge.dc.html`.
A modal dialog over the dimmed Buddies list, labelled by its title: focus
moves into the sheet when it opens, Escape and the close button return to
`#/buddies`, and Tab wraps inside the sheet. An unknown buddy id navigates
back to the plain list.

- The header names the buddy of `account.buddies()` with its presence line.
- The mode picker lists the three modes of `MODE_ORDER`; the pace picker
  offers **Live** and **Anytime**; Anytime adds the time-per-turn picker (8, 24 or
  72 hours) with the quiet-hours note. The sheet opens on the design
  defaults: Flip, Anytime and 24 h (DESIGN.md sections 6 and 7).
- The send button names the choice with `challengeSummary(mode, pace, hours)`:
  `Live <Mode>` for a live game, `Anytime <Mode> · <hours> h` for an Anytime one.
- Sending is local only: the sheet shows "Challenge sent" and closes back to
  the list after a beat, but nothing is delivered. The `onSend` prop lets a
  parent keep the picked values; delivering the challenge through the account
  layer is a later goal (DESIGN.md section 7).
- The unrated line states that buddy games do not change the rating
  (DESIGN.md section 7).

### My games

`src/screens/GamesScreen.tsx`, the design of `docs/design/Games.dc.html`: the
title, the games of `useMyGames()`, under the
[rematch requests](friends.md#rematch-requests). While they load
it says "Loading your games…", and on a failure "Your games did not load." with
**Try again**, which loads them again.

- **Your turn** and **Waiting** list the [relaxed games](friends.md#relaxed-games).
- **Open** lists the other open games with the opponent ("Waiting for a friend"
  without a name) and the mode. A tap opens `#/game/<gameId>`. A game that
  waits for a second player has **Stop** or **Cancel** under its row (see
  [Relaxed games](friends.md#relaxed-games)).
- **Finished** lists won or lost against, the mode, how the game ended when not
  normally and when (`formatEndedAt`): "resigned", or for a strike (`strikeText`)
  "<opponent> did not respond. <opponent> gets a strike." or "You did not
  respond in time. You get a strike.".
  An opponent without an account is "Deleted player".
- Without any open or finished game it says "No games yet", with **Play**, which
  opens Home.

### Tab bar routes

`src/App.tsx` holds `TAB_ROUTES`, the route each tab of the bottom tab bar
opens:

| Tab     | Route       | Screen   |
| ------- | ----------- | -------- |
| Play    | `#/`        | Home     |
| Games   | `#/games`   | My games |
| Friends | `#/friends` | Friends  |
| Stats   | `#/profile` | Profile  |

`SCREEN_TABS` maps each screen to its tab, so the bar highlights the tab of
the current screen and a deep link highlights its tab too; every other screen
highlights Play. The Buddies preview highlights
Friends. The table route shows no tab bar.
