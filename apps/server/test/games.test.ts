import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { applyAction, chooseAction, newGame, viewFor } from '@milestones/engine';

import { type FinishedGame, readLog, saveGame } from '../src/games.js';
import type { LoggedEntry } from '../src/storage.js';
import { summarize as summarizeSeats } from '../src/summary.js';
import { signIn } from './helpers.js';
import type { SeatSummary } from '@milestones/protocol';

const summarize = (log: Parameters<typeof summarizeSeats>[0]) =>
  summarizeSeats(log, 2) as [SeatSummary, SeatSummary];

/** A whole Standard game of two bots, with the log that its room would keep. */
function botGame() {
  const seed = 'games';
  let state = newGame('standard', seed, 1);
  let at = 1_900_000_000_000;
  const log: LoggedEntry[] = [{ at, entry: { type: 'deal', starter: 1 } }];
  while (state.status === 'playing' && log.length < 20_000) {
    const seat = state.current;
    const intent = chooseAction(viewFor(state, seat));
    const applied = applyAction(state, seat, intent);
    if (!applied.ok) {
      throw new Error(applied.error);
    }
    state = applied.value.state;
    // Uneven times, which compress less well than a fixed step.
    at += 500 + ((log.length * 7919) % 9000);
    log.push({ at, entry: { type: 'move', seat, intent, events: applied.value.events } });
  }
  return { seed, state, log };
}

const played = botGame();

async function finishedGame(changes: Partial<FinishedGame> = {}): Promise<FinishedGame> {
  const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
  const { seed, state, log } = played;
  return {
    gameId: crypto.randomUUID(),
    mode: 'standard',
    startedAt: log[0]!.at,
    endedAt: log.at(-1)!.at,
    starter: 1,
    winner: state.winner!,
    endReason: state.endReason!,
    hands: state.handNumber,
    seed,
    rematchOf: crypto.randomUUID(),
    playerIds: [ana.id, bo.id],
    bot: false,
    log,
    ...changes,
  };
}

const gameRows = async (gameId: string) =>
  (await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).all()).results;

const playerRows = async (gameId: string) =>
  (
    await env.DB.prepare('SELECT * FROM game_players WHERE game_id = ? ORDER BY seat')
      .bind(gameId)
      .all()
  ).results;

describe('the finished games', () => {
  it('reads back every column and the log', async () => {
    const game = await finishedGame();

    await saveGame(env.DB, game);

    expect(await gameRows(game.gameId)).toEqual([
      {
        id: game.gameId,
        mode: 'standard',
        started_at: game.startedAt,
        ended_at: game.endedAt,
        starter: 1,
        winner: game.winner,
        end_reason: 'completed',
        bot: 0,
        relaxed: 0,
        level: null,
        race: 0,
        players: 2,
        hands: game.hands,
        seed: game.seed,
        rematch_of: game.rematchOf,
        log: expect.anything(),
      },
    ]);
    const summaries = summarize(game.log);
    expect(await playerRows(game.gameId)).toEqual(
      ([0, 1] as const).map((seat) => ({
        game_id: game.gameId,
        seat,
        player_id: game.playerIds[seat],
        ended_at: game.endedAt,
        won: seat === game.winner ? 1 : 0,
        summary: JSON.stringify(summaries[seat]),
      })),
    );
    expect(await readLog(env.DB, game.gameId)).toEqual(game.log);
  });

  it('changes nothing when a game is saved again', async () => {
    const game = await finishedGame({ rematchOf: null });
    await saveGame(env.DB, game);
    const before = [await gameRows(game.gameId), await playerRows(game.gameId)];

    await saveGame(env.DB, { ...game, endedAt: game.endedAt + 1, log: game.log.slice(0, 1) });

    expect(before.map((rows) => rows.length)).toEqual([1, 2]);
    expect([await gameRows(game.gameId), await playerRows(game.gameId)]).toEqual(before);
  });

  it('stores a player whose account is gone as NULL', async () => {
    const bo = await signIn('Bo');
    const game = await finishedGame({ playerIds: [crypto.randomUUID(), bo.id] });

    await saveGame(env.DB, game);

    expect(await gameRows(game.gameId)).toHaveLength(1);
    expect((await playerRows(game.gameId)).map((row) => row.player_id)).toEqual([null, bo.id]);
  });

  it('gives no log for a game that was not saved', async () => {
    expect(await readLog(env.DB, 'no-such-game')).toBeNull();
  });

  it('keeps the compressed log of a Standard bot game under 200 KB', async () => {
    const game = await finishedGame();
    await saveGame(env.DB, game);

    const row = await env.DB.prepare('SELECT length(log) AS size FROM games WHERE id = ?')
      .bind(game.gameId)
      .first<{ size: number }>();
    const plain = new TextEncoder().encode(JSON.stringify(game.log)).length;
    console.log(
      `Standard bot game: ${game.log.length} entries, ${game.hands} hands, ` +
        `${plain} bytes of JSON, ${row!.size} bytes compressed`,
    );

    expect(game.endReason).toBe('completed');
    expect(row!.size).toBeLessThan(200 * 1024);
  });
});
