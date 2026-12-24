// Makes the game of a match of Anytime searches, and the `Matchmaker`. Its
// instance `anytime` has an alarm that matches the searches that wait when
// nobody comes: a player with strikes is open to everybody after 24 hours. Its
// instance `live` holds the live searches (liveQueue.ts).

import { DurableObject } from 'cloudflare:workers';

import type { Env } from './env.js';
import { LiveQueue } from './liveQueue.js';
import { getPlayer } from './players.js';
import { notify } from './push.js';
import type { InitBody } from './room.js';
import {
  type SearchKey,
  type Waiting,
  allSearches,
  matchWaiting,
  nextOpening,
  rememberStrangers,
  undoMatch,
} from './searches.js';

/** How long the matchmaker waits to match again after a game could not be set
 *  up. */
export const MATCH_RETRY_MS = 60_000;

/** Asks the matchmaker to match the waiting searches at `at`. A failure is
 *  logged: the next search matches too. */
export async function wakeMatchmaker(env: Env, at: number): Promise<void> {
  try {
    const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('anytime'));
    await stub.fetch('https://matchmaker/wake', { method: 'POST', body: JSON.stringify({ at }) });
  } catch (error) {
    console.error('could not wake the matchmaker', error);
  }
}

/** Who asked for the match, and when; null for the matchmaker itself. */
export type Asker = { playerId: string; now: number } | null;

/** Creates the game of a match, dealt at once, with `match` in the order of the
 *  seats. `asker` is there to see it; the others are told. When the room cannot
 *  be set up, takes the match back and returns false. */
export async function openMatch(
  env: Env,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  id: DurableObjectId,
  key: SearchKey,
  match: [Waiting, Waiting],
  asker: Asker,
): Promise<boolean> {
  const gameId = id.toString();
  const { mode, race } = key;
  try {
    const players = await Promise.all(match.map(({ playerId }) => getPlayer(env.DB, playerId)));
    const [first, second] = players.map((player) => ({
      playerId: player!.id,
      name: player!.name,
    }));
    const init: InitBody = {
      mode,
      seats: [first!, second!],
      rematchOf: null,
      pace: 'relaxed',
      present: asker ? [asker.playerId] : [],
      ...(race && { race }),
    };
    const response = await env.GAME_ROOM.get(id).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify(init),
    });
    if (!response.ok) throw new Error(`the room answered ${response.status}`);
    for (const [seat, player] of [first!, second!].entries()) {
      if (player.playerId === asker?.playerId) continue;
      const from = seat === 0 ? second!.name : first!.name;
      ctx.waitUntil(notify(env, player.playerId, { kind: 'match', from, mode, race, gameId }));
    }
  } catch (error) {
    console.error('could not set up the matched game', error);
    // A search that only this request made goes with it: the player asks again.
    const restore = match.filter(
      ({ playerId, askedAt }) => playerId !== asker?.playerId || askedAt !== asker.now,
    );
    try {
      await undoMatch(env.DB, gameId, key, restore);
      await wakeMatchmaker(env, Date.now() + MATCH_RETRY_MS);
    } catch (undoError) {
      console.error('could not take the match back', undoError);
    }
    return false;
  }
  try {
    await rememberStrangers(env.DB, match[0].playerId, match[1].playerId);
  } catch (error) {
    console.error('could not remember the opponents', error);
  }
  return true;
}

export class Matchmaker extends DurableObject<Env> {
  private readonly live = new LiveQueue(this.ctx, this.env);

  /** The upgrade of a live search, or `POST /wake`: sets the alarm to `at`,
   *  unless it fires sooner. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return this.live.connect(request);
    }
    const { at } = await request.json<{ at: number }>();
    await this.wake(at);
    return new Response(null, { status: 204 });
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    await this.live.close(ws, code);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.live.close(ws);
  }

  private async wake(at: number): Promise<void> {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || at < set) await this.ctx.storage.setAlarm(at);
  }

  /** Matches what can be matched now. A failure of D1 throws, so that the alarm
   *  runs again. */
  override async alarm(): Promise<void> {
    if (this.ctx.id.equals(this.env.MATCHMAKER.idFromName('live'))) {
      return this.live.round();
    }
    const now = Date.now();
    for (const key of await allSearches(this.env.DB, now)) {
      const id = this.env.GAME_ROOM.newUniqueId();
      const match = await matchWaiting(this.env.DB, key, id.toString(), now);
      if (match) await openMatch(this.env, this.ctx, id, key, match, null);
    }
    const next = await nextOpening(this.env.DB, now);
    if (next !== null) await this.wake(next);
  }
}
