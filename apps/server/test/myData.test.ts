import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { saveGame } from '../src/games.js';
import { claimOpenGame } from '../src/openGames.js';
import { renamePlayer } from '../src/players.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  TURN_MS,
  nextOf,
  readStorage,
  runningRoom,
  signIn,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const get = (path: string, player?: SignedIn) =>
  SELF.fetch(`${ORIGIN}${path}`, player ? { headers: { cookie: player.cookie } } : {});

async function read<T>(path: string, player: SignedIn): Promise<T> {
  const response = await get(path, player);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  return response.json<T>();
}

const stats = (player: SignedIn) => read('/api/me/stats', player);
const games = (player: SignedIn) =>
  read<{ open: unknown[]; finished: { gameId: string; opponent: string | null }[] }>(
    '/api/me/games',
    player,
  );

/** A saved game that `winner` (seat 0) won against `loser`. */
const save = (winner: SignedIn, loser: SignedIn, endedAt: number, gameId: string) =>
  saveGame(env.DB, {
    gameId,
    mode: 'express',
    startedAt: endedAt - 1000,
    endedAt,
    starter: 0,
    winner: 0,
    endReason: 'resign',
    hands: 1,
    seed: 'seed',
    rematchOf: null,
    playerIds: [winner.id, loser.id],
    bot: false,
    log: [],
  });

describe('GET /api/me/stats and /api/me/games', () => {
  it.each(['/api/me/stats', '/api/me/games'])('answer 401 without a session: %s', async (path) => {
    expect((await get(path)).status).toBe(401);
  });

  it('give a new player empty lists and null rates', async () => {
    const ana = await signIn();

    expect(await games(ana)).toEqual({
      open: [],
      finished: [],
      rematches: [],
      friendRequests: [],
      invites: [],
      searches: [],
    });
    expect(await stats(ana)).toMatchObject({
      total: { games: 0, wins: 0, losses: 0 },
      winRate: null,
      streak: null,
      medianTurnMs: null,
      milestonesPerHand: null,
      penaltyPerHand: null,
      hitsPerGame: null,
      winRateStarting: null,
      winRateSecond: null,
    });
  });

  it('show a game of the real room while it is open and when it is over', async () => {
    const room = await runningRoom();
    const [ana, bo] = room.players;
    const starter = room.creatorState.view.current;
    const open = (seat: number, opponent: string) => ({
      gameId: room.gameId,
      mode: 'express',
      openedAt: START,
      opponent,
      pace: 'live',
      yourTurn: seat === starter,
      endsAt: START + TURN_MS,
    });
    await vi.waitFor(async () => expect((await games(bo)).open).toEqual([open(1, 'Ana')]));
    expect((await games(ana)).open).toEqual([open(0, 'Bo')]);

    room.creator.send(JSON.stringify({ type: 'resign' }));
    await nextOf(room.creator, 'events');
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending).toMatchObject({ saved: true }),
    );
    await vi.waitFor(async () => expect((await games(bo)).open).toEqual([]));

    const finished = (won: boolean, opponent: string) => ({
      open: [],
      rematches: [],
      friendRequests: [],
      invites: [],
      searches: [],
      finished: [
        {
          gameId: room.gameId,
          mode: 'express',
          startedAt: START,
          endedAt: START,
          won,
          endReason: 'resign',
          opponent,
          friend: 'none',
        },
      ],
    });
    expect(await games(ana)).toEqual(finished(false, 'Bo'));
    expect(await games(bo)).toEqual(finished(true, 'Ana'));
    expect(await stats(ana)).toMatchObject({
      total: { games: 1, wins: 0, losses: 1 },
      winRate: 0,
      streak: { won: false, length: 1 },
    });
    expect(await stats(bo)).toMatchObject({
      total: { games: 1, wins: 1, losses: 0 },
      modes: { express: { games: 1, wins: 1, losses: 0 } },
      winRate: 1,
    });
  });

  it('name no opponent in an open game with one seat', async () => {
    const ana = await signIn();
    const row = { gameId: ana.id, playerId: ana.id, mode: 'flip', openedAt: Date.now() } as const;
    await claimOpenGame(env.DB, row);

    expect((await games(ana)).open).toEqual([
      {
        gameId: ana.id,
        mode: 'flip',
        openedAt: row.openedAt,
        opponent: null,
        pace: 'live',
        yourTurn: false,
        waits: 'link',
        endsAt: null,
      },
    ]);
  });

  it('show the new name of a renamed opponent, and null for a deleted one', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    await save(ana, bo, START, ana.id);

    await renamePlayer(env.DB, bo.id, 'Bobby');
    expect((await games(ana)).finished).toMatchObject([{ opponent: 'Bobby' }]);

    // What the removal of an account leaves of the player in a saved game.
    await env.DB.prepare('UPDATE game_players SET player_id = NULL WHERE player_id = ?')
      .bind(bo.id)
      .run();
    expect((await games(ana)).finished).toMatchObject([{ opponent: null }]);
    expect(await stats(ana)).toMatchObject({ total: { games: 1, wins: 1, losses: 0 } });
  });

  it('list the newest 50 of 60 games, newest first', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const ids = Array.from({ length: 60 }, (_, index) => `${ana.id}-${index}`);
    for (const [index, id] of ids.entries()) {
      await save(ana, bo, START + index, id);
    }

    const { finished } = await games(ana);

    expect(finished.map((game) => game.gameId)).toEqual(ids.slice(10).reverse());
    // The stats count every game.
    expect(await stats(ana)).toMatchObject({ total: { games: 60 }, winRateStarting: 1 });
  });
});
