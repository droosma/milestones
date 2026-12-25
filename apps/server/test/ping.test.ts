import { env } from 'cloudflare:workers';
import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import { PING, PONG } from '@milestones/protocol';

import { ORIGIN, dealtRoom, readLog, readStorage, signIn } from './helpers.js';

/** The frames that the server sends on a socket, as they are. */
async function open(path: string, cookie: string) {
  const response = await SELF.fetch(`${ORIGIN}${path}`, {
    headers: { Upgrade: 'websocket', Origin: ORIGIN, cookie },
  });
  const ws = response.webSocket!;
  const frames: string[] = [];
  ws.addEventListener('message', (event) => {
    frames.push(event.data as string);
  });
  ws.accept();
  return { ws, frames };
}

describe('a ping', () => {
  it('gets a pong in a game, and changes nothing in the room', async () => {
    const { gameId, host, stub } = await dealtRoom();
    const before = [await readStorage(stub), await readLog(stub)];
    const { ws, frames } = await open(`/api/games/${gameId}`, host.cookie);

    ws.send(PING);

    // Also before a join, where any other message is refused.
    await expect.poll(() => frames).toEqual([PONG]);
    expect([await readStorage(stub), await readLog(stub)]).toEqual(before);
  });

  it('gets a pong in a live search', async () => {
    const ana = await signIn('Ana');
    const { ws, frames } = await open('/api/search/live?mode=express', ana.cookie);
    await expect.poll(() => frames.length).toBe(1);

    ws.send(PING);

    await expect.poll(() => frames[1]).toBe(PONG);
    expect(JSON.parse(frames[0]!)).toMatchObject({ type: 'searching', pings: true });
    ws.close(1000);
    await env.DB.prepare('DELETE FROM searches').run();
  });
});
