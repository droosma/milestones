// Who of the friends of a player is online (DESIGN.md section 7). D1 keeps the
// time of the last sign of life of a player (migrations/0014_presence.sql); the
// state is worked out when a friend asks, and no reply holds the time.

import type { Presence } from '@milestones/protocol';

import type { Env } from './env.js';
import type { PlayingBody } from './room.js';

/** A player is online while their last sign of life is younger than this. */
export const ONLINE_MS = 90_000;

/** A sign of life is written when the stored one is at least this old. */
export const SIGN_EVERY_MS = 60_000;

/** The request header by which a visible page gives a sign of life. Another site
 *  cannot send it with the player's cookie. */
export const VISIBLE_HEADER = 'X-Milestones-Visible';

/** Stores that the player is there now, at most once in `SIGN_EVERY_MS`, and
 *  not while they do not show it. One statement checks and writes. */
export async function signOfLife(db: D1Database, playerId: string, now: number): Promise<void> {
  await db
    .prepare(
      `UPDATE players SET seen_at = ?2
       WHERE id = ?1 AND show_online = 1 AND (seen_at IS NULL OR seen_at <= ?3)`,
    )
    .bind(playerId, now, now - SIGN_EVERY_MS)
    .run();
}

/** Turns "Show friends when I am online" on or off. Off keeps no time. False
 *  when there is no such player. */
export async function setShowOnline(
  db: D1Database,
  playerId: string,
  on: boolean,
): Promise<boolean> {
  const { meta } = await db
    .prepare(`UPDATE players SET show_online = ?2, seen_at = iif(?2, seen_at, NULL) WHERE id = ?1`)
    .bind(playerId, on ? 1 : 0)
    .run();
  return meta.changes > 0;
}

/** Whether the player is connected to the running live game of that room. */
async function playing(env: Env, gameId: string, playerId: string): Promise<boolean> {
  try {
    const body: PlayingBody = { playerId };
    const room = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
    const response = await room.fetch('https://room/playing', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch (error) {
    console.error('could not ask the room', error);
    return false;
  }
}

/** The state of each friend of the player who is online at `now`, by the id of
 *  the friendship. A friend who is away, or does not show it, is not in it. */
export async function friendPresence(
  env: Env,
  playerId: string,
  now: number,
): Promise<Map<string, Presence>> {
  // One row for each live game of an online friend, or one without a game.
  const { results } = await env.DB.prepare(
    `SELECT friendships.id, players.id AS friendId, open_games.game_id AS gameId
     FROM friendships
     JOIN players ON players.id =
       iif(friendships.asker_id = ?1, friendships.asked_id, friendships.asker_id)
     LEFT JOIN open_games ON open_games.player_id = players.id
       AND open_games.bot = 0 AND open_games.relaxed = 0
     WHERE (friendships.asker_id = ?1 OR friendships.asked_id = ?1)
       AND friendships.state = 'friends'
       AND players.show_online = 1 AND players.seen_at > ?2`,
  )
    .bind(playerId, now - ONLINE_MS)
    .all<{ id: string; friendId: string; gameId: string | null }>();
  const states = new Map<string, Presence>(results.map(({ id }) => [id, 'online']));
  await Promise.all(
    results.map(async ({ id, friendId, gameId }) => {
      if (gameId !== null && (await playing(env, gameId, friendId))) states.set(id, 'in-game');
    }),
  );
  return states;
}
