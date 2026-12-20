# Milestones: design

Each topic is **Decided**, **Proposed** or **Open**. Build only on Decided and
Proposed topics. A Proposed topic may still change: keep it behind a clear seam.

## 1. Product

- **Decided**: Name is *Milestones*. A two-player, rummy-style card game in which
  players race through a list of milestones (melds).
- **Decided**: Online only: two players on two devices, matched by the server.
- **Decided**: A web app that can be installed on Android (PWA).
- **Decided**: Sign-in is required, so the server can record player stats.
- **Decided**: Realtime play over WebSockets.
- **Decided**: Hosting should be free, or as close to free as possible.
- **Decided**: Three game modes at launch: Duo, Express and Standard. The design
  must allow more modes later. A mode is data (a *game profile*), not code.
- **Decided**: Original work only. Mechanics are free to use. Card art, colors,
  names and rule text are our own.

## 2. Player flow

1. Sign in (first visit only).
2. Home: pick a mode and press **Start game**.
3. **Searching for opponent**: the player waits in the queue for that mode. They
   see the time waited and can cancel.
4. **Match found**: both players see each other's name, rank and reliability badge.
5. **Coin toss**: the server tosses a coin and both clients show the result. The
   winner starts hand 1. After that, the starting player alternates each hand.
6. **Deal**: the server deals according to the game profile.
7. **Playing**: turns until a player wins (section 4).
8. **Result**: the winner, the score, the rating change and the KPI deltas.
   Offer **Rematch** (both must accept) and **Back to home**.

## 3. Cards

**Decided**: One deck for every mode (108 cards).

| Card | Count | Notes |
|---|---|---|
| Number cards 1 to 12 | 96 | Four colors, two copies of each number in each color |
| Wild | 8 | Stands for any number and any color |
| Block | 4 | Makes the opponent lose their next turn |

**Proposed**: The four colors and the card art are our own design. We call the
skip-style card a *Block*.

### Melds

- **Set**: two or more cards of the same number, of any colors.
- **Run**: four or more cards with consecutive numbers, of any colors. Runs go up
  to 12 and do not wrap from 12 back to 1.
- **Color group**: cards that are all the same color, in any order.
- A meld needs at least one natural (non-Wild) card. A Wild takes on a fixed
  value when it is laid down and keeps it until the hand ends.
- A Block can never be part of a meld.

## 4. Rules shared by every mode

- **Deal**: each player gets 10 cards. The next card starts the discard pile, and
  the rest form the draw pile.
- **Turn**: draw one card, from the draw pile or the top of the discard pile.
  Optionally lay down your milestone, then optionally hit. Then discard one card.
- **Discard pile**: a Wild may be taken from it. A Block may not.
- **Laying down**: you must hold every card of your current milestone. You may lay
  it down once per hand. Laying down completes the milestone for this hand.
- **Hitting**: once your own milestone is down, you may add cards to any laid-down
  meld, yours or your opponent's, if the card fits that meld.
- **Block**: discarding a Block ends your turn and makes the opponent lose their
  next turn. With two players, this means you take another turn straight away.
  If the first card of the discard pile is a Block, the starting player loses
  their first turn.
- **Going out**: the hand ends when a player has no cards left, after a discard or
  a hit.
- **Empty draw pile**: shuffle the discard pile, except its top card, into a new
  draw pile.
- **Hand scoring**: penalty points for cards left in hand. 1 to 9 are 5 points,
  10 to 12 are 10, a Block is 15 and a Wild is 25. The player who went out scores 0.
- **Advancing**: a player who completed their milestone this hand moves to the
  next one. A player who did not repeats it.
- **Winning**: the first player to complete their final milestone wins. If both
  complete it in the same hand, the lower penalty total wins. If that is also a
  tie, they play a sudden-death hand on the final milestone, and the first player
  to go out wins.

**Proposed**: The server is authoritative. A client sends intents (draw, lay
down, hit, discard), and the server validates them and broadcasts the new state.
A client never receives the opponent's hand or the order of the draw pile.

**Proposed**: Fair shuffle. The server shuffles with a cryptographic RNG. At deal
time it sends the SHA-256 hash of the shuffle seed, and it reveals the seed when
the game ends. Players can then verify that the deck was not changed mid-game.

## 5. Game profiles (modes)

A profile holds the milestone list, the milestone order rule, the hand size, the
turn timer and any special rules. The engine reads profiles. Adding a mode means
adding a profile, plus code only for a new special rule.

### Standard

