import { runDurableObjectAlarm } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type PlayerIndex, faceOf, other } from '@milestones/engine';
import { type ViewerEvent } from '@milestones/protocol';

import { KEEP_FINISHED_MS } from '../src/clock.js';

import { TURN_MS, dealtRoom, nextOf, readLog, readStorage, setClock } from './helpers.js';

type Room = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Room['creator'];

afterEach(() => {
  vi.restoreAllMocks();
});

/** Reads the `events` and the `state` that every change sends to a client. */
async function nextChange(client: Client) {
  const { events } = await nextOf(client, 'events');
  const state = await nextOf(client, 'state');
  return { events, state };
}

/** Moves the clock past the turn deadline, fires the alarm and reads what
 *  both clients were sent. */
async function expireTurn({ stub, creator, guest }: Room) {
  const now = (await readStorage(stub)).game!.deadline! + 1;
  setClock(now);
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  const change = await nextChange(creator);
  await nextChange(guest);
  return { ...change, now };
}

const timeoutOf = (events: ViewerEvent[]) => events.find((event) => event.type === 'timedOut');

describe('the live turn timer', () => {
  it('starts with the deal', async () => {
    setClock(1_900_000_000_000);
    const { stub, creatorState, guestState } = await dealtRoom();

    const deadline = 1_900_000_000_000 + TURN_MS;
    expect(creatorState).toMatchObject({ deadline, paused: false });
    expect(guestState).toMatchObject({ deadline, paused: false });
    expect((await readStorage(stub)).alarm).toBe(deadline);
  });

  it('keeps the deadline within a turn, renews it for the next and clears it at the end', async () => {
    setClock(1_900_000_000_000);
    const room = await dealtRoom();
    const current: PlayerIndex = room.creatorState.view.current;
    const player = [room.creator, room.guest][current]!;
    const read = async () => {
      const change = await nextChange(player);
      await nextChange(current === 0 ? room.guest : room.creator);
      return change.state.deadline;
    };

    setClock(1_900_000_005_000);
    player.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    expect(await read()).toBe(1_900_000_000_000 + TURN_MS);

    const { hand } = (await readStorage(room.stub)).game!.state.players[current];
    const card = hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
    player.send(JSON.stringify({ type: 'discard', cardId: card.id }));
    expect(await read()).toBe(1_900_000_005_000 + TURN_MS);
    expect((await readStorage(room.stub)).alarm).toBe(1_900_000_005_000 + TURN_MS);

    player.send(JSON.stringify({ type: 'resign' }));
    expect(await read()).toBeNull();
    // Once the game is saved, only the deletion of the room is left.
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).alarm).toBe(1_900_000_005_000 + KEEP_FINISHED_MS),
    );
  });

  it('changes nothing when the alarm fires before the deadline', async () => {
    const { stub } = await dealtRoom();
    const before = await readStorage(stub);

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await readStorage(stub)).toEqual(before);
  });

  it('plays the timeout move when the turn runs out', async () => {
    const room = await dealtRoom();
    const current = room.creatorState.view.current;

    const { events, state, now } = await expireTurn(room);

    expect(timeoutOf(events)).toEqual({ type: 'timedOut', player: current, count: 1 });
    expect((await readLog(room.stub)).at(-1)).toMatchObject({
      type: 'timeout',
      seat: current,
      events: expect.arrayContaining([{ type: 'timedOut', player: current, count: 1 }]),
    });
    // A discarded Block gives the same player the next turn.
    const blocked = events.some((event) => event.type === 'turnSkipped');
    expect(state.view).toMatchObject({
      current: blocked ? current : other(current),
      step: 'draw',
    });
    expect(state.deadline).toBe(now + TURN_MS);
    const stored = await readStorage(room.stub);
    expect(stored.game!.deadline).toBe(now + TURN_MS);
    expect(stored.alarm).toBe(now + TURN_MS);
  });

  it('forfeits the game after three timeouts in a row by one seat', async () => {
    const room = await dealtRoom();
    let change = await expireTurn(room);
    // At most five turns: the seats alternate unless a Block repeats one.
    for (let turn = 1; turn < 5 && change.state.view.status === 'playing'; turn++) {
      change = await expireTurn(room);
    }

    const last = timeoutOf(change.events)!;
    expect(last).toMatchObject({ count: 3 });
    const winner = other((last as Extract<ViewerEvent, { type: 'timedOut' }>).player);
    expect(change.state).toMatchObject({
      view: { status: 'finished', winner, endReason: 'timeout-forfeit' },
      deadline: null,
    });
    for (const client of [room.creator, room.guest]) {
      expect(await nextOf(client, 'gameOver')).toMatchObject({
        winner,
        endReason: 'timeout-forfeit',
      });
    }
    await vi.waitFor(async () => {
      const { room: stored, alarm } = await readStorage(room.stub);
      expect(alarm).toBe(stored.ending!.endedAt + KEEP_FINISHED_MS);
    });
  });
});
