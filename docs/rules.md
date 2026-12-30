# Milestones: the rules

These are the rules every mode shares, plus the card and meld rules of each
deck. `DESIGN.md` section 3 is the source of truth for the design; this page
describes what the engine implements.

## Game modes

Three modes at launch: **Standard**, **Express** and **Flip**. A mode is a
game profile: its deck, its hand size and its milestone list. The profiles
live in `packages/engine/src/profiles.ts`; a mode is data, not code, so
adding a fourth mode means adding a profile.

### Standard

Classic deck (108 cards), 10-card hand. Ten milestones, in order:

1. 2 sets of 3
2. 1 set of 3 + 1 run of 4
3. 1 set of 4 + 1 run of 4
4. 1 run of 7
5. 1 run of 8
6. 1 run of 9
7. 2 sets of 4
8. 7 cards of one color
9. 1 set of 5 + 1 set of 2
10. 1 set of 5 + 1 set of 3

### Express

Express deck (54 cards), 5-card hand. Ten milestones, in order:

1. 4 odd
2. 2 sets of 2
3. 4 even
4. 1 run of 2 pairs
5. 1 set of 3
6. 1 run of 4
7. 1 color run of 3
8. 1 odd run of 4
9. 1 even run of 4
10. 4 of one color

### Flip

Flip deck (104 double-sided cards), 10-card hand. Ten milestones, in order:

1. 2 color runs of 2
2. 1 color run of 2 + 1 set of 2
3. 1 color run of 2 + 1 set of 3
4. 1 color run of 3 + 1 set of 2
5. 1 color run of 4 + 1 set of 2
6. 2 color runs of 3
7. 1 color run of 3 + 1 set of 3
8. 1 color run of 5 + 1 set of 2
9. 1 color run of 2 + 1 set of 4
10. 1 color run of 3 + 2 sets of 2