**Proposed**, following the classic game:

- Ten milestones, in fixed order:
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
- Turn timer: 30 seconds.
- Expected length: 25 to 40 minutes.

### Express

**Proposed**: a short game.

- Five milestones, in fixed order:
  1. 2 sets of 3
  2. 1 set of 3 + 1 run of 4
  3. 1 run of 7
  4. 7 cards of one color
  5. 1 set of 5 + 1 set of 3
- Turn timer: 20 seconds.
- Expected length: 10 to 15 minutes.

### Duo

**Proposed**: a head-to-head race for a shared milestone.

- Every hand has one shared milestone. The server draws it at random from the
  ten Standard milestones that neither player has claimed yet, and shows it to
  both players before the first turn.
- Both players try to lay down that same milestone. The first player to lay it
  down claims it, and the hand ends straight away. The other player gets
  nothing for that hand.
- A claimed milestone is out of the pool for the rest of the game.
- The first player to claim 5 milestones wins.
- Hitting does not apply in Duo, because the hand ends when a milestone is laid
  down. Penalty points are still counted for the stats, but they do not decide
  the winner.
- If the draw pile runs out twice in one hand, the hand ends with no claim and a
  new hand starts with a new shared milestone.
- Turn timer: 25 seconds.
- Expected length: 10 to 20 minutes.

## 6. Turn timer, disconnects and leaving

- **Proposed**: When the turn timer runs out, the server draws from the draw pile
  for the player and discards the card it drew. This is recorded as a timeout.
- **Proposed**: Three timeouts in a row forfeit the game (*timeout forfeit*).
- **Proposed**: A disconnected player has 60 seconds to reconnect, once per game,
  and their turn timer pauses during that time. After that, the game is forfeit
  (*abandon*).
- **Proposed**: **Resign** is a normal loss. It does not hurt reliability. Leaving
  silently (an abandon or a timeout forfeit) does: this is what "leaving the other
  player hanging" means.

## 7. Matchmaking

**Proposed**: Track each player along separate dimensions, not one blended
score. If reliability were mixed into skill, a strong player who often quits
would be matched with weak players, and those players would suffer for it.

| Dimension | Measure | Used for |
|---|---|---|
| Skill | Glicko-2 rating per mode: a rating, its deviation (RD) and volatility | Main matching factor, visible rank |
| Reliability | 0 to 100, from abandons and timeout forfeits over the last 50 games, with recent games weighted more | Players below 60 are matched with each other first. Shown as a badge |
| Pace | Median seconds per turn over the last 20 games | Pair fast players with fast players |
| Region | Country, timezone and nearest Cloudflare data center (from the request; no IP is stored) | Latency, and where the game server runs |
| Connection | Disconnects per game, measured round-trip time and jitter | Avoid pairing a stable player with a flaky one |
| Experience | Games played in this mode | Protect new players: fewer than 10 games are matched with other new players first |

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

**Proposed**: the matching algorithm.

1. Each mode has one queue. Every 2 seconds, score every waiting pair with a
   weighted distance: skill (scaled by the combined RD), reliability, pace,
   region and connection.
2. Match the pairs whose distance is below a threshold. The threshold grows with
   waiting time: pace is ignored after 20 seconds, region after 40 seconds, and
   after 90 seconds anyone acceptable is matched.
3. **Decided**: when nobody is found after 90 seconds, offer a game against a
   bot. Bot games are unrated. Their stats are kept apart from games against
   people and do not count toward the KPIs used for matching.

## 8. KPIs: player profile and game records

**Proposed**: Store every game as an event log: every intent, with a server
timestamp. All KPIs are derived from it, so new KPIs can be computed later from
past games.

Per player, per mode:

- Games played, won, lost, resigned, abandoned and lost by timeout forfeit
- Win rate. Current and longest win streak
- Glicko-2 rating, RD and volatility. Peak rating
- Rating history (one point per game)

Per player, across modes:

- Reliability score, abandon rate, timeout rate, timeout forfeits
- Disconnects per game, reconnect success rate
- Turn time: median and 90th percentile, overall and per mode
- Average hands per game, and milestones completed per hand
- Average penalty points per hand
- Hands won (went out first), and how often they went out within 3 turns of
  laying down
- Blocks played and received. Wilds used. Hits made
- Win rate when starting first versus second (also checks game balance)
- Rematches offered and accepted
- Blocks and reports given and received
- Country, timezone, usual data center, and usual play hours
- First seen, last seen, total play time

