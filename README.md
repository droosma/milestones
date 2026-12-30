# Milestones

A card game for 2 to 6 players on mobile phones. Players race through ten milestones,
each one a combination of sets and runs to lay down.

## Game modes

- **Standard**: the full game with a 108-card deck and ten-card hands.
- **Express**: a quick game with a 54-card deck, five-card hands and short
  milestones.
- **Flip**: a double-sided deck. Discarding a flip card turns the whole game
  over to the wild side, where every number is any color.
- **Pile-up**: match the color or number and be the first without cards. A +2
  or +4 can be passed on with your own draw card.
- **Blind Dozen**: twelve cards face down, and the lowest total wins.
- **Step-up**: build piles from 1 to 12 and empty your own pile first.

## How to play

Today you sign in with Google and play a friend: create a game and send them the
link. After the game, your stats and your games are on your profile.

Planned (see [DESIGN.md](DESIGN.md)):

- **Find an opponent**: get matched with a player of similar skill and pace,
  or play a bot if nobody is around.
- **Challenge a buddy**: invite a friend with a link or a friend code, and
  play live or async (take turns whenever you like, with a deadline per turn).

It is a web app running on Cloudflare Workers, Durable Objects and D1, and it is
planned to be installable (PWA). See [DESIGN.md](DESIGN.md) for the rules, matchmaking and
architecture.

## Run it locally

`npm run dev` starts the server (`wrangler dev`, port 8787) and the web app
(Vite, port 5173). Vite proxies `/api` to the server. Ctrl-C stops both. The
variables `SERVER_PORT` and `WEB_PORT` set other ports.

The local server needs no Google account: an API request with `?dev=<name>` acts
as the test player of that name, for example
`curl 'http://localhost:8787/api/me?dev=Ana'`. In the app, the sign-in screen offers
**Play as Ana** and **Play as Ben**.

`npm run e2e` plays a two-tab game in Chromium against servers of its own, on
free ports and with their own local data, so runs can go at the same time.
Install the browser once with `npx playwright install chromium`. It is not part
of `npm test` or CI.

`npm run deploy:check` builds the web app, writes the deploy configuration
(`apps/server/wrangler.deploy.toml`, git-ignored) and runs a dry-run deploy. It
needs no Cloudflare account. One Worker serves the app and the API.

`node scripts/smoke.mjs <url>` checks a running site from the outside: the app,
the database, that sign-in with Google is set up and that the developer sign-in
is closed. It tries for up to 60 seconds and exits 1 when a check fails. A
version id as a second argument makes it wait for that version. On a
local server the two developer sign-in checks fail, as they should.

## Put it online

[docs/deploy.md](docs/deploy.md) takes the owner from no account to a running
site.

Development runs on [xms-factory](https://github.com/xebia/xms-factory).
