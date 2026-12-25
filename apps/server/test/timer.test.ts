import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { faceOf } from '@milestones/engine';

import { CLAIM_QUIET_MS, IDLE_GAME_MS, KEEP_FINISHED_MS } from '../src/clock.js';
import { RENEW_AFTER_MS, listOpenGames } from '../src/openGames.js';
import { replay } from '../src/replay.js';
import { listEvents } from '../src/storage.js';

import {
  type SignedIn,
  START,
  TURN_MS,
  connectAs,
  createRoom,
  nextOf,
  readLog,
  readStorage,
  rejoin,
  runningRoom,
  setClock,
  getGame,
} from './helpers.js';

type Room = Awaited<ReturnType<typeof runningRoom>>;
type Client = Room['creator'];

afterEach(() => {
  vi.restoreAllMocks();
});

/** Reads the `events` and the `state` that every move sends to a client. */
async function nextChange(client: Client) {
  const { events } = await nextOf(client, 'events');
  const state = await nextOf(client, 'state');
  return { events, state };
}

const claim = (client: Client) => client.send(JSON.stringify({ type: 'claimTimeout' }));

/** Sends a move of the player on turn and returns what the other one sees. */
async function move({ onTurn, waiting }: Room, intent: object) {
  onTurn.client.send(JSON.stringify(intent));
  await nextChange(onTurn.client);
  return (await nextChange(waiting.client)).state;
}

const draw = (room: Room) => move(room, { type: 'draw', source: 'pile' });

async function discard(room: Room) {
  const { hand } = (await readStorage(room.stub)).game!.state.players[room.onTurn.seat]!;
  const card = hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
  return move(room, { type: 'discard', cardId: card.id });
}

/** Claims and expects a refusal that changes nothing. */
async function expectRefused(room: Room, client: Client, code: string) {
  const before = await readStorage(room.stub);
  claim(client);
  expect(await nextOf(client, 'error')).toMatchObject({ code });
  expect(await readStorage(room.stub)).toEqual(before);
  expect(before.game!.state.status).toBe('playing');
}

async function expectForfeit(room: Room, client: Client) {
  const { seat } = room.waiting;
  const { events, state } = await nextChange(client);
  expect(events).toEqual([{ type: 'gameEnded', winner: seat }]);
  expect(state).toMatchObject({
    view: { status: 'finished', winner: seat, endReason: 'timeout-forfeit' },
    deadline: null,
  });
  expect(await nextOf(client, 'gameOver')).toMatchObject({
    winner: seat,
    endReason: 'timeout-forfeit',
  });
}

describe('the live turn timer', () => {
  it('starts with the deal, and the alarm waits for a day without a move', async () => {
    const { stub, creatorState, guestState } = await runningRoom();

    expect(TURN_MS).toBe(60_000);
    expect(creatorState.deadline).toBe(START + TURN_MS);
    expect(guestState.deadline).toBe(START + TURN_MS);
    expect((await readStorage(stub)).alarm).toBe(START + IDLE_GAME_MS);
  });

  it('keeps the deadline within a turn and renews it for the next', async () => {
    const room = await runningRoom();

    setClock(START + 5_000);
    expect((await draw(room)).deadline).toBe(START + TURN_MS);
    expect((await discard(room)).deadline).toBe(START + 5_000 + TURN_MS);
    expect((await readStorage(room.stub)).alarm).toBe(START + 5_000 + IDLE_GAME_MS);
  });

  it('changes nothing by itself when the time is over, and the player plays on', async () => {
    const room = await runningRoom();
    const before = await readStorage(room.stub);

    setClock(START + 61_000);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    expect(await readStorage(room.stub)).toEqual(before);
    expect(await readLog(room.stub)).toMatchObject([{ type: 'deal' }]);
    expect((await draw(room)).view).toMatchObject({ status: 'playing', step: 'play' });
    expect((await discard(room)).deadline).toBe(START + 61_000 + TURN_MS);
  });

  it('tells a player who comes back after the time is over when it was', async () => {
    const room = await runningRoom();
    setClock(START + 10 * 60_000);

    const again = await rejoin(room.gameId, room.waiting.player);

    expect(again.state.deadline).toBe(START + TURN_MS);
  });
});