Per game: the mode, both players, the coin toss result, the result and how it
ended (win, resign, abandon, timeout forfeit), the hand count, the duration, the
shuffle seed and the event log.

## 9. Architecture

### Hosting

**Decided**: Cloudflare, on the free plan.

| Part | Cloudflare product | Free-plan limit (check before launch) |
|---|---|---|
| PWA static files | Workers static assets | Free |
| API: auth, profile, stats | Workers | 100,000 requests a day |
| Matchmaking queue, one per mode | Durable Object `Matchmaker` | 100,000 requests a day, shared with all Durable Objects |
| A running game, one per game | Durable Object `GameRoom`, SQLite storage, alarms for the turn timer | Same as above |
| Accounts, stats, finished games | D1 (SQLite) | 5 GB; 100,000 rows written a day |

- WebSockets use the Hibernation API. An idle game then costs no duration, and
  incoming messages are billed at 20 messages per request. A Standard game of
  about 250 messages costs roughly 15 requests, so the free plan fits thousands
  of games a day.
- The `GameRoom` is created near the two players, using a location hint from
  their regions.
- A finished game is written to D1 as one row: the summary columns plus the
  compressed event log. One row per game keeps writes far below the daily limit.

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
apps/server         Cloudflare Worker: auth, API, Matchmaker and GameRoom
apps/web            React + Vite PWA
```

- The engine is the core. It is fully unit tested (Vitest), including
  property-based tests with fast-check, for example that no card is ever
  created or lost.
- The server runs the engine authoritatively. The web app uses the same engine
  to show legal moves and to hint at valid melds.
- Server tests use `@cloudflare/vitest-pool-workers`. End-to-end tests use
  Playwright (later).
- Android: installable from Chrome as a PWA. **Open**: a Play Store listing
  through a Trusted Web Activity (Bubblewrap), which needs a one-time Google Play
  developer fee.

### Sign-in

- **Decided**: Sign in with Google, Microsoft or GitHub (OAuth 2.0 / OpenID
  Connect), handled in the Worker. A player account can link more than one
  provider.
- **Proposed**: The session is an HttpOnly cookie, and the WebSocket upgrade is
  authenticated with that same cookie.
- **Open**: email magic link.

### Privacy

- **Proposed**: Store only what play needs: the provider and its subject id, a display
  name, an optional avatar, country, timezone and data center. No IP addresses.
- **Proposed**: The player can delete their account. Their games stay, with the
  player shown as "deleted player".

## 10. User interface

Design canvas (private to the owner): https://claude.ai/artifact/X5a5xiVEi2vo9UaRYfyBY1

- **Proposed**: Phone-first, portrait, 390 px wide as the reference size. One
  thumb reaches every action: the hand and the action buttons sit at the bottom.
- **Proposed**: The look: an ink-navy table (`#0F1B2A`), warm paper cards
  (`#FBF8F1`), and one gold accent (`#F2B544`) for primary actions and "your
  turn". Headings in Space Grotesk, body text in Inter.
- **Decided**: Each card color has its own shape, so color is never the only cue:
  amber circle, teal triangle, violet diamond, coral square. Wild shows all four
  shapes; Block shows a crossed circle.
- **Proposed**: Screens: Home (pick a mode), Searching (time waited and the
  matching criteria as they widen), Match found with the coin toss, Game table,
  Lay-down sheet (the cards grouped per requirement, the missing card named),
  Duo table (shared milestone and claims out of 5), Result (rating change, game
  KPIs, fair-shuffle check) and Profile (ratings per mode, reliability, KPIs).
- **Proposed**: The turn timer is a ring around the center of the table. The
  milestone trail (one segment per milestone) shows progress for both players.

## 11. Open questions

- A Play Store listing (section 9).
- Chat or emotes between players.
- Monetization (none at launch).
- Email magic link sign-in.

## 12. Roadmap

Each goal becomes a factory plan when the goal before it is close to done.

1. **Foundation**: the monorepo, the verify script and CI.
2. **Rules engine** (`packages/engine`): cards, melds, hand play, scoring, the
   three profiles, player views, timeouts and the bot. No I/O.
3. **Realtime server** (`apps/server`): `GameRoom` Durable Object, the protocol,
   the turn timer, reconnects. Playable with two browser tabs.
4. **Web app** (`apps/web`): the PWA shell, the game table UI, install on Android.
5. **Accounts and stats**: sign-in, D1 schema, the game record and the KPIs.
6. **Matchmaking**: the `Matchmaker`, ratings, reliability and the bot fallback.
