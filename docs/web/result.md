# Milestones web app: the result

## Result

`src/screens/ResultScreen.tsx`, the design of `docs/design/Result.dc.html`:
its `ResultView` reads `view()` and `result()` from a client: the scene's
client on `#/result`, the current game's client on the table. A scene without
a result shows "No finished game". The screen shows the headline ("You win!"
or "<opponent> wins"), the mode line with the hand count and the minutes, one
row per player — the avatar with the initials, the milestone count ("10 of 10
milestones") and the total penalty points — the rating before and after the
game ("1602 → 1616") with the change and its sign ("+14") when the result has a
rating, the KPI tiles of the result and the shuffle check line. Below the
player rows, **Add friend** (see [Friends](friends.md#friends)) and **Block <name>** (see [Block](finding.md#block)). Two ways out: **Home** opens
Home, and **Rematch <first name>** only asks — the game restarts when both
players accept, so the button turns into "Waiting for <opponent>…". A
[group](groups.md#after-the-game) has **Play again** instead.

A game that ended because a player did not respond says so below the headline,
with the strike, in the words of Games (see [Account screens](account.md#account-screens)).

While you wait, the screen says "<name> sees your request when they open
Milestones". After a decline it says "<name> does not want a rematch now". When
the request ends after 10 minutes, the server clears the vote and **Rematch** is
free again.

On the game route the result is unrated: no rating, and the four KPI tiles of
[createServerGameClient](data.md#createservergameclient). **Rematch** sends the
request to the server and is disabled while you are not connected.

The shuffle check (`src/data/shuffle.ts`) hashes the revealed seed with Web
Crypto in the browser and compares it with the `seedHash` of the deal. While it
runs the line says "Checking the shuffle…", then "Fair shuffle: checked" with a
green shield, or the warning "The shuffle check failed. The cards may have been
changed during the game.", or "The shuffle could not be checked" (no hash is
kept, or the page has no `crypto.subtle`, which needs a secure context).
**What is this?** says: "The order of the cards was fixed before the first card
was dealt. Milestones gave your device a fingerprint of it at the start and the
key to it at the end." When no hash is kept, the second sentence is "Milestones
gave your device the key to it at the end, but this device does not have the
fingerprint from the start." After the check a third sentence gives the result:
"They match, so the order was not changed during the game.", "They do not match,
so the order may have been changed during the game.", or "They could not be
compared, so the order was not checked." Below, smaller, are the hash as "Fingerprint at the
start" and the seed as "Key at the end". The check says nothing about how the
deck follows from the seed.

On the fake scenes, the six KPI tiles (Avg turn, Hands won, Hits, Blocks played,
Wilds used, Milestones), the rating before and after, the player avatars and the
shuffle seed are fake sample values in the seam, in the shape the real data
has. The seed comes with its real hash, so the check passes.

## Blind Dozen

[Blind Dozen](dozen.md) uses the same screen, without milestones and rating.
The rows are listed by place, fewest points first, also in a game of two. A race
shows its points too. The table **Points per hand** shows each hand. The tiles
are Avg turn (not in an Anytime game), Best hand (the fewest points of a hand),
Columns (the columns that you cleared) and Hands closed. A player who left a
group, and a game without a scored hand, have no Best hand. The counts come from
`gameOver.columns` and `gameOver.handsClosed`. The rematch, **Add friend** and
the shuffle check are as in the other modes.

The **Stats** tab has a block for Blind Dozen once you played a game of it, and
**Games** names it like each other game.

## Pile-up

[Pile-up](pileup.md) uses the same screen. It has no milestones, trail or hits.
A player row shows the points won, and a group is listed by place. The table
**Points per hand** shows each hand. The tiles are Avg turn (not in an Anytime
game), Hands won, Points and Best hand. A race has no points: no points in the
rows, no table, and only Avg turn and Hands won. The rematch, **Add friend** and
the shuffle check are as in the other modes.

The **Stats** tab has a line of its own for Pile-up, below the three modes, once
you played a Pile-up game.

## Step-up

[Step-up](stepup.md) uses the same screen, without milestones, rating and the
table **Points per hand**. A game has one hand, so the mode line has no hand
count. The rows are listed by place, the fewest cards left in the own pile
first, also in a game of two. Each row shows the cards left and how many of the
own pile were played ("12 of 20 own-pile cards played"). A player who left a
group has neither. A line below the mode says when nobody could play any more
and the fewest cards left won.

The tiles are Avg turn, Cards played (on the building piles), Longest turn (the
longest time of one of your turns) and Own pile (the cards left). An Anytime game
has no Avg turn and no Longest turn. The count of the cards comes from
`gameOver.cardsPlayed`. The rematch, **Add friend**, the shuffle check and the
end by a timeout are as in the other modes.

The **Stats** tab has a block for Step-up once you played a game of it, and
**Games** names it like each other game.