Express is for 2 or 3 players, Standard and Flip for 2 to 6. The rules below
are those of two players; [Three and more players](#three-and-more-players)
says what differs for a group.

## Cards

Each mode uses its own deck. Every card has a color — `amber`, `teal`,
`violet` or `coral` — and every color also has its own shape, so color is
never the only cue.

### Classic deck (Standard): 108 cards

| Card                 | Count | Notes                                   |
| -------------------- | ----- | --------------------------------------- |
| Number cards 1 to 12 | 96    | Two copies of each number in each color |
| Wild                 | 8     | Any number and any color                |
| Block                | 4     | Makes the opponent lose their next turn |

### Express deck: 54 cards

| Card                 | Count | Notes                                   |
| -------------------- | ----- | --------------------------------------- |
| Number cards 1 to 12 | 48    | One of each number in each color        |
| Wild                 | 3     | Any number and any color                |
| Block                | 3     | Makes the opponent lose their next turn |

### Flip deck: 104 double-sided cards

Every card has a **color side** and a **wild side**. A hand starts with the
color side in play.

| Side       | Cards           | Notes                                                                    |
| ---------- | --------------- | ------------------------------------------------------------------------ |
| Color side | 96 number cards | Two copies of each number in each color                                  |
| Color side | 8 Stars         | Two per color. Any number; the color is fixed                            |
| Wild side  | 96 number cards | Eight copies of each number. The number is fixed; the player picks color |
| Wild side  | 8 Stars         | Any number and any color                                                 |

- **Flip marks**: on the color side, one copy each of amber 1, 5, 9; teal 2,
  6, 10; violet 3, 7, 11; coral 4, 8, 12 (12 cards). On the wild side, one
  copy of each number 1 to 12, and one Star (13 cards).
- The color face printed on the back of each wild face is a fixed pairing,
  decided once and stored as data. It never changes.
- There are no Blocks in the Flip deck.

## Melds

A meld is a group of cards laid down together. The kinds are:

| Meld                   | Rule                                                         | Modes             |
| ---------------------- | ------------------------------------------------------------ | ----------------- |
| Set                    | Cards of the same number, any colors                         | All               |
| Run                    | Consecutive numbers, any colors                              | Standard, Express |
| Color run              | Consecutive numbers, all the same color                      | Express, Flip     |
| Color group            | All the same color, any numbers                              | Standard, Express |
| Odd group / Even group | All odd (or all even) numbers, any colors, repeats allowed   | Express           |
| Odd run / Even run     | Consecutive odd (or even) numbers, such as 1, 3, 5, 7        | Express           |
| Run of pairs           | Two cards of each of consecutive numbers, such as 6, 6, 7, 7 | Express           |

Shared rules:

- Runs go up to 12 and do not wrap from 12 back to 1.
- A meld needs at least one card with a printed number. Wilds and Stars fill
  the rest. A Wild or Star takes on a fixed number — and a fixed color, where
  the meld needs one — when it is laid down, and keeps it until the hand ends.
- A Block can never be part of a meld.
- Flip: a color run made only of wild-side cards has no color yet. The first
  color-side card added to it fixes its color.

## Adding to melds

Once your own milestone is down, you may add cards to any meld already on the
table — yours or your opponent's — if the card fits that meld.

- **Sets, color groups, odd and even groups**: a Wild fits any of them. A
  number card fits when its value or color matches: the same number for a
  set, the same color for a color group, the right parity for an odd or even
  group.
- **Runs**: a number card fits the next number below the lowest number or the
  next number above the highest number of the run — two apart for an odd or
  even run, one apart otherwise. A Wild fits on either end. The run never
  grows past 12 or below 1.
- **Where a Wild goes in a run**: when your cards allow more than one run, you
  choose it as you lay them down — 6, 7 and a Wild can be 5, 6, 7 or 6, 7, 8.
  The Wild keeps that number.
- **Run of pairs**: takes a card of a number that is already in it, any number
  of times — a third 10 joins 9, 9, 10, 10. A Wild always fits, as a card of
  one of those numbers. A single card of the next number below or above does
  not fit: that number joins only as a pair, two cards at once: two cards of
  that number, or one of them and a Wild. So 11, 11 joins 9, 9, 10, 10. The
  run never grows past 12 or below 1. Adding a pair counts as one hit, and
  with your last two cards it ends the hand. A run that already holds a single card at an end,
  from the earlier rule, stays valid and that number counts as in the run.
- A color run keeps one color: the added card's color must be free (a Wild) or
  equal to the run's color. A color group or color run that has no color yet
  takes the color of the first card added to it.
- A Block can never be added to a meld.

## Setup

Each hand is dealt from the mode's deck:

- Each player gets the profile's hand size.
- The next card starts the discard pile; the rest form the draw pile.
- One player starts the hand. If the first card of the discard pile is a
  Block, the starter loses their first turn instead (see _Block card_).

## Your turn

A turn has three steps: draw, play, discard.

1. **Draw** one card, from the draw pile or from the top of the discard pile.
   A Wild may be taken from the discard pile; a Block may not.
   - If the draw pile is empty, shuffle the discard pile — except its top
     card — into a new draw pile. This happens at most once per hand.
   - If the draw pile runs out a second time in the same hand, or the
     discard pile holds at most that top card, the hand ends and nobody
     went out.
2. **Play** (optional): lay down your milestone (see _Laying down_), then hit
   melds on the table (see _Adding to melds_).
3. **Discard** one card from your hand onto the discard pile. The turn passes
   to the other player, unless you discarded a Block (see _Block card_) or
   your last card (see _Going out_).

## Laying down

You may lay down your current milestone once per hand, in the play step of
your turn. You must hold every card of it:

- Lay one group of cards per requirement of the milestone. "2 sets of 3" is
  two groups of three cards; "1 run of 7" is one group of seven.
- Each group is checked against its requirement, as in _Melds_. Every card is
  used once.
- The cards leave your hand and stay on the table as melds.
- Laying down does not end your turn: you still discard.
- If the lay down leaves you no cards, you go out (see _Going out_).
- Once your milestone is down, you may hit (see _Adding to melds_).

Until you discard, you may change what you laid down in this turn, or take it
all back. The cards you added to any meld since the lay down come back to your
hand, also from your opponent's melds. A change lays the new groups down at
once, and may go out. After a discard, also of a Block that gives you another
turn, and after the hand ended, nothing can be changed. Changing or taking back
adds no time to your turn.

## Block card

The Classic and Express decks carry Blocks; the Flip deck has none. A Block is
never part of a meld.

- Discard a Block and the opponent loses their next turn. With two players
  this means you take another turn straight away.
- A Block may not be taken from the discard pile.
- If the first card of the discard pile is a Block, the starting player loses
  their first turn.
- If the Block is the last card of your hand, you go out instead and no turn
  is lost.

## Going out

The hand ends when a player has no cards left:

- after discarding their last card,
- after hitting with their last card, or
- after laying down their last cards.

The hand is over: no further action is accepted, for either player. A hand can
also end when neither pile can supply a draw, or when the draw pile runs out a
second time in the hand (see _Your turn_); then nobody went out.

## End of a hand

When a hand ends — a player went out, the draw pile ran out for the second time
in the hand (a hand reshuffles at most once), or neither pile can supply a draw
— the hand is scored (see _Scoring_) and the players advance: a player who laid
down their milestone this hand moves to the next one; a player who did not
repeats it. The game ends when a player completes the final milestone (see _Winning_).
Otherwise the next hand is dealt: the other player starts, and the hands,
melds and piles are dealt fresh. The milestone and penalty totals carry over;
the side in play resets to the color side.

## Scoring

When a hand ends, each player scores the penalty points of the cards left in
hand, on the side in play (see _Flip_). Numbers 1–9 score `low`, numbers 10–12
score `high`, a Wild or Star scores `wild` and a Block scores `block`. The
points are added to the player's penalty total. The player who went out has an
empty hand and scores 0.

The scoring table is part of the mode's profile:

| Mode     | Numbers 1–9 | Numbers 10–12 | Wild or Star | Block |
| -------- | ----------- | ------------- | ------------ | ----- |
| Standard | 5           | 10            | 25           | 15    |
| Express  | 5           | 10            | 25           | 15    |
| Flip     | 5           | 10            | 20           | 0     |

The Flip deck has no Blocks, so its Block score never applies.

After a hand the game shows how the points of each player are made up: how many
cards of each kind were left, never which cards. The values of the mode can be
looked up at any time from the table menu. A race has no points, so it shows
neither.

## Winning

The game ends when a player completes the final milestone:

- One player completes the final milestone this hand: that player wins.
- Both players complete it in the same hand: the player with the lower penalty
  total wins.
- The penalty totals are equal too: the players play a sudden-death hand. Both
  are set back to the final milestone and a new hand is dealt. In a
  sudden-death hand the player who went out wins; when the hand ends with
  nobody going out, another sudden-death hand is dealt.

A win ends the game at once: no further hand is dealt and no further action is
accepted, for either player.

## Three and more players

The seats play in a fixed order. The first starter is drawn by lot, then the
next seat starts each hand. Cards can be added to the groups of every player.
All other rules hold, except:

- **Block**: whoever discards it chooses who loses their next turn. A player who
  is blocked already cannot be chosen again before that turn has passed. When
  nobody can be chosen, the Block is a plain discard. A Block as the first card
  of the discard pile makes the starter lose the first turn.
- **Draw pile**: the discard pile is shuffled into a new draw pile at most once
  per hand for each player but one: with four players, three times.
- **End of a hand**: the hand ends for all when somebody has no cards left.
  Everybody who laid down goes on, everybody scores the cards left in hand.
- **Winning**: when more than one player completes the last milestone in the same
  hand, the lowest total wins. With equal lowest totals only those players play a
  deciding hand; the others are out of it.
- **Race**: a hand ends when everybody has laid down, or when somebody has no
  cards left. The first to lay down the final milestone wins at once.
- **Leaving**: a player who resigns, or whom the others go on without after
  their turn time is over, is out: a loss. The cards of their hand go to the
  bottom of the draw pile, their melds stay on the table until the hand ends, and
  the game goes on with the next player. When one player is left, that one wins.

A player sees of every opponent the melds, the number of cards, the milestone,
whether they are blocked and whether they are out, and in Flip the other side of
their hand.

## Race

A game of any mode can be a **race**: the first through all milestones wins, and
the cards are not counted. All rules above hold, except:

- Nobody scores penalty points; both stay at 0.
- A hand ends as soon as both players have laid down, with the second lay down.
  There is no discard after it. It also ends when a player goes out or the draw
  pile runs out, as in other games. A player who laid down advances.
- The player who lays down the final milestone wins at once. There is no tie and
  no sudden-death hand.
- A lay down that ends the hand or the game cannot be changed or taken back.

## Flip

The Flip deck is double-sided, so a Flip game tracks the **side in play** —
the color side or the wild side. Hands and the top of the discard pile are
read through the side in play.

Discarding a card that shows a **flip mark** on the side in play switches the
side in play. The new side stays in play until another flip-marked card is
discarded.

What turns over:

- The discard pile: it is turned over, so the card just played ends up at the
  bottom.
- The draw pile: it is turned over as well.
- Both hands: from now on each hand is seen through the new side.

What stays:

- The melds on the table keep the side they were laid with; they never turn
  over, and the faces they were laid with stay face up.
- A new hand always starts with the color side in play.

No flip happens when:

- the flip-marked card is the card that starts the discard pile — it is dealt,
  not discarded;
- the flip-marked card is the last card of the hand — going out ends the hand
  before the flip, and the next hand starts on the color side.

## What each player sees

The server is the authority: it shows each player their own view of the game,
and nothing else. A player sees:

- their own hand, read through the side in play;
- the melds on the table, each card showing the face it was laid with;
- the top card of the discard pile, and the sizes of the draw and discard
  piles;
- the opponent's hand size, milestone, melds and penalty total.

The order of the draw pile, the rest of the discard pile, the card drawn this
turn and the opponent's cards stay hidden — of the opponent's hand only the
size is public.

In Flip, a player also sees the other side of the opponent's hand and the
other side of the top card of the draw pile. A player never sees the other
side of their own hand: their hand is read through the side in play only, and
the other side of a laid meld card stays face down.

## Pile-up

Pile-up (`pileup`) has its own deck and rules; the sections above do not apply
to it. The goal of a hand is to get rid of all cards.

**Cards** (108): in each of the four colors one 0, two each of 1 to 9, two
**Block**, two **Turn** and two **+2**; without a color 4 **Wild** and 4 **Wild
+4**.

**Setup**: 2 to 6 players get 7 cards each. The next card opens the pile. A Wild
+4 goes back into the draw pile. After a Wild the first player may play any
card. A Block makes the starter lose the turn. A Turn turns the direction, and
the seat before the starter begins; of two, the other one begins. A +2 gives the
starter a penalty of 2.

**Your turn** (60 seconds): play one card that has the color in play, or the
same number or kind as the top card, or a Wild, and then choose the color. You
may play a Wild +4 only when you hold no card of the color in play. Or draw one
card. A drawn card that fits may be played at once or kept; no other card may be
played after a draw.

- **Block**: the next player loses the turn.
- **Turn**: the direction of play turns. With two players it works as a Block.
- **+2 and Wild +4**: the next player draws that many cards and loses the turn.

**Passing on**: unless the game is made without it, you can answer a +2 with a
+2 of any color or with a Wild +4, and a Wild +4 with a Wild +4. The numbers add
up. Who does not add a card draws the whole sum and loses the turn.

**Last card**: call it when you play down to one card. If you forget, the other
players can catch you until the next move, and you draw 4 cards. You can still
call before somebody catches you.

**End of a hand**: a player without cards wins the hand. After a last +2 or Wild
+4 the next player first draws the whole penalty. The winner scores the cards of
the others: numbers count their value, Block, Turn and +2 count 20, Wild and
Wild +4 count 50. The first with 500 points wins the game. A **race** is one
hand without points.

**Empty draw pile**: the pile under its top card is shuffled into a new draw
pile. When nobody can draw or play, the hand ends without points.

**Leaving**: with two players the other one wins. In a group your cards go to
the bottom of the draw pile, a penalty that you faced goes away, and the last
player left wins.

## Blind Dozen

Blind Dozen (`dozen`) has its own deck and rules; the sections above do not
apply to it. The lowest total wins.

**Cards** (144): four of -2, ten of -1 and ten each of 0 to 12. The color marks
a band and has no rule: teal up to 0, amber 1 to 4, violet 5 to 8, coral 9
to 12.

**Setup**: 2 to 6 players get 12 cards each, face down, in 3 rows of 4 columns.
You do not know your own cards. Two cards of each player, in two different
columns, are turned up by chance. One card opens the discard pile. In the first
hand the player with the highest sum of these two starts, with a tie by lot.
Later hands are started by who closed the last one.

**Your turn** (60 seconds): do one of these.

- Take the top card of the discard pile and swap it with one of your cards, face
  up or down.
- Draw a card from the draw pile and look at it. Then swap it with one of your
  cards, or discard it and turn up one of your face-down cards.

The card that you swap out goes face up on the discard pile. You cannot put a
drawn card back.

**Columns**: three equal numbers face up in one column leave at once and count
nothing. They go under the top card of the discard pile.

**Closing**: you close the hand when all your cards are face up or gone. Every
other player gets one more turn. Then all cards are turned up, equal columns
leave, and each player scores the sum of the cards that are left. If you closed,
do not have fewer points than every other player and have more than 0, your
points of this hand are doubled.

**Winning**: after a hand in which somebody reaches 100 points or more, the
fewest points win. With a tie for the fewest, another hand is dealt, until one
player is alone. Everybody still in the game plays it, and the points add up. A
**race** is one hand; a tie is played on in the same way.

**Empty draw pile**: the discard pile under its top card is shuffled into a new
draw pile.

**Leaving**: with two players the other one wins. In a group your cards, also
one in your hand, go to the bottom of the draw pile. If you closed the hand, the
others still get their last turn, nothing is doubled and the next seat starts
the next hand. The last player left wins.

## Step-up

Step-up (`stepup`) has its own deck and rules; the sections above do not apply
to it. Get rid of your own pile first.

**Cards** (160): three each of 1 to 12 in each of the four colors, and 16 Wild.
The colors have no rule.

**Setup**: 2 to 6 players get an own pile of 20 cards each, or 15 with 5 or 6
players. It lies face down with the top card face up. Nobody knows the order,
also not the owner. The other cards are the draw pile. The first player is
chosen by lot.

**Your turn** (60 seconds): your hand is filled up to 5 cards. Then play as many
cards as you like on the 4 shared building piles. A pile starts with a 1 and
each next card is one higher. You can play a card from your hand, the top of
your own pile or the top of one of your discard piles. A Wild is the number that
is needed. When you play the top of your own pile, the next card turns up. When
your hand is empty, it is filled up to 5 again and you go on.

**Ending the turn**: put one card of your hand on one of your 4 discard piles.
You can always do this, also when more cards would fit, and also with a Wild.
Everybody can see all cards of all discard piles.

**Full piles**: a building pile with 12 cards is put aside. When the draw pile
is empty, the cards that were put aside are shuffled into a new draw pile. When
there is nothing to draw, you get as many cards as there are. With an empty hand
you can end your turn without a discard. When no card fits, the turn ends by
itself.

**Winning**: play the last card of your own pile and you win at once. There are
no points. When every player in a row could neither draw nor play a card, the
player with the fewest cards in their own pile wins. A tie goes to the player
with fewer turns, then by lot.

**Race**: the short game, with an own pile of 10 cards.

**Leaving**: with two players the other one wins. In a group your hand, own pile
and discard piles are shuffled and go to the bottom of the draw pile. The last
player left wins.

## Turn timer

In a live game a turn has 60 seconds, in every mode. When they are over,
nothing happens by itself: no card moves, the turn does not pass and nobody
loses. The player can still play, and the game goes on without a penalty.

From that moment, and only while it is still that turn, the other player may
end the game. That player wins. The player who did not respond loses by a
timeout forfeit, which counts as one strike. A move made after the 60 seconds
gives the player 60 new seconds.

A disconnected player is treated the same way: their turn keeps its 60
seconds, and they can come back at any time while the game exists. A game
without any move for 24 hours ends without a result for anyone.

## Resigning

A player may resign at any time — also when it is not their turn, and also
between hands. Resigning is a normal loss: the game ends at once and the other
player wins.
