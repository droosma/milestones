# Milestones web app: invites, relaxed games and friends

## Invites

A player invites a friend to a game without a link (see [server.md](../server.md),
_Game invites_).

**Sending.** **Play with friends** on Home always opens
`src/screens/FriendChoice.tsx` for the selected mode: the choice of the pace,
then the friends by name, each with a check and, while nobody is checked,
**Invite**; after a check one button invites the checked ones (see [Groups](groups.md) for more than one), and **Share a link**
for everybody else. Without friends it says "No friends yet. Share a link, or invite
a friend on the Friends page", with **Friends page**. When the friends did not
load it says so; the choice and the link still work. On Friends, **Invite** opens
the [invite sheet](#invite-sheet). `src/data/useInvite.ts` sends the invite and opens
the waiting page. When none goes out, the screen says why: 5 open games, a
friendship that ended, or an open invite of that friend. While the invite or the
game for the link is on its way, the sheet cannot be closed. An invite that goes
out after the player left the screen is remembered too.

**Pace.** Both places have the choice of `src/screens/PaceChoice.tsx`:
**Live**, "You are both here. 60 seconds per turn.", or **Anytime**, "Play when
it suits you. Up to 3 days per turn.", a [relaxed game](#relaxed-games).
`src/data/pace.ts` remembers the last choice on the device; with blocked storage
it holds until a reload, and the first choice is **Live**. Both work by invite
and by link. The two names are `PACE_TEXT` of `@milestones/protocol`, which the
notifications use too.

**The Anytime tag.** `src/screens/GameName.tsx` names a game: the mode, " · Race"
for a race, and for a relaxed game between two players " · " and the tag, a
calendar mark with "Anytime" in `--color-anytime`, such as
"Express · Race · Anytime". Invites, the waiting page, Home, Games, the
table and its menu, the result and the rematch use it. A live game and a game
against the bot have no tag.

**Waiting.** The waiting page says "Waiting for <name>.", "<name> sees your
invite in Milestones.", the time left and **Cancel**, and shows no link. A No
reads "<name> cannot play now" and the end of the time "<name> did not answer",
both with **Invite <name> again** and **Home**. The server does not say whom a
game waits for, so `src/data/invite.ts` remembers the sent invites in
`localStorage`. In another browser the game shows the waiting screen with the
link, which nobody but the friend can use.

**Receiving.** An invite shows first in the region of the
[rematch requests](#rematch-requests) on Home, Games and Stats, alone in that
region on Friends, on the waiting page of another game and on the result of a
game on the server: "<name> invites
you", the mode, **Play** and **No thanks**. **Play** opens the game, whose page
takes the seat. With 5 open games it says so and keeps the invite. On the table
of a running game an invite is one line above the header, "<name> invites you ·
<mode>", with the tag for an Anytime invite (for example "Ana invites you ·
Flip · Anytime"), without
buttons.

### Invite sheet

`src/screens/InviteSheet.tsx` has the choice of the pace, and the choice of the
game, the version and the switches of Home
(`src/screens/GamePicker.tsx`, see [finding.md](finding.md)). It starts with what
was chosen last, on Home or in this sheet. Its title names the friend and the
choice in full, such as "Invite Ben to Milestones · Express · Race". **Send
invite** sends it, **Cancel** closes the sheet.

## Relaxed games

A relaxed game with a friend is an open game with the pace `relaxed` that is not
against the bot. `src/data/relaxed.ts` splits and sorts them, formats the time
left and writes the line of last moves.

- **By link.** The waiting page of a link names the game, for example
  "Express · Anytime", says "The link works for 7 days. You can leave, your game
  waits here." and has **Cancel** and **Home**. The waiting page of a live link
  has the same **Cancel**, once the server gave the player a seat.
- **Stop a link.** **Cancel** on the waiting page of a link, and **Stop** under
  the row of a waiting link on Games, live or relaxed (`waits` of the open game),
  ask once: "Stop this game? The link no longer works." **Stop game** ends the
  game and frees its place; whoever opens the link then reads "This game is
  over". Both are `src/screens/EndGameButton.tsx`, which **Cancel** of an invite
  also uses, without the question, on the waiting page and under its row on
  Games.

- **Home** has a banner "Your turn against <name>" for each one that waits for
  you, first the one with the least time left, which waits longest. The banner
  names the game below, with the tag. Below **Play with friends** and **Play the
  bot**, "Anytime games: 2 wait for you" counts them and opens Games.
- **Games** lists them under **Your turn** and **Waiting**, each with the mode,
  the Anytime tag and the time left: whole days, hours on the last day, "Less than 1 hour left" or "Time is
  over". For an invite that is not accepted it is the time of the invite.
- **Waiting page.** It adds the game with its tag, the days left and **Home**.
- **Table.** `joined.relaxed` gives the view `relaxed`. The calm mark replaces
  the turn ring: "Your turn" or "<name>'s turn" with the time left, and no
  seconds. A disconnected opponent is not named. The header reads for
  example "Express · Anytime · Hand 1". The game menu shows the tag above "You
  can leave, your game waits here." and has **Home**.
- **After your turn** the step line says "<name> can play now. You can leave,
  your game waits here", and **Next: your turn against <name>** opens the next
  game that waits for you, when there is one.
- **Coming back**, a line says what the opponent did, from `lastMoves` of the
  first `state`: "Ben drew from the pile, laid down and discarded teal 7." Only
  a card that is still on top of the discard pile is named. The line goes when
  you end your turn or the opponent moves. The end of a hand shows its sheet.
- **Overdue.** Once the 3 days of the opponent are over, **End game** asks the
  same question as in a live game.
- **Result.** It has no **Avg turn** and no minutes, and says "Rematch: Express
  · Anytime". A rematch request and a ready rematch have the tag too.

## Rematch requests

A player who left a finished game answers a rematch request on Home, Games or
Stats. `src/screens/RematchRequests.tsx` shows the requests at the top of each,
from the `rematches` of that screen's `useMyGames()`, in a `role="status"`
region:

- "<name> wants a rematch", the mode, **Play** and **No thanks**. **Play**
  accepts and opens the new game. **No thanks** declines and removes the
  request. When the server starts no game, the screen says why.
- "<name> is ready for the rematch", the mode and **Play**, when the other
  player accepted while you were on another screen. Home then leaves that game
  out of its banner.

The server does not mark an open game as a rematch, so `src/data/rematch.ts`
keeps in `localStorage`, per player, the finished games you asked a rematch of
(for 20 minutes) and the games you saw dealt. An open game is ready when you did
not see it and it has the mode and opponent of a game you asked for, opened
after that game ended. Signing out clears this. It works in the browser that
asked.

`createFakeStatsClient()` serves one request, so `npm run dev:fake` shows it.

## Friends

A player adds the opponent of a game as a friend. `src/screens/AddFriend.tsx`
is on the result of a game on the server and on each finished game in My games:
**Add friend**, then "Request sent", or "Friends" when you are friends already.
What the two are comes from the `friend` of the finished game in
`useMyGames()`; of a player of a group, from `friendStatus` of the stats client.
An opponent without an account has no button. When nothing was
sent, a line says why: a failure, a limit ("You already have 100 friends",
"<name> already has 100 open requests") or a deleted account.

A request that waits for you shows on Home, Games and Stats, in the region of
the [rematch requests](#rematch-requests) and below them: "<name> wants to be
friends", **Accept** and **No thanks**. At a limit the request stays, and the
screen says who is at it.

`src/screens/FriendsScreen.tsx`, the Friends tab, lists the friends, who is
[online](#who-is-online) first and then by name.
**Invite** opens the [invite sheet](#invite-sheet).
**Remove friend** asks once: **Remove** ends the friendship, **Keep** does not.
Without friends it says "Add a friend after a game: tap Add friend on the
result."

**Friend links.** Above the list, also when it is empty, `InviteFriend.tsx` has
**Invite a friend**: each tap makes a new link, opens the share sheet with "Be my
friend on Milestones" and the link `#/friend/<code>`, or copies the link where
there is none, and a line says what happened. With 5 links that work it asks to
stop one first.

**Your links** below it has one row per working link, newest first, and is absent
without one: the name (or "Link of 24 December"), the time left and how many
friends joined. The **⋯** menu of a row has **Share** or **Copy**, **Rename**,
**7 more days** and **Stop**, which asks once. **Stop all links** shows with two
or more. `src/data/useFriendLinks.ts` loads the list, also every 30 seconds while
the page is visible, and drops a link when it ends.

`src/data/friendLink.ts` keeps the codes in `localStorage`, per player and by
link id. A device without the code says "Made on another device" and cannot
share the link. A code that an earlier version kept is matched to its link
through `POST /api/me/friend-links/own`.

`FriendLinkScreen.tsx` is the page behind the link: "<name> wants to be
friends", **Accept** (which leads to Friends) and **No thanks** (which leads to
Home and tells nobody). A link that is over or stopped, the own link, a
friendship that exists and a full list each have their own line. A signed-out
player signs in first and comes back to it: the route waits in `sessionStorage`,
so that the code is not in the address of the sign-in.

A session that ended shows the sign-in screen. `createFakeStatsClient()` serves
one request and two friends.

## Who is online

Friends and the choice of **Play with friends** mark a friend with a green dot and
"Online" or a gold dot and "In a game" (`src/ui/PresenceMark.tsx`), else with
nothing. `useFriends()` loads the friends again every 30 seconds
(`FRIENDS_REFRESH_MS`) while the page is visible and at once when it becomes
visible; a failed load keeps the list without the marks.

The other way round, `games()` of the stats client adds the header
`X-Milestones-Visible` while the page is visible, so Home, Games, Stats, Friends
and a game on the server give a sign of life (see
[server.md](../server.md#who-is-online)). Stats has the switch "Show friends when I
am online", which `setShowOnline` of the player client stores on the server.
