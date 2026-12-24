// The player store on D1: a player, and the sign-in identities that lead to
// it (migrations/0001_players.sql).

import { PlayerName } from '@milestones/protocol';

export type Player = {
  id: string;
  name: string;
  nameChosen: boolean;
  createdAt: number;
  /** "Show friends when I am online". */
  showOnline: boolean;
};
export type Identity = { provider: 'google' | 'dev'; subject: string };

type PlayerRow = {
  id: string;
  name: string;
  name_chosen: number;
  created_at: number;
  show_online: number;
};

const COLUMNS = 'id, name, name_chosen, created_at, show_online';
const MAX_NAME = 20;

const toPlayer = (row: PlayerRow): Player => ({
  id: row.id,
  name: row.name,
  nameChosen: row.name_chosen === 1,
  createdAt: row.created_at,
  showOnline: row.show_online === 1,
});

/** A name that passes the name rule, made from what the identity provider suggests. */
function toName(suggested: string): string {
  let cut = '';
  // By whole characters, so that the cut never leaves half of an emoji.
  for (const char of suggested.trim()) {
    if (cut.length + char.length > MAX_NAME) break;
    cut += char;
  }
  return cut.trim() || 'Player';
}

async function playerOf(db: D1Database, identity: Identity): Promise<Player | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM players
       JOIN identities ON identities.player_id = players.id
       WHERE provider = ? AND subject = ?`,
    )
    .bind(identity.provider, identity.subject)
    .first<PlayerRow>();
  return row && toPlayer(row);
}

/** The player of `identity`. The first sign-in creates it with a name made
 *  from `suggestedName`; later ones leave the stored name as it is. */
export async function findOrCreatePlayer(
  db: D1Database,
  identity: Identity,
  suggestedName: string,
): Promise<Player> {
  const found = await playerOf(db, identity);
  if (found) return found;

  const player: Player = {
    id: crypto.randomUUID(),
    name: toName(suggestedName),
    nameChosen: false,
    createdAt: Date.now(),
    showOnline: true,
  };
  try {
    // A batch is one transaction: when the identity is taken, no player stays behind.
    await db.batch([
      db
        .prepare('INSERT INTO players (id, name, created_at) VALUES (?, ?, ?)')
        .bind(player.id, player.name, player.createdAt),
      db
        .prepare('INSERT INTO identities (provider, subject, player_id) VALUES (?, ?, ?)')
        .bind(identity.provider, identity.subject, player.id),
    ]);
  } catch (error) {
    // Another first sign-in of this identity won. Any other failure finds no winner.
    const winner = await playerOf(db, identity);
    if (winner) return winner;
    throw error;
  }
  return player;
}

export async function getPlayer(db: D1Database, id: string): Promise<Player | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM players WHERE id = ?`)
    .bind(id)
    .first<PlayerRow>();
  return row && toPlayer(row);
}

/** Stores the name and marks it as chosen. Null when there is no such player.
 *  Throws when the name breaks the name rule of `join`. */
export async function renamePlayer(
  db: D1Database,
  id: string,
  name: string,
): Promise<Player | null> {
  const row = await db
    .prepare(`UPDATE players SET name = ?, name_chosen = 1 WHERE id = ? RETURNING ${COLUMNS}`)
    .bind(PlayerName.parse(name), id)
    .first<PlayerRow>();
  return row && toPlayer(row);
}

/** Removes the account in one transaction. The saved games stay for the
 *  opponents, without the player. */
export async function deletePlayer(db: D1Database, id: string): Promise<void> {
  // The player last: the other rows refer to it.
  await db.batch(
    [
      'DELETE FROM push_subscriptions WHERE player_id = ?',
      'DELETE FROM rematch_invites WHERE asker_id = ?1 OR asked_id = ?1',
      'DELETE FROM game_invites WHERE asker_id = ?1 OR asked_id = ?1',
      'DELETE FROM friendships WHERE asker_id = ?1 OR asked_id = ?1',
      'DELETE FROM friend_links WHERE player_id = ?',
      'DELETE FROM friend_link_misses WHERE player_id = ?',
      'UPDATE game_players SET player_id = NULL WHERE player_id = ?',
      'DELETE FROM sessions WHERE player_id = ?',
      'DELETE FROM identities WHERE player_id = ?',
      'DELETE FROM open_games WHERE player_id = ?',
      'DELETE FROM searches WHERE player_id = ?',
      'DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1',
      'UPDATE players SET last_stranger_id = NULL WHERE last_stranger_id = ?',
      'DELETE FROM players WHERE id = ?',
    ].map((sql) => db.prepare(sql).bind(id)),
  );
}
