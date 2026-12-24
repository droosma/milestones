// The messages of a game of two, recorded before the server took any number of
// seats: a page that is open during a deploy must go on.
import { afterEach, expect, it, vi } from 'vitest';

import { chooseAction, recall } from '@milestones/engine';

import { START, connectAs, createRoom, nextOf, setClock, signIn } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

type Client = Awaited<ReturnType<typeof connectAs>>;

/** Reads `client` until the state that follows a move. */
async function stateAfter(client: Client) {
  for (;;) {
    const message = await client.next();
    if (message.type === 'state') {
      return message;
    }
  }
}

async function digest(client: Client, gameId: string): Promise<string> {
  const frames = client.frames.join('\n').replaceAll(gameId, 'GAME');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(frames));
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0'));
  return `${client.frames.length} frames, ${hex.join('')}`;
}

it('sends the recorded messages', async () => {
  setClock(START);
  const { gameId, host } = await createRoom();
  const creator = await connectAs(gameId, host);
  creator.join();
  await nextOf(creator, 'joined');
  const guest = await connectAs(gameId, await signIn('Bo'));
  // The seed and the coin toss of the deal.
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    new Uint8Array(array!.buffer).fill(7);
    return array;
  });
  guest.join();
  await nextOf(guest, 'joined');
  const clients = [creator, guest] as const;
  const states = [await stateAfter(creator), await stateAfter(guest)];
  random.mockRestore();

  // Into the second hand, with the bot choosing for both.
  let moves = 0;
  while (states[0]!.view.handNumber < 2 || moves % 10 !== 0) {
    const seat = states[0]!.view.current;
    const { view } = states[seat]!;
    const intent = chooseAction(view, 'normal', recall(view, 'recorded', []));
    clients[seat as 0 | 1].send(JSON.stringify(intent));
    states[0] = await stateAfter(creator);
    states[1] = await stateAfter(guest);
    moves += 1;
  }

  creator.send(JSON.stringify({ type: 'react', reaction: 'clap' }));
  await nextOf(creator, 'reaction');
  await nextOf(guest, 'reaction');
  guest.send(JSON.stringify({ type: 'resign' }));
  for (const client of clients) {
    await stateAfter(client);
    await nextOf(client, 'gameOver');
  }
  creator.send(JSON.stringify({ type: 'rematch' }));
  await nextOf(creator, 'gameOver');
  await nextOf(guest, 'gameOver');

  expect([await digest(creator, gameId), await digest(guest, gameId)]).toMatchInlineSnapshot(`
    [
      "47 frames, 11c345f7135148a569c90d96e2bbb67f217d1aabae52975cde20d6c2993c6794",
      "47 frames, 83523f87b611ed500ddc01e2d35d25e7155106f54b7fef5e86ff9113be2db55f",
    ]
  `);
});
