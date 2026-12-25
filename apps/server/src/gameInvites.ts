// The open invites of a friend to a game on D1 (migrations/0007_game_invites.sql).
// A row only shows an invite to the player who is asked: the waiting room decides
// who may sit.

import type { InviteItem } from '@milestones/protocol';

import { INVITE_TTL_MS, RELAXED_INVITE_TTL_MS } from './clock.js';
import { type RematchInvite, withRace } from './rematchInvites.js';

export type GameInvite = RematchInvite & { relaxed?: boolean | undefined };

/** Adds the invite, unless the two players have an open one, whoever asked.
 *  Returns null when it was added, else the game of the open one. Removes every
 *  invite that is over. Throws when D1 fails. */
export async function addGameInvite(
  db: D1Database,
  { gameId, askerId, askedId, mode, askedAt, relaxed = false, race }: GameInvite,
): Promise<string | null> {
  const [, added, open] = await db.batch<{ gameId: string }>([
    db
      .prepare('DELETE FROM game_invites WHERE asked_at <= CASE relaxed WHEN 1 THEN ? ELSE ? END')
      .bind(askedAt - RELAXED_INVITE_TTL_MS, askedAt - INVITE_TTL_MS),
    db
      .prepare(
        `INSERT INTO game_invites (game_id, asker_id, asked_id, mode, asked_at, relaxed, race)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      )
      .bind(gameId, askerId, askedId, mode, askedAt, relaxed ? 1 : 0, race ? 1 : 0),
    db
      .prepare(
        `SELECT game_id AS gameId FROM game_invites
         WHERE min(asker_id, asked_id) = min(?1, ?2) AND max(asker_id, asked_id) = max(?1, ?2)`,
      )
      .bind(askerId, askedId),
  ]);
  return added!.meta.changes > 0 ? null : open!.results[0]!.gameId;
}

/** Removes the invites to the game, or only that of one player. */
export async function removeGameInvite(
  db: D1Database,
  gameId: string,
  askedId: string | null = null,
): Promise<void> {
  await db
    .prepare('DELETE FROM game_invites WHERE game_id = ?1 AND (?2 IS NULL OR asked_id = ?2)')
    .bind(gameId, askedId)
    .run();
}

/** The games that the player is invited to, also those whose time is over. */
export async function listInvitedGameIds(db: D1Database, playerId: string): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT game_id AS gameId FROM game_invites WHERE asked_id = ?')
    .bind(playerId)
    .all<{ gameId: string }>();
  return results.map((row) => row.gameId);
}

/** The invites that wait for the player at `now`, newest first. */
export async function listInviteItems(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<InviteItem[]> {
  const { results } = await db
    .prepare(
      `SELECT invite.game_id AS gameId, invite.mode, invite.race, players.name AS opponent,
         invite.asked_at + CASE invite.relaxed WHEN 1 THEN ?2 ELSE ?1 END AS endsAt,
         CASE invite.relaxed WHEN 1 THEN 'relaxed' ELSE 'live' END AS pace,
         -- Who else is asked or sits, in a group.
         (SELECT group_concat(name, char(31)) FROM players
           WHERE id IN (SELECT asked_id FROM game_invites WHERE game_id = invite.game_id
               UNION SELECT player_id FROM open_games WHERE game_id = invite.game_id)
             AND id NOT IN (invite.asked_id, invite.asker_id)) AS others
       FROM game_invites invite JOIN players ON players.id = invite.asker_id
       WHERE invite.asked_id = ?3 AND endsAt > ?4
       ORDER BY invite.asked_at DESC, invite.game_id`,
    )
    .bind(INVITE_TTL_MS, RELAXED_INVITE_TTL_MS, playerId, now)
    .all<Omit<InviteItem, 'race' | 'others'> & { race: number; others: string | null }>();
  return results.map(({ others, ...item }) => ({
    ...withRace(item),
    ...(others !== null && { others: others.split('\u001f') }),
  }));
}
