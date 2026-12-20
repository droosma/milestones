# Milestones

A two-player card game for mobile phones. Players race through ten milestones,
each one a combination of sets and runs to lay down.

## Game modes

- **Standard**: the full game with a 108-card deck and ten-card hands.
- **Express**: a quick game with a 54-card deck, five-card hands and short
  milestones.
- **Flip**: a double-sided deck. Discarding a flip card turns the whole game
  over to the wild side, where every number is any color.

## How to play

- **Find an opponent**: get matched with a player of similar skill and pace,
  or play a bot if nobody is around.
- **Challenge a buddy**: invite a friend with a link or a friend code, and
  play live or async (take turns whenever you like, with a deadline per turn).

It is an installable web app (PWA) running on Cloudflare Workers and Durable
Objects. See [DESIGN.md](DESIGN.md) for the rules, matchmaking and
architecture.

Development runs on [xms-factory](https://github.com/xebia/xms-factory).
