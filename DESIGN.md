# Milestones: design

Each topic is **Decided**, **Proposed** or **Open**. Build only on Decided and
Proposed topics. A Proposed topic may still change: keep it behind a clear seam.

## 1. Product

- **Decided**: Name is _Milestones_. A rummy-style card game for 2 to 6 players
  who race through a list of milestones (melds).
- **Decided**: Online only: each player on their own device.
- **Decided**: Two ways to find an opponent: **matchmaking** with a stranger, or
  a direct challenge to a **buddy**.
- **Decided**: Two paces: **live** (realtime, with a turn timer) and **async**
  (each turn is sent to the other player, who answers when they can).
- **Decided**: A web app that can be installed on Android (PWA).
- **Decided**: Sign-in is required, so the server can record player stats.
- **Decided**: Realtime play over WebSockets.
- **Decided**: Hosting should be free, or as close to free as possible.
- **Decided**: Three game modes at launch: Express, Flip and Standard. The design
  must allow more modes later. A mode is data (a _game profile_), not code.
- **Decided** (owner, 2026-12-25): a further mode,
  [Pile-up](#pile-up) (`pileup`). It has its own rules in code; the milestone
  modes stay data.
- **Decided** (owner, 2026-12-29): a further game,
  [Blind Dozen](#blind-dozen) (`dozen`). It has its own rules in code.
- **Decided** (owner, 2026-12-29): a further game,
  [Step-up](#step-up) (`stepup`). It has its own rules in code.
- **Decided** (owner, 2026-12-29): games with versions. A game has one or more
  versions: _Milestones_ has Express, Flip and Standard, and _Pile-up_ has one.
  A version is what the code and the API call a mode. A game named on its own has
  its full title, such as "Milestones · Express" or "Pile-up"; the header of a
  table, where space is short, has the version alone.
- **Decided**: Original work only. Mechanics are free to use. Card art, colors,
  names and rule text are our own. One exception (owner, 2026-12-31): the name
  of an existing game may stand only as a plain reference "like <name>" from the
  table `LIKE_TITLES` in `packages/protocol/src/titles.ts`, on the card of a
  game, under How to play (with a note about the owners of the names) and on the
  screen of an invite link.

## 2. Player flow

1. Sign in (first visit only).
2. Home: pick a mode, then **Find opponent** (matchmaking, live), **Play with
   friends** (live or async) or **Play the bot**.
3. Matchmaking: **Searching for opponent**. The player waits in the queue for
   that mode. They see the time waited and can cancel.
4. Buddy: the buddy gets an invite and accepts or declines (section 7).
5. **Match found**: both players see each other's name. Rank and reliability badge
   come with matchmaking.
6. **Coin toss**: the server tosses a coin and both clients show the result. The
   winner starts hand 1. After that, the starting player alternates each hand.
7. **Deal**: the server deals according to the game profile.
8. **Playing**: turns until a player wins (section 4). In an async game the player
   can leave and come back; "My games" lists every async game and whose turn it is.
9. **Result**: the winner, the score and the KPI deltas; the rating change comes
   with matchmaking. Offer **Rematch** (both must accept) and **Back to home**.

- **Decided**: A rematch is a new game.
- **Decided**: A rematch request also reaches a player who left the game, for 10
  minutes.
- **Decided**: A player cannot play against their own account.
- **Decided**: A player has at most 5 open games.
- **Decided** (owner, 2026-12-24): a game can be for a group (section 4). Whoever
  makes it chooses the number of seats and can invite friends. The search for an
  opponent stays for two.
- **Decided** (Chief of Staff, 2026-12-24): a game for a group starts in a
  **waiting room** that shows who made it, who joined and who is invited.
  Everybody with the link can take a free seat; an invited friend has a seat of
  their own. The one who made it starts it with at least 2 players; it starts by
  itself when every seat is taken. Before the start they can take back an invite,
  remove somebody and add or remove a bot. A blocked player cannot join a group
  with somebody who blocked them, and hears only that the game is full.
- **Decided** (Chief of Staff, 2026-12-24): **Play with friends** checks one or
  more friends, or invites one with one tap; one friend makes a game of two, more make a group with a seat
  for every player the mode takes. A link asks for the number of players and
  **Play the bot** for the number of bots. The bots of a group are Milo, Luna,
  Otto, Pip and Fern. A group game is named "Ben, Mia and 2 more".
- **Decided** (Chief of Staff, 2026-12-24): the result of a group gives the place
  of everybody, by milestones and then points. A rematch (**Play again**) opens a new waiting room
  with the same settings, where everybody of the last game can come back.
- **Proposed**: A live waiting room ends 10 minutes after the last player sat
  down, an Anytime one after 7 days. Who was removed cannot sit again.

## 3. Cards

**Decided**: Each mode has its own deck. The four colors are `amber`, `teal`,
`violet` and `coral`. Each color also has its own shape, so color is never the
only cue (section 11).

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

Every card has a **color side** and a **wild side**. Each hand starts with the
color side in play.

| Side       | Cards           | Notes                                                                        |
| ---------- | --------------- | ---------------------------------------------------------------------------- |
| Color side | 96 number cards | Two copies of each number in each color                                      |
| Color side | 8 Stars         | Two per color. Any number; the color is fixed                                |
| Wild side  | 96 number cards | Eight copies of each number. The number is fixed; the player picks the color |
| Wild side  | 8 Stars         | Any number and any color                                                     |

- **Flip marks**: on the color side, one copy each of amber 1, 5, 9; teal 2, 6,
  10; violet 3, 7, 11; coral 4, 8, 12 (12 cards). On the wild side, one copy of
  each number 1 to 12, and one Star (13 cards).
- **Proposed**: Which color face is printed on the back of which wild face is our
  own fixed pairing, generated once from a fixed seed and stored as data in the
  engine.
- There are no Blocks in the Flip deck.

### Melds

| Meld                   | Rule                                                         | Modes             |
| ---------------------- | ------------------------------------------------------------ | ----------------- |
| Set                    | Cards of the same number, any colors                         | All               |
| Run                    | Consecutive numbers, any colors                              | Standard, Express |
| Color run              | Consecutive numbers, all the same color                      | Express, Flip     |
| Color group            | All the same color, any numbers                              | Standard, Express |
| Odd group / Even group | All odd (or all even) numbers, any colors, repeats allowed   | Express           |
| Odd run / Even run     | Consecutive odd (or even) numbers, such as 1, 3, 5, 7        | Express           |
| Run of pairs           | Two cards of each of consecutive numbers, such as 6, 6, 7, 7 | Express           |

- Runs go up to 12 and do not wrap from 12 back to 1.
- A meld needs at least one card with a printed number. Wilds and Stars fill the
  rest. A Wild or Star takes on a fixed number (and color, where it matters) when
  it is laid down, and keeps it until the hand ends.
- A Block can never be part of a meld.
- Flip: a color run made only of wild-side cards has no color yet. The first
  color-side card added to it fixes its color.

## 4. Rules shared by every mode

- **Deal**: each player gets the profile's hand size. The next card starts the
  discard pile, and the rest form the draw pile.
- **Turn**: draw one card, from the draw pile or the top of the discard pile.
  Optionally lay down your milestone, then optionally hit. Then discard one card.
- **Discard pile**: a Wild may be taken from it. A Block may not.
- **Laying down**: you must hold every card of your current milestone. You may lay
  it down once per hand. Laying down completes the milestone for this hand.
- **Changing a lay down** (**Decided**, owner, 2026-12-24): until you discard,
  you can change what you laid down in this turn, or take it back. The cards you
  added to melds since then come back too. A discard ends this, and so does
  going out.
- **Hitting**: once your own milestone is down, you may add cards to any laid-down
  meld, yours or your opponent's, if the card fits that meld.
- **Block** (decks that have them): discarding a Block ends your turn and makes
  the opponent lose their next turn. With two players, this means you take
  another turn straight away. If the first card of the discard pile is a Block,
  the starting player loses their first turn.
- **Going out**: the hand ends when a player has no cards left, after a discard or
  a hit.
- **Empty draw pile** (Decided): shuffle the discard pile, except its top card,
  into a new draw pile; this happens at most once per hand. When the draw pile
  runs out a second time in the same hand, the hand ends with nobody going out
  and is scored as usual: a player who laid down this hand advances, everyone
  scores penalty points for the cards in hand.
- **Hand scoring**: penalty points for cards left in hand, from the profile's
  scoring table (section 5). The player who went out scores 0.
- **Advancing**: a player who completed their milestone this hand moves to the
  next one. A player who did not repeats it.
- **Winning**: the first player to complete their final milestone wins. If both
  complete it in the same hand, the lower penalty total wins. If that is also a
  tie, they play a sudden-death hand on the final milestone, and the first player
  to go out wins.

### Three and more players

**Decided** (owner, 2026-12-24): a game can be played by a group, not only a
pair: Express by 2 or 3 players, Standard and Flip by 2 to 6. A game of two
keeps the rules above exactly.

**Decided** (Chief of Staff, 2026-12-24): with three and more, the rules above
hold, except:

- The seats play in a fixed order. The first starter is drawn by lot, then the
  next seat starts each hand.
- **Block**: the player who discards it chooses who loses the next turn. Somebody
  who is blocked already cannot be chosen again before that turn has passed. When
  nobody can be chosen, the Block is a plain discard. With two players the choice
  is made by itself. A Block as the first card of the discard pile makes the
  starter lose the first turn.
- Cards can be added to the groups of every player.
- The hand ends for all when somebody has no cards left. Everybody who laid down
  goes on, everybody scores the cards left in hand.
- **Winning**: when more than one player completes the last milestone in the same
  hand, the lowest total wins. With equal totals only those players play a
  deciding hand.
- The discard pile is shuffled into a new draw pile at most (players - 1) times
  per hand, which is once for two.
- **Race**: the hand ends when everybody has laid down, or when somebody has no
  cards left. The first to lay down the last milestone wins at once.
- **Leaving**: a player who resigns, or whom the others go on without, is out: a
  loss. The cards of their hand go to the bottom of the draw pile, their groups
  stay on the table until the hand ends. When one player is left, that one wins.

### Race

**Decided** (owner, 2026-12-24): a game of any mode can be a **race**: whoever
gets through all milestones first wins, and the cards are not counted. It is an
option of a game next to the rules above, which hold except:

- There are no penalty points: they stay 0 for both and decide nothing.
- A hand ends as soon as both players have laid down, right with the second lay
  down; no more turns or discards. It also ends when a player has no cards left
  or the draw pile runs out for the second time. Who laid down in that hand goes
  on to the next milestone, the other one tries the same again.
- The first player who lays down the last milestone wins the game at once. So
  there is no tie and no sudden death.
- A lay down that ends the hand or the game cannot be changed.

Turn time, async games, resign, strikes and leaving work as in other games.

**Proposed**: The server is authoritative. A client sends intents (draw, lay
down, hit, discard), and the server validates them and sends each player their
own view. A client never receives the opponent's hand or the order of the draw pile.

**Decided**: Fair shuffle. The server shuffles with a cryptographic RNG. At deal
time it sends the SHA-256 hash of the shuffle seed, and it reveals the seed when
the game ends. Players can then verify that the deck was not changed mid-game.

## 5. Game profiles (modes)

A profile holds the deck, the hand size, the milestone list, the scoring table
and the turn timer. The engine reads profiles. Adding a mode means adding a
profile, plus code only for a new special rule.

**Decided** (owner, 2026-12-24): every mode can be played as a
[race](#race). A race uses the profile of its mode; its scoring table is not
used.

**Decided** (owner, 2026-12-24): a profile says how many players it allows:
Express 2 to 3, Standard and Flip 2 to 6.

### Standard

**Decided**: the classic game.

- Deck: classic (108). Hand: 10 cards.
- Ten milestones, in order:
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
- Scoring: 1 to 9 are 5 points, 10 to 12 are 10, a Block is 15, a Wild is 25.
- Live turn timer: 60 seconds. Expected length: 25 to 40 minutes.

### Express

**Decided**: a smaller deck, a smaller hand and quicker milestones.

- Deck: Express (54). Hand: 5 cards.
- Ten milestones, in order:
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
- Scoring: as Standard.
- **Decided** (owner, 2026-12-23): once laid down, a run of pairs takes a card of
  a number already in it. The next number below or above joins only as a pair,
  two cards at once.
- **Decided** (Chief of Staff, 2026-12-23): one of the two cards of that pair may
  be a Wild, as when laying down. The table says what a tap adds ("Both 11s",
  "11 + Wild") and spends a Wild only when there is no second number card.
- Live turn timer: 60 seconds. Expected length: 10 to 15 minutes.

### Flip

**Decided**: the classic flow with the double-sided Flip deck.

- Deck: Flip (104 double-sided). Hand: 10 cards.
- Ten milestones, in order:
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
- **Flip**: discarding a card that shows a flip mark switches the side in play.
  The discard pile is turned over (the card just played ends up at the bottom),
  then the draw pile is turned over, then both hands show their other side.
  Melds on the table keep the side they were laid with. The new side stays in
  play until another flip-marked card is discarded. A flip-marked card that
  starts the discard pile has no effect.
- Every meld laid down at one time uses the side in play. Hits may add a card of
  either side to a meld of either side.
- A new hand always starts with the color side in play.
- **Proposed**: As at a real table, each player sees the other side of the
  opponent's hand and the other side of the top card of the draw pile. A player
  sees only the side in play of their own hand.
- Scoring: on the side in play when the hand ends: 1 to 9 are 5 points, 10 to 12
  are 10, a Star is 20.
- Live turn timer: 60 seconds. Expected length: 20 to 35 minutes.

### Pile-up

**Decided** (owner, 2026-12-25): a mode in which players get rid of their cards
by matching color or number, and can pass a draw penalty on by adding a draw
card of their own. Sections 3 to 5 do not apply to it.

**Decided** (Chief of Staff, 2026-12-25):

- **Deck**, 108 cards: per color one 0 and two each of 1 to 9 (76), two
  **Block** (the next player loses the turn), two **Turn** (the direction of
  play turns) and two **+2** (8 of each kind in all); without a color 4 **Wild**
  and 4 **Wild +4**.
- **Deal**: 2 to 6 players, 7 cards each, 60 seconds per turn. The next card
  opens the pile. A Wild +4 goes back into the draw pile, which is shuffled
  again. Wild: there is no color yet, so the first player may play any card.
  Block: the starter loses the turn. Turn: the direction turns and the seat
  before the starter begins; of two, the other one begins. +2: the starter
  faces a penalty of 2. The first starter is drawn by lot, then the next seat
  starts each hand.
- **Turn**: play one card that has the color in play, or the same number or the
  same kind as the top card, or a Wild (choose the color, also the same one
  again). A Wild +4 only when the hand holds no card of the color in play; the
  engine refuses it otherwise, so there is no challenge. Or draw one card, also
  when a card would fit: a drawn card that fits may be played at once or kept, a
  card that does not fit ends the turn by itself. No other card may be played
  after a draw.
- **Two players** (also when only two are left): Turn works as Block, so the
  same player plays again.
- **Penalty**: a +2 or Wild +4 gives the next player a penalty: they draw that
  many cards and lose the turn.
- **Passing on** (option `passOn`, on unless the game is made without): the
  player who faces a penalty may add an own draw card instead of taking it: on
  a +2 a +2 of any color or a Wild +4, on a Wild +4 only a Wild +4. The numbers
  add up and go to the next player, without a limit. The rule for the Wild +4
  above does not count here. Who does not add one takes the whole sum and loses
  the turn. Without the option, or when the player holds no card that can be
  added, the engine lets them take it at once within the same action.
- **Last card**: who plays down to one card must call it with that play. Who
  forgets is exposed until somebody makes the next move (play, draw, keep or
  take; a penalty that the engine takes by itself is no move). While exposed,
  the player can still call, and every other player can catch: the exposed
  player then draws 4 cards. Call and catch are allowed out of turn and do not
  change whose turn it is.
- **End of a hand**: a player without cards wins the hand. When the last card is
  a +2 or Wild +4, the next player first draws the penalty, with what was passed
  on; it cannot be passed on any more. The winner scores all cards the others
  hold: 0 to 9 their number, Block, Turn and +2 20, Wild and Wild +4 50. The
  first with 500 points or more wins the game.
- **Race**: one hand; who is out of cards first wins the game, without points.
- **Empty draw pile**: all cards of the pile but the top one are shuffled into a
  new draw pile, as often as needed. When a player must draw more than there is,
  they draw what there is. When every player in a row had nothing to draw and
  played nothing, the hand ends without points and a new one is dealt.
- **Leaving**: as in the other modes: of two the other one wins; in a group the
  hand goes to the bottom of the draw pile, a penalty that the leaver faced goes
  away, and the last one left wins.

### Blind Dozen

**Decided** (owner, 2026-12-29): a mode in which everybody has twelve cards face
down in a grid and the lowest total wins. Sections 3 to 5 do not apply to it.

**Decided** (Chief of Staff, 2026-12-29):

- **Deck**, 144 cards with a number only: four of -2, ten of -1, and ten each of
  0 to 12. The four colors mark bands and never matter for the rules: `teal` up
  to 0, `amber` 1 to 4, `violet` 5 to 8, `coral` 9 to 12. The number is always
  there, so color is not the only cue.
- **Deal**: 2 to 6 players, 12 cards each, face down, in 3 rows of 4 columns.
  Nobody knows their own cards. The engine turns up two cards of each player, in
  two different columns, by the random source: nobody has to act before the
  first turn. One card opens the discard pile. In the first hand the player with
  the highest sum of the two starts, a tie by lot; later hands are started by who
  closed the last one.
- **Turn**, 60 seconds: take the top card of the discard pile, and swap it with
  any own card that still lies there, face up or down. Or draw from the draw pile
  and look at it: then swap it with any own card, or discard it and turn up one
  own card that is face down. The card that is swapped out goes face up on the
  discard pile. A drawn card cannot be put back, and with a card taken from the
  discard pile you must swap.
- **Column**: three equal numbers face up in one column leave the game and count
  nothing: they go under the top card of the discard pile. It happens at once, in
  the same move.
- **Closing**: when all cards of a player are face up or gone, that player has
  closed the hand, and every other player gets one more turn. Then all cards that
  are still face down are turned up; columns of three equal numbers leave here
  too. Each player scores the sum of what is left. When the one who closed does
  not have fewer points than everybody else (a tie counts as not fewer) and has
  more than 0, their points of this hand are doubled.
- **End**: after a hand in which somebody reaches 100 points or more, the fewest
  points win. A tie for the fewest: another hand is dealt, until one player is
  alone. Everybody still in the game plays it, and the points add up.
- **Race**: one hand; the fewest points win; a tie is played on in the same way.
- **Empty draw pile**: all cards of the discard pile but the top one are shuffled
  into a new draw pile.
- **Leaving**: as in the other games: of two the other one wins; in a group all
  cards of the leaver, also one in the hand, go to the bottom of the draw pile
  and the game goes on; when the one who closed leaves, the others still get
  their last turn and nothing is doubled, and the next seat starts the next
  hand; the last one left wins.

### Step-up

**Decided** (owner, 2026-12-29): a further game in which everybody has an own
pile to get rid of, by building shared piles from 1 to 12. Sections 3 to 5 do
not apply to it.

**Decided** (Chief of Staff, 2026-12-29):

- **Deck**, 160 cards: three each of 1 to 12 in each of our four colors (144)
  and 16 **Wild**. The colors never matter for the rules.
- **Deal**: 2 to 6 players. Each gets an own pile of 20 cards (15 with 5 or 6
  players), face down with the top card face up; nobody knows the order, also
  not the owner. The rest is the draw pile. The hand holds at most 5 cards. The
  first player is drawn by lot.
- **Table**: up to 4 shared building piles, and for each player up to 4 discard
  piles, open for everybody to see, also the cards below the top.
- **Turn**, 60 seconds: at the start of the turn the engine fills the hand up to 5. Then play as many cards as you like, one after the other, on the building
  piles: a new pile starts with a 1, and each next card is one higher. A card
  comes from the hand, from the top of the own pile or from the top of an own
  discard pile. A Wild counts as the number that is needed. After a card of the
  own pile the next one turns up. When the hand is empty, it is filled up to 5
  again and you go on. The turn ends by putting one card of the hand on one of
  the own discard piles; that is always allowed, also when more cards would fit.
  A Wild may be discarded.
- **Full pile**: a building pile with 12 cards is put aside and makes room for a
  new one. When the draw pile is empty, the piles that were put aside are
  shuffled into a new one. When there is nothing to draw at all, the hand is
  filled as far as possible; with an empty hand the player may end the turn
  without a discard, and the engine does so when no card fits.
- **End**: who plays the last card of the own pile wins at once. There are no
  points and no second hand. When every player in a row could neither draw nor
  play a card, the fewest cards left in the own pile win; a tie goes to who had
  fewer turns, then by lot.
- **Race**: the short game: an own pile of 10 cards.
- **Leaving**: as in the other games: of two the other one wins; in a group the
  hand, the own pile and the discard piles of the leaver are shuffled and go to
  the bottom of the draw pile; the last one left wins.

## 6. Turn timer, disconnects and leaving

Live games:

- **Decided**: The cards are dealt when both players are connected. The
  reconnect rule and the turn timer count from the deal.
- **Decided**: A turn has 60 seconds, in every mode. When they are over,
  nothing happens by itself: no automatic move, no change of turn and no loss.
  The player can still play, and then the game goes on without a penalty.
- **Decided**: From that moment, and only while it is still that turn, the other
  player may end the game. That player wins. The unresponsive player loses with
  the end reason _timeout forfeit_, which counts as one **strike**. A move that
  the player makes after the 60 seconds gives them 60 new seconds, and the other
  player cannot end the game right after a move.
- **Decided**: A disconnected player is a player who may not respond: their turn
  keeps its 60 seconds, and they can come back at any time while the game
  exists. A disconnect alone never ends a game. A connection lost because of a
  deploy gives the player on turn 60 new seconds.
- **Decided** (Chief of Staff, 2026-12-25): a page notices a connection that is
  dead without a close: it pings a quiet server and lets a socket go that does
  not answer. It never stops trying to come back while it is open, and tries at
  once when the network or the page is back. A move that did not arrive is never
  sent again by itself: the player is told to play it again.
- **Decided**: A game without any move for 24 hours ends without a result: it is
  not saved, counts for nobody and frees the place of both players.

Groups of three and more:

- **Decided** (Chief of Staff, 2026-12-24): in a live game the cards are dealt at
  the start, for everybody who is connected. Somebody who is not there within 15
  seconds loses nothing and is taken out before the deal. In an Anytime game
  nobody has to be online.
- **Decided** (Chief of Staff, 2026-12-24): when the time of a turn is over, 60
  seconds or 3 days, any other player may "go on without" that player: out, with
  a loss and a strike. Nothing happens by itself. A resign takes out that player
  only; the others go on. An idle game ends as of two. The game takes one of the
  5 places of every player in it until they are out.
- **Proposed**: One person with bots plays as against the bot: no clock. A game
  that no person plays any more ends at once.

Games against the bot (Decided):

- **Decided** (owner, 2026-12-23): a player can play against the bot, without a
  clock.
- **Decided** (Chief of Staff, 2026-12-23): a room has a pace, **live** or
  **relaxed**. A game against the bot is relaxed: no turn timer, no deadline,
  nobody can end the game, and no strike. The player can leave and come back at
  any time. A game without a move for 30 days ends without a result.
- **Decided** (Chief of Staff, 2026-12-23): the bot is called "Milo" and is
  marked as a bot wherever it is named. The game starts at once. The bot sees
  only what a player in its seat sees. Its moves come about 1 second apart, so
  that they can be followed; while the player is away it plays on at once. It
  counts as one open game (section 2), a resign is no strike, and a rematch
  opens at once. The server gives the mark; the screens follow in #480.

Async games between friends:

- **Decided** (Chief of Staff, 2026-12-24): on screen an async game is
  "Anytime" ("Play when it suits you. Up to 3 days per turn.") and a live one
  "Live" ("You are both here. 60 seconds per turn.", and "Everybody is here. 60
  seconds per turn." with more than two). **Play with friends** always offers
  both, also to a player without friends, and the device remembers the last
  choice.
- **Decided** (Chief of Staff, 2026-12-24): "Anytime" is a tag with a small
  calendar mark and a color of its own, wherever a game is named, for example
  "Express · Anytime", also in notifications. A live game and a game against the
  bot have no tag. Home says below its two buttons how many Anytime games wait
  for the player, which leads to Games.
- **Decided** (Chief of Staff, 2026-12-23): an async game is a room of the pace
  **relaxed**. A turn has 3 days. As in live games nothing happens by itself
  when they are over: no automatic move. The player can still play, and then
  the turn goes on with 3 new days.
- **Decided**: From that moment, and only while it is still that turn, the other
  player may end the game. That is a win for them and a strike for the one who
  did not respond.
- **Decided**: A game without any move for 14 days ends without a result.
- **Decided**: Nobody has to be connected, and leaving is no disconnect.
  Resigning works as in live games, and a rematch keeps the pace.
- **Proposed**: A reminder is sent when 75% of the time of a turn has passed.

Both:

- **Decided**: A resign and a strike each count as a loss.
- **Proposed**: **Resign** does not hurt reliability. Leaving silently (an abandon
  or a timeout forfeit) does: this is what "leaving the other player hanging"
  means.

## 7. Buddies and async play

- **Decided**: A player can add buddies and challenge one directly. The word on
  screen is "friend".
- **Decided**: Two players who had a game together can become friends: one asks,
  from the deal on, and the other accepts or declines. There is no search and no
  list of strangers. Either player can end the friendship, and then both can ask
  again.
- **Decided**: A request has no end date. Nobody is told about a No: after a
  decline the request still reads as asked, and that player cannot ask again. The
  one who declined can, which makes both friends at once.
- **Decided**: A player has at most 100 friends and 100 open requests.
- **Decided**: A player can invite a friend to a game without sending a
  link. The second seat is kept for that friend: nobody else can take it, also
  not with the link. Only friends can be invited, and two players have at most
  one open invite, whoever asked.
- **Decided**: An invite is **live** or **relaxed** ("Anytime"). A live
  invite lives 10 minutes, a relaxed one 7 days. The game of a relaxed invite is
  dealt when the friend accepts; nobody needs to be connected.
- **Decided** (Chief of Staff, 2026-12-24): an Anytime game can also
  be started with a link, without a friendship. The link works for 7 days, the
  game is dealt when the other player joins, and then nobody else can take the
  seat. It counts as an open game of the player who made it while it waits.
- **Decided**: An invite ends when the friend joins or
  declines, when the player who asked takes it back, when its time is over or
  when one of the two accounts goes. Unless the friend joined, the game then ends
  without a result, and the waiting player is told of a No or of the end of the
  time. The game counts as an open game of the friend only once they join.
- **Decided** (owner, 2026-12-24): a player can add a friend without a game, with
  a friend link.
- **Decided** (Chief of Staff, 2026-12-24): "Invite a friend" on Friends opens
  the share sheet of the phone, or copies the link. The link holds a random code
  of its own, never a player id. A link works for 7 days and for several people.
  Each tap makes a new link: a player has up to 5 at the same time, and a sixth
  is refused until one is stopped or over. Who opens it signs
  in first and accepts or says no thanks. Accept makes both friends at once, also
  after an earlier No; the owner of the link gets a notification of it. Only the
  name of the owner of a working link is shown, and only to a signed-in player.
- **Decided** (owner, 2026-12-24): a player sees the friend links that work,
  with the time left, and can change each one.
- **Decided** (Chief of Staff, 2026-12-24): "Your links" on Friends lists them,
  newest first: the name, or "Link of 24 December" without one, the time left
  and how many friends joined through it. Per link: share or copy (only on the
  device that made it, because the server keeps a hash of the code), rename (30
  characters at most, seen by nobody else), "7 more days" (as often as wanted)
  and stop (asks once; friendships stay). "Stop all links" ends all of them,
  offered with two or more. A link that is over is not shown. There is no other
  length than 7 days, no limit on the people per link and no record of who
  joined through which link.
- **Proposed**: A 6-character friend code.
- **Decided** (Chief of Staff, 2026-12-24): a player can block the opponent of
  a game, and take that back; at most 200. A blocked player is not matched with
  them (section 8), cannot invite them or ask to be friends, is no longer their
  friend and is not told: their request reads as asked, as after a No. A friend
  link does not work between the two. Games that run go on.
- **Decided** (Chief of Staff, 2026-12-24): a game for a group can invite
  several friends, each with a seat of their own, under the same rules.
  Notifications of a group: your turn, an invite, and the start of an Anytime
  game.
- **Decided** (owner, 2026-12-24): a player sees which friends are online.
- **Decided** (Chief of Staff, 2026-12-24): a friend is "Online" (Milestones is
  open and visible on one of their devices) or "In a game" (online, and
  connected to a running live game), for friends only; there is no last seen and
  no time. A player is away 90 seconds after their last sign of life. The switch
  "Show friends when I am online" on Stats is on at first; off, friends see the
  player as away, and the player still sees others. Online friends come first in
  the list, then by name.
- **Decided** (owner, 2026-12-23): a player who does not have Milestones open
  gets a notification (Web Push) of a request, and of a friend who accepted their
  friend link.
- **Decided** (Chief of Staff, 2026-12-23): of a game invite, a rematch request,
  a friend request, a found opponent (section 8) and the player's turn (below), nothing else, and never of what
  the player did themselves. A tap opens Milestones where the request shows. An invite that is
  over does not stay as a notification where the browser allows to replace or
  close it. The browser asks for permission only after a tap on "Turn on
  notifications", offered on Friends and Stats and once after a first friend,
  and it can be turned off per device. A player has at most 10 devices.
- **Decided**: An async game counts as one of the open games of both (section 2),
  and its stats as those of a game against a person. The median turn time counts
  live games only.
- **Decided**: The list of games says of each open game its pace, whether it is
  the player's turn and until when.
- **Proposed**: Buddy games are unrated: they do not change the rating used for
  matchmaking. Their stats are recorded and shown separately.
- **Decided** (owner, 2026-12-23): in a relaxed game with a friend, a player
  whose turn comes while they do not have that game open gets a notification.
- **Decided** (Chief of Staff, 2026-12-23): it reads
  "Your turn against Ben · Express · Anytime".
  There is one per game: a newer one replaces it, and opening the game closes it
  where the browser allows. One reminder follows when less than 12 hours of the
  turn are left. Between 22:00 and 8:00 on the device it is silent; the device
  decides, and no timezone is stored. "Your turn" can be turned off per device
  while the other notifications stay on. Games against the bot send none.
- **Proposed**: "My games" lists the async games, with the games where it is the
  player's turn first. They count toward the limit on open games (section 2).
- **Decided**: Live and async games use the same engine and the same `GameRoom`.
  Only the timer policy differs (section 6).
- **Decided** (owner, 2026-12-24): a game over several days can also be against
  a stranger (section 8).

## 8. Matchmaking

### Anytime games against strangers

**Decided** (owner, 2026-12-24): a player can search for an opponent for a game
over several days. Its search is apart from the live one below, and both can
wait at the same time.

**Decided** (Chief of Staff, 2026-12-24):

- A search has a mode, and is for a race or not. Somebody who waits for the same
  gets the game at once, with the coin toss of any game. Nobody has to be
  online: whoever waited is told that a game was found, and of their turn.
- First come, first served. Never against yourself, and not against somebody
  either of the two blocked. Not against the last stranger you played while
  anybody else waits. There is no rating yet.
- A search ends after 7 days, when the player stops it, or with a game. There is
  one per mode and race, and each counts as one of the 5 open games.
- The rules of an Anytime game hold (section 6). A player with 3 strikes or more
  in their last 20 games is matched with others like that first, and with
  everybody after 24 hours of waiting.
- A stranger sees your name and nothing else: no online mark and no stats.
  Reactions work and can be hidden.

### Live matchmaking

Matchmaking is for live games against strangers.

**Decided** (owner, 2026-12-24): a player can search for a live game. When nobody
is found within 60 seconds, the game is against the bot. This replaces the 90
seconds and the offer of a bot game.

**Decided** (Chief of Staff, 2026-12-24):

- A search has a mode, and is for a race or not. It lasts as long as the page
  keeps it open. There is one per player, on one device: a new one replaces the
  old one.
- Two searches for the same get one live game. The one who waits longest goes
  first. Never against yourself or somebody either of the two blocked, and not
  against the last stranger you played while anybody else waits. A player with 3
  strikes or more in their last 20 games is matched with others like that first,
  and with everybody after 20 seconds. There is no rating yet.
- After 60 seconds the game is against the bot, for the same mode and race, at
  level Normal or the level the player chose before. The player is told that it
  is the bot; nobody is ever told that the bot is a person.
- Both must join within 15 seconds after a match. Else the game goes without a
  result or a strike, and who joined waits on with the time already waited.
- A search is no open game; the game is one. With 5 open games a search is
  refused. The rules of every live game hold (section 6).
- A restart or a deploy ends no search silently: the page connects again and
  keeps its time waited.

**Decided** (owner, 2026-12-23): a player can also start a game against the bot
directly (section 6). It does not go through matchmaking, and the bot is not in
the queue.

**Decided** (Chief of Staff, 2026-12-23): the bot has three levels. Every level
uses only the view of its seat and what everybody saw, and the same view and the
same seed of the game give the same move.

- **Easy** makes the mistakes of a new player: it often misses that a card fits
  a group, rarely takes the discard and gives away useful cards.
- **Normal** plays its milestone and hits every card that fits, a pair on a run
  of pairs too.
- **Hard** looks at what the opponent needs: it does not discard cards that fit
  their laid groups or that go with what they picked up, holds a Block for a
  good moment, and lays its extra cards in the order that lets it go out.

In simulated games with fixed seeds, 400 per mode, Normal wins at least 65%
against Easy and Hard at least 55% against Normal. A player chooses the level at
the first game against the bot and can change it there. A bot game without a
level counts as Normal.

**Proposed**: Track each player along separate dimensions, not one blended
score. If reliability were mixed into skill, a strong player who often quits
would be matched with weak players, and those players would suffer for it.

| Dimension   | Measure                                                                                              | Used for                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Skill       | Glicko-2 rating per mode: a rating, its deviation (RD) and volatility                                | Main matching factor, visible rank                                                |
| Reliability | 0 to 100, from abandons and timeout forfeits over the last 50 games, with recent games weighted more | Players below 60 are matched with each other first. Shown as a badge              |
| Pace        | Median seconds per turn over the last 20 games                                                       | Pair fast players with fast players                                               |
| Region      | Country, timezone and nearest Cloudflare data center (from the request; no IP is stored)             | Latency, and where the game server runs                                           |
| Connection  | Disconnects per game, measured round-trip time and jitter                                            | Avoid pairing a stable player with a flaky one                                    |
| Experience  | Games played in this mode                                                                            | Protect new players: fewer than 10 games are matched with other new players first |

**Proposed** further factors:

- **Rating uncertainty**: a player with a high RD (new or returning) gets a
  wider search window. Glicko-2 handles this.
- **No repeat opponents**: avoid matching the same two players twice in a row,
  unless both asked for a rematch.
- **Block list**: a player can block an opponent, and is never matched with them
  again.
- **Reports**: reports for bad behavior. Repeated reports lower matching priority.
- **Language/locale**: a tie-breaker, if we add chat or emotes later.
- **Time of day**: when people usually play. Used for analytics only, for now.

**Proposed**: the matching by these dimensions, later.

1. Score every waiting pair with a weighted distance: skill (scaled by the
   combined RD), reliability, pace, region and connection.
2. Match the pairs whose distance is below a threshold. The threshold grows with
   waiting time: pace is ignored after 20 seconds, region after 40 seconds.

**Decided**: bot games are unrated. Their stats are kept apart from games against
people and do not count toward the KPIs used for matching.

## 9. KPIs: player profile and game records

**Decided**: Every move of a game is stored with its time, as an event log. All
KPIs are derived from it, so new KPIs can be computed later from past games. A
game that was never dealt counts as nothing.

**Decided**: The profile shows these now:

- The number of games and the month the player joined
- Per mode: games played, won and lost
- Strikes (games lost by timeout forfeit or, under the earlier rule, abandon)
  and reconnects, as plain counts
- Median turn time (of live games only), milestones per hand, average penalty points per hand and hits
  per game
- Blocks played and received
- Win rate when starting first versus second
- Longest win streak

**Decided** (Chief of Staff, 2026-12-23): all of these count games against
people only. Of the games against the bot, the profile gets the number played,
won and lost, apart, and the same per level of the bot (section 8). A finished game is saved with a mark that it was against
the bot. The server gives this record; the screens follow in #480.

**Decided** (Chief of Staff, 2026-12-24): games of three and more players count
apart, with their own games and wins: the winner has a win, the others a loss.
They are not in the win rate, the streak or the other numbers of games of two. A
strike counts as always.

**Proposed**: A group with only one person counts as a game against the bot.

**Decided** (Chief of Staff, 2026-12-25): a finished game of
[Pile-up](#pile-up) is saved, listed and counted as every other game.

- It counts in the number of games, the win rate, the streaks, the turn time,
  the strikes, the games against the bot and the groups, and has its own line
  per mode. It has no milestones, penalty points or hits, so it stays out of
  milestones per hand, average penalty points per hand, hits per game and the
  Blocks.
- Its summary has the hands, turn times, drops, reconnects and timeouts. For
  each hand the game keeps the points that each seat won.
- The places of a group are by points, the most first. In a race they are by the
  points left in the hand, the fewest first.
- Notifications name it "Pile-up". A search for a stranger, live or Anytime,
  takes it; such a game always allows passing on.

**Proposed**: In a Pile-up race, who left a group is placed last: their hand is
gone, so it has no points to compare.

Ratings and the reliability score come with matchmaking. Until then, neither is
shown.

**Proposed**: The other KPIs. Per player, per mode, kept apart for rated, buddy
and bot games:

- Games resigned
- Win rate. Current win streak
- Glicko-2 rating, RD and volatility. Peak rating (rated games only)
- Rating history (one point per game)

Per player, across modes:

- Reliability score, abandon rate, timeout rate
- Disconnects per game, reconnect success rate
- Live turn time: 90th percentile, and both median and 90th percentile per mode
- Async response time: median hours per turn, missed deadlines
- Average hands per game
- Hands won (went out first), and how often they went out within 3 turns of
  laying down
- Wilds and Stars used. Flips triggered
- Rematches offered and accepted
- Buddies, challenges sent and accepted
- Blocks and reports given and received
- Country, timezone and usual data center (not stored until matchmaking and quiet
  hours, section 10), and usual play hours
- Last seen, total play time

**Proposed**: Per game: the mode, the pace (live or async), how it was made
(matchmaking, buddy, bot), both players, the coin toss result, the result and how
it ended (win, resign, abandon, timeout forfeit), the hand count, the duration,
the shuffle seed and the event log.

## 10. Architecture

### Hosting

**Decided**: Cloudflare, on the free plan.

| Part                                                         | Cloudflare product                                                         | Free-plan limit (check before launch)                   |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------- |
| PWA static files                                             | Workers static assets                                                      | Free                                                    |
| API: auth, profile, stats, buddies                           | Workers                                                                    | 100,000 requests a day                                  |
| Matchmaking: the searches that wait, live ones included      | Durable Object `Matchmaker`                                                | 100,000 requests a day, shared with all Durable Objects |
| A game, live or async, one per game                          | Durable Object `GameRoom`, SQLite storage, alarms for timers and deadlines | Same as above                                           |
| A signed-in player's connection: invites, notifications      | Durable Object `PlayerHub`, one per player                                 | Same as above                                           |
| Accounts, buddies, invites, push subscriptions, stats, games | D1 (SQLite)                                                                | 500 MB a database, 5 GB an account; 100,000 rows a day  |

- **Decided**: One Worker serves the site and the API.
- **Decided**: Deploys are started by hand in GitHub Actions, never on merge. Only
  the owner starts one, or the Chief of Staff when the owner says so.
- WebSockets use the Hibernation API. An idle game then costs no duration, and
  incoming messages are billed at 20 messages per request. A Standard game of
  about 250 messages costs roughly 15 requests, so the free plan fits thousands
  of games a day.
- A search for an opponent of an async game is a row in D1, and one
  transaction matches two of them. The one `Matchmaker` only has an alarm, which
  matches what waits when a player with strikes is open to everybody.
- The live searches are held by another `Matchmaker`, one for all of them, with
  a hibernating WebSocket each.
- The waiting room of a group is a state of its `GameRoom` before the deal. A
  running game has one path for moves, for 2 to 6 players.
- For 6 connected players the rows written by a Durable Object are the tightest
  free limit, about 30 long games a day ([numbers](docs/server.md#free-plan-for-6-players)).
- An async game is the same `GameRoom`, idle between turns. Its state lives in
  the Durable Object's SQLite storage; an alarm fires at the deadline.
- Push notifications use the Web Push standard with VAPID: the private key is a
  Worker secret, the public key and the contact are settings. Without them the
  site offers no notifications. The Worker encrypts with WebCrypto, calls only
  `https` addresses of public hosts, and sends after its reply. The browsers'
  push services are free. Android Chrome shows notifications for an installed
  PWA, an iPhone only once the site is installed.
- The `GameRoom` is created near the two players, using a location hint from
  their regions.
- A finished game is written to D1 as one row for the game, with the compressed
  event log, and one summary row for each player. Three rows per game keep writes
  far below the daily limit.

Alternatives we rejected:

- **Azure SignalR Service, Free tier**: 20 concurrent connections and 20,000
  messages a day, which is about 10 games at once.
- **Azure App Service, Free tier**: tight WebSocket and CPU limits.
- **Firebase or Supabase realtime**: possible, but the game rules would run on
  the client or in a separate function. Durable Objects keep the game state and
  the rules together in one place on the server.

### Stack

**Decided**: TypeScript end to end, in one npm workspaces monorepo. Node 24 LTS or later.

```
packages/engine     Game rules: pure functions, no I/O, deterministic with a seeded RNG
packages/protocol   Client and server message types, validated with zod
apps/server         Cloudflare Worker: auth, API, Matchmaker, GameRoom, PlayerHub
apps/web            React + Vite PWA
```

- The engine is the core. It is fully unit tested (Vitest), including
  property-based tests with fast-check, for example that no card is ever
  created or lost.
- The server runs the engine authoritatively. The web app uses the same engine
  to show legal moves and to hint at valid melds.
- Server tests use `@cloudflare/vitest-pool-workers`. End-to-end tests use
  Playwright (later).
- **Decided**: Tests use a stand-in for Google, and no test uses a real account or
  secret. The browser test stays out of CI.
- Android: installable from Chrome as a PWA. **Open**: a Play Store listing
  through a Trusted Web Activity (Bubblewrap), which needs a one-time Google Play
  developer fee.

### Sign-in

- **Decided**: Sign in with Google only at launch (OAuth 2.0 / OpenID Connect),
  handled in the Worker. Anyone with a Google account may sign in.
- **Decided**: Microsoft and GitHub follow later, so the data model keeps the
  provider. There is no account linking yet.
- **Decided**: The session is an HttpOnly cookie, valid for 30 days after the last
  visit. The same cookie authenticates the WebSocket upgrade.
- **Open**: email magic link.

### Privacy

- **Decided**: Stored: the provider and its subject id; a random id for the
  player; the display name, which starts as the first name from Google until the
  player changes it, and whether the player confirmed it; the join date; the
  sign-in sessions (a hash of the token, the time of the sign-in and of a recent
  visit); while a player searches for a live game, the mode, the race, the level
  of the bot, the time the search started and whether they had 3 strikes; the open games of the player, with their pace, whose turn it is and
  until when; the open rematch requests; the open invites to a game (the game,
  who asks whom, the mode, the pace and the time); the friends
  and friend requests (the two players, who asked, when, and the state: asked,
  friends or declined); the friend links of the player, at most 5 (a hash of
  each code, an id, the name the player gave it, when it was made and ends and how
  many became a friend through it) and how many wrong codes they tried in an hour; the
  finished
  games with their moves, times and numbers, and whether a game, open or
  finished, is against the bot, and the level of the bot; whether friends see
  that the player is online, and if so the time of their last sign of life.
- **Decided**: Deleted data can stay in backups of Cloudflare for up to 30 days.
- **Decided**: Not stored: email address, picture, country, timezone or IP address.
  Country, timezone and data center wait for matchmaking and quiet hours.
- **Decided**: Others see only the player's name and initials. A friend sees the
  name, and whether the player is online or in a game unless the player turned
  that off. Only the player sees their own stats.
- **Decided**: A player can delete their account. Opponents keep their games, with
  the player shown as "Deleted player".
- **Decided**: For a player who turned on notifications, per device: the address
  of the push service and its two keys, and which sign-in turned it on. They are
  removed on turn off, sign out, account deletion, or when the push service says
  the device is gone. The push service of the browser maker delivers the
  encrypted message.

## 11. User interface

Design canvas (private to the owner): https://claude.ai/artifact/X5a5xiVEi2vo9UaRYfyBY1

- **Decided**: A production build shows only what works. Find opponent, Buddies
  and Challenge are hidden there and stay available in development.
- **Proposed**: Phone-first, portrait, 390 px wide as the reference size. One
  thumb reaches every action: the hand and the action buttons sit at the bottom.
- **Decided** (Chief of Staff, 2026-12-24): on a phone the hand and the action
  buttons are always visible: the table is as high as the visible window, the
  page does not scroll, and the part above them becomes compact on a lower
  window.
- **Proposed**: The waiting room of a group is one page: the seats, then what
  the one who made it can do, with **Start** as the gold action.
- **Decided**: A wide window gets its own layout with larger cards that uses the
  space. The phone layout stays the reference.
- **Proposed**: The look: an ink-navy table (`#0F1B2A`), warm paper cards
  (`#FBF8F1`), and one gold accent (`#F2B544`) for primary actions and "your
  turn". Headings in Space Grotesk, body text in Inter.
- **Decided**: Each card color has its own shape, so color is never the only cue:
  amber circle, teal triangle, violet diamond, coral square. Wild shows all four
  shapes; Block shows a crossed circle.
- **Proposed**: Flip cards: the wild side has a dark face with the number in
  white and a small four-shape mark ("pick a color"). A flip mark is a small
  curved double arrow in the corner. The table shows which side is in play.
- **Proposed**: Screens: Home (pick a mode, find an opponent or challenge a
  buddy), Searching, Match found with the coin toss, Game table, Lay-down sheet,
  Flip table, Result, Profile, Buddies, Challenge sheet (mode, live or async,
  deadline) and My games (async games, whose turn it is).
- **Proposed**: The turn timer is a ring around the center of the table; in an
  async game it shows the time left on the deadline. The milestone trail (one
  segment per milestone) shows progress for both players.
- **Decided** (owner, 2026-12-23): the two players of a game can send each
  other quick reactions. No text and no other emoji.
- **Decided** (Chief of Staff, 2026-12-23): the six are 👏 😅 😮 🎉 🤔 👋, each
  with a name for screen readers. A small button on the table opens them, in
  both turns, during the end of a hand and on the result page until a player
  leaves; it never covers cards, and the table does not scroll. A reaction pops
  up large at the avatar of the sender for about 2 seconds, for both players,
  and floats away; with reduced motion it only appears and goes. It covers no
  card or button and takes no tap. The server passes on at most 1 a second and
  10 a minute for each player and drops the rest without an error. A reaction
  is not stored, logged or counted, changes no timer and is no move; who is
  away misses it. "Hide reactions" in the table menu hides those of the
  opponent on this device, and the opponent is not told. There are none against
  the bot.
- **Decided**: Motion is decoration, never needed to play. It follows the game
  and changes no rule, and no tap waits for it. A player who asked the system
  for less motion, or turned off "Motion and vibration" on Stats, sees none.
- **Decided** (owner, 2026-12-23): the game has sounds with a switch to turn
  them off.
- **Decided** (Chief of Staff, 2026-12-23): short, soft sounds, made in the
  browser. The switch "Sound", in the menu of the table and on Stats, is on at
  first, stays on the device and is apart from "Motion and vibration". Moves of
  the opponent sound softer. No information is given by sound alone. There is no
  music, no volume slider and no voice.

## 12. Open questions

- Ratings for games against strangers (section 8).
- A Play Store listing (section 10).
- Free chat between players. Quick reactions are decided (section 11); own
  texts, reactions in the list of games and notifications of them are not part
  of them.
- Monetization (none at launch).
- Email magic link sign-in.

## 13. Roadmap

Each goal becomes a factory plan when the goal before it is close to done.

1. **Foundation**: the monorepo, the verify script and CI.
2. **Rules engine** (`packages/engine`): the three decks, melds, hand play,
   scoring, the three profiles with Flip, player views, timeouts and the bot.
   No I/O.
3. **Realtime server** (`apps/server`): `GameRoom` Durable Object, the protocol,
   the turn timer, reconnects. Playable with two browser tabs.
4. **Web app** (`apps/web`): the PWA shell, the game table UI, install on Android.
5. **Accounts and stats**: sign-in, D1 schema, the game record and the KPIs.
6. **Buddies and async play**: `PlayerHub`, buddy list, invites, async
   deadlines, Web Push, My games.
7. **Matchmaking**: the `Matchmaker`, ratings, reliability and the bot fallback.
