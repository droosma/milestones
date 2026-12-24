// The open rematch requests on D1 (migrations/0004_rematch_invites.sql). A row
// only shows a request to the player who is asked: the finished room decides
// about the rematch.

import type { ProfileId } from '@milestones/engine';
import type { RematchItem } from '@milestones/protocol';

import { REMATCH_TTL_MS } from './clock.js';

export type RematchInvite = {
  gameId: string;
  askerId: string;
  askedId: string;
  mode: ProfileId;
  askedAt: number;
};

/** Stores the request of a finished game in place of an earlier one, and
 *  removes every request that is over. */
export async function putRematchInvite(
  db: D1Database,
  { gameId, askerId, askedId, mode, askedAt }: RematchInvite,
): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM rematch_invites WHERE asked_at <= ?').bind(askedAt - REMATCH_TTL_MS),
    db
      .prepare(
        `INSERT OR REPLACE INTO rematch_invites (game_id, asker_id, asked_id, mode, asked_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(gameId, askerId, askedId, mode, askedAt),
  ]);
}

export async function removeRematchInvite(db: D1Database, gameId: string): Promise<void> {
  await db.prepare('DELETE FROM rematch_invites WHERE game_id = ?').bind(gameId).run();
}

/** The requests that wait for the answer of the player at `now`, newest first. */
export async function listRematchItems(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<RematchItem[]> {
  const { results } = await db
    .prepare(
      `SELECT invite.game_id AS gameId, invite.mode, players.name AS opponent,
         invite.asked_at + ?1 AS endsAt, games.relaxed
       FROM rematch_invites invite JOIN players ON players.id = invite.asker_id
       LEFT JOIN games ON games.id = invite.game_id
       WHERE invite.asked_id = ?2 AND invite.asked_at > ?3 - ?1
       ORDER BY invite.asked_at DESC, invite.game_id`,
    )
    .bind(REMATCH_TTL_MS, playerId, now)
    .all<Omit<RematchItem, 'pace'> & { relaxed: number | null }>();
  return results.map(({ relaxed, ...item }) => ({
    ...item,
    ...(relaxed === 1 && { pace: 'relaxed' as const }),
  }));
}