describe('claimTimeout', () => {
  it('is refused before the 60 seconds are over', async () => {
    const room = await runningRoom();
    setClock(START + 59_000);

    await expectRefused(room, room.waiting.client, 'claim-too-early');
  });

  it('is refused on the own turn', async () => {
    const room = await runningRoom();
    setClock(START + 61_000);

    await expectRefused(room, room.onTurn.client, 'claim-own-turn');
  });

  it('is refused after a move that came first and ended the turn', async () => {
    const room = await runningRoom();
    setClock(START + 61_000);
    await draw(room);
    const state = await discard(room);

    // A discarded Block gives the same player the next turn, else it is the
    // turn of the claimer now.
    const code = state.view.current === room.waiting.seat ? 'claim-own-turn' : 'claim-too-early';
    await expectRefused(room, room.waiting.client, code);
  });

  it('is refused after a late move, which gives 60 new seconds', async () => {
    const room = await runningRoom();
    setClock(START + 61_000);
    expect((await draw(room)).deadline).toBe(START + 61_000 + TURN_MS);

    await expectRefused(room, room.waiting.client, 'claim-too-early');

    setClock(START + 61_000 + TURN_MS);
    claim(room.waiting.client);
    await expectForfeit(room, room.waiting.client);
  });

  it('is refused right after a move at the end of the time', async () => {
    const room = await runningRoom();
    setClock(START + 59_000);
    expect((await draw(room)).deadline).toBe(START + 59_000 + CLAIM_QUIET_MS);

    setClock(START + 61_000);
    await expectRefused(room, room.waiting.client, 'claim-too-early');
  });

  it('is refused before the deal', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    const before = await readStorage(stub);

    claim(creator);

    expect(await nextOf(creator, 'error')).toMatchObject({ code: 'not-started' });
    expect(await readStorage(stub)).toEqual(before);
  });

  it('is refused after the end', async () => {
    const room = await runningRoom();
    room.onTurn.client.send(JSON.stringify({ type: 'resign' }));
    await nextChange(room.waiting.client);
    await nextOf(room.waiting.client, 'gameOver');

    claim(room.waiting.client);

    expect(await nextOf(room.waiting.client, 'error')).toMatchObject({ code: 'game-over' });
  });

  it('ends the game after 60 seconds with a win and a strike', async () => {
    const room = await runningRoom();
    setClock(START + 61_000);

    claim(room.waiting.client);

    await expectForfeit(room, room.waiting.client);
    await expectForfeit(room, room.onTurn.client);
    expect((await readLog(room.stub)).at(-1)).toMatchObject({
      type: 'forfeit',
      seat: room.onTurn.seat,
    });
    await vi.waitFor(async () => {
      expect((await readStorage(room.stub)).alarm).toBe(START + 61_000 + KEEP_FINISHED_MS);
    });
    const saved = await env.DB.prepare('SELECT end_reason, winner FROM games WHERE id = ?')
      .bind(room.gameId)
      .first();
    expect(saved).toEqual({ end_reason: 'timeout-forfeit', winner: room.waiting.seat });
    const rebuilt = await runInDurableObject(room.stub, async (_room, state) => {
      const { seed, state: final } = (await getGame(state.storage))!;
      const log = listEvents(state.storage).map((row) => row.entry);
      return { replayed: replay('express', seed, log), final };
    });
    expect(rebuilt.replayed).toEqual({ ok: true, value: rebuilt.final });
  });

  it('works while the other player is disconnected', async () => {
    const room = await runningRoom();
    room.onTurn.client.close();
    await nextOf(room.waiting.client, 'state');
    setClock(START + 61_000);

    claim(room.waiting.client);

    await expectForfeit(room, room.waiting.client);
  });
});

describe('a game without a move for 24 hours', () => {
  const openOf = async ({ id }: SignedIn) =>
    (await listOpenGames(env.DB, id, Date.now())).map((row) => row.gameId);

  async function expectGone({ gameId, stub, players }: Room) {
    await runInDurableObject(stub, async (_room, state) => {
      expect((await state.storage.list()).size).toBe(0);
      expect(await state.storage.getAlarm()).toBeNull();
    });
    expect(
      await env.DB.prepare('SELECT 1 FROM games WHERE id = ?').bind(gameId).first(),
    ).toBeNull();
    expect([await openOf(players[0]), await openOf(players[1])]).toEqual([[], []]);
  }

  it('is gone, saves nothing and frees both places', async () => {
    const room = await runningRoom();
    setClock(START + IDLE_GAME_MS - 1);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);
    expect([await openOf(room.players[0]!), await openOf(room.players[1]!)]).toEqual([
      [room.gameId],
      [room.gameId],
    ]);

    setClock(START + IDLE_GAME_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    expect(await room.waiting.client.next()).toMatchObject({ type: 'error', code: 'expired' });
    await expectGone(room);
  });

  it.each(['claimTimeout', 'draw'])('ends before a %s that beats the alarm', async (type) => {
    const room = await runningRoom();
    setClock(START + IDLE_GAME_MS);

    room.waiting.client.send(JSON.stringify({ type, source: 'pile' }));

    expect(await room.waiting.client.next()).toMatchObject({ type: 'error', code: 'expired' });
    await vi.waitFor(() => expectGone(room));
  });

  it('renews the places again with the next move after a failed renewal', async () => {
    const room = await runningRoom();
    const later = START + RENEW_AFTER_MS + 1;
    setClock(later);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await env.DB.prepare('ALTER TABLE open_games RENAME TO open_games_away').run();
    await draw(room);
    await vi.waitFor(async () => {
      expect(logged).toHaveBeenCalled();
      expect((await readStorage(room.stub)).game!.openRenewedAt).toBeUndefined();
    });
    await env.DB.prepare('ALTER TABLE open_games_away RENAME TO open_games').run();

    await discard(room);

    await vi.waitFor(async () => {
      setClock(later + IDLE_GAME_MS - 1);
      expect(await openOf(room.players[0]!)).toEqual([room.gameId]);
    });
  });

  it('keeps the places of a game with moves for as long as the room', async () => {
    const room = await runningRoom();
    const later = START + RENEW_AFTER_MS + 1;
    setClock(later);
    await draw(room);

    await vi.waitFor(async () => {
      setClock(later + IDLE_GAME_MS - 1);
      expect(await openOf(room.players[0]!)).toEqual([room.gameId]);
      expect(await openOf(room.players[1]!)).toEqual([room.gameId]);
    });
  });
});
