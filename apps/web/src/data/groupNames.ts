// How the screens name the people of a group (DESIGN.md section 11).

import type { OpenGameItem } from '@milestones/protocol';

/** "Ben", "Ben and Mia", "Ben, Mia and Noor". */
export function listNames(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`;
}

/** The short name of a group game: "Ben and Mia", "Ben, Mia and 2 more".
 *  `total` counts also who has no name anymore. */
export function groupName(names: readonly string[], total = names.length): string {
  if (total <= 2 && names.length === total) return listNames(names);
  const shown = names.slice(0, 2);
  const more = total - shown.length;
  if (more <= 0) return listNames(shown);
  return `${shown.join(', ')} and ${more} more`;
}

/** Whom an open game is with, or null while nobody else has a seat. */
export const gameName = (game: OpenGameItem): string | null =>
  game.others ? groupName(game.others) : game.opponent;

/** Whose turn it is in a group, to read after its name; null in a game of two
 *  and while a bot or nobody is on turn. */
export function turnText(game: OpenGameItem): string | null {
  if (!game.others) return null;
  if (game.yourTurn) return 'Your turn';
  return game.turnName === undefined ? null : `${game.turnName}'s turn`;
}
