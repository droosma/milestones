import { DurableObject } from 'cloudflare:workers';

import type { ProfileId } from '@milestones/engine';

import type { Env } from './env.js';
import { type Seat, createEventsTable, getRoom, putRoom } from './storage.js';

/** How long a new room waits for the second player before it expires. */
export const JOIN_TIMEOUT_MS = 10 * 60 * 1000;

/** The body of the internal `POST /init`, sent only by the Worker. */
export type InitRequest = {
  mode: ProfileId;
  name: string;
  token: string;
};

const emptySeat = (): Seat => ({ token: null, name: null, connected: false, graceUsed: false });

export class GameRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    createEventsTable(ctx.storage);
  }

  override async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method !== 'POST' || pathname !== '/init') {
      return new Response('Not found', { status: 404 });
    }
    const { mode, name, token } = await request.json<InitRequest>();
    const createdAt = Date.now();
    await putRoom(this.ctx.storage, {
      gameId: this.ctx.id.toString(),
      mode,
      createdAt,
      seats: [{ ...emptySeat(), token, name }, emptySeat()],
      rematchOf: null,
      rematchVotes: [false, false],
      rematchGameId: null,
    });
    await this.ctx.storage.setAlarm(createdAt + JOIN_TIMEOUT_MS);
    return new Response(null, { status: 204 });
  }

  /** Expires a room that nobody joined: all of its storage is deleted. */
  override async alarm(): Promise<void> {
    const room = await getRoom(this.ctx.storage);
    if (room && room.seats[1].token === null) {
      await this.ctx.storage.deleteAll();
    }
  }
}
