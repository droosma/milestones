import { SELF } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ReactionId } from '@milestones/protocol';

import {
  ORIGIN,
  START,
  connect,
  connectAs,
  createRoom,
  nextOf,
  readLog,
  readStorage,
  runningRoom,
  setClock,
  signIn,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

type Room = Awaited<ReturnType<typeof runningRoom>>;
type Client = Room['creator'];

const react = (client: Client, reaction: string = 'clap') =>
  client.send(JSON.stringify({ type: 'react', reaction }));

/** The next message of the client is the error to a bad message, so nothing
 *  else came before it: the room handles the messages of one socket in order. */
async function nothingElse(client: Client) {
  client.send('nonsense');
  const message = await client.next();
  expect(message.type).toBe('error');
}

async function received(clients: Client[], from: 0 | 1, reaction: ReactionId = 'clap') {
  for (const client of clients) {
    expect(await nextOf(client, 'reaction')).toEqual({ type: 'reaction', from, reaction });
  }
}

describe('reactions', () => {
  it('reaches both players, from either turn, and changes nothing of the game', async () => {
    const { creator, guest, stub, onTurn, waiting } = await runningRoom();
    const before = await readStorage(stub);
    const log = await readLog(stub);

    react(onTurn.client, 'party');
    await received([creator, guest], onTurn.seat as 0 | 1, 'party');
    react(waiting.client, 'wave');
    await received([creator, guest], waiting.seat as 0 | 1, 'wave');

    expect(await readStorage(stub)).toEqual(before);
    expect(await readLog(stub)).toEqual(log);
  });

  it('refuses an unknown id and sends nothing to the other player', async () => {
    const { creator, guest } = await runningRoom();
    react(creator, 'boo');
    expect((await nextOf(creator, 'error')).code).toBe('bad-message');
    await nothingElse(guest);
  });

  it('drops a second one within a second and the eleventh within a minute', async () => {
    const { creator, guest } = await runningRoom();
    let now = START;
    react(creator);
    await received([creator, guest], 0);
    setClock(START + 999);
    react(creator);
    await nothingElse(creator);
    // The limits count for each player.
    react(guest);
    await received([creator, guest], 1);

    for (let count = 2; count <= 10; count += 1) {
      setClock((now += 1000));
      react(creator);
      await received([creator, guest], 0);
    }
    setClock(now + 1000);
    react(creator);
    await nothingElse(creator);
    await nothingElse(guest);

    setClock(START + 60_000);
    react(creator);
    await received([creator, guest], 0);
  });

  it('keeps the limit for a new socket of the player, which alone is reached', async () => {
    const { creator, guest, gameId, host } = await runningRoom();
    react(creator);
    await received([creator, guest], 0);

    const second = await connectAs(gameId, host);
    second.join();
    await nextOf(second, 'joined');
    await nextOf(second, 'state');
    expect(await creator.closed).toBe(4000);

    react(second);
    await nothingElse(second);
    react(guest);
    await received([second, guest], 1);
  });

  it('does nothing for a socket without a seat or before the deal', async () => {
    const { gameId, host, stub } = await createRoom();
    const stranger = await connect(gameId, { cookie: (await signIn('Cy')).cookie });
    react(stranger);
    expect((await nextOf(stranger, 'error')).code).toBe('not-joined');

    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    react(creator);
    await nothingElse(creator);
    expect((await readStorage(stub)).game).toBeUndefined();
  });

  it('works after the end, and shows each player when the other leaves', async () => {
    const { creator, guest, gameId, players } = await runningRoom();
    creator.send(JSON.stringify({ type: 'resign' }));
    for (const client of [creator, guest]) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
      await nextOf(client, 'gameOver');
    }
    react(guest, 'think');
    await received([creator, guest], 1, 'think');

    guest.close();
    expect((await nextOf(creator, 'state')).seats[1]!.connected).toBe(false);

    const back = await connectAs(gameId, players[1]);
    back.join();
    await nextOf(back, 'joined');
    await nextOf(back, 'state');
    expect((await nextOf(creator, 'state')).seats[1]!.connected).toBe(true);
  });

  it('is not passed on in a game against the bot', async () => {
    const host = await signIn('Ana');
    const response = await SELF.fetch(`${ORIGIN}/api/games`, {
      method: 'POST',
      headers: { cookie: host.cookie, origin: ORIGIN },
      body: JSON.stringify({ mode: 'express', opponent: 'bot' }),
    });
    const { gameId } = await response.json<{ gameId: string }>();
    const client = await connectAs(gameId, host);
    client.join();
    await nextOf(client, 'joined');
    await nextOf(client, 'state');
    react(client);
    client.send('nonsense');
    // The bot may move in between; no reaction comes before the answer.
    let message = await client.next();
    while (message.type !== 'error') {
      expect(message.type).not.toBe('reaction');
      message = await client.next();
    }
  });
});
