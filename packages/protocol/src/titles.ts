import { type GameId, type ListedModeId, type ModeId, gameOf } from '@milestones/engine';

export const TITLES: { games: Record<GameId, string>; versions: Record<ModeId, string> } = {
  games: { milestones: 'Milestones', pileup: 'Pile-up', dozen: 'Blind Dozen', stepup: 'Step-up' },
  versions: {
    express: 'Express',
    flip: 'Flip',
    standard: 'Standard',
    pileup: 'Pile-up',
    dozen: 'Blind Dozen',
    stepup: 'Step-up',
  },
};

/** The well-known game that each game is like. A screen says it only as the
 *  plain reference of `likeTitle`, beside our own name (DESIGN.md section 1). */
export const LIKE_TITLES: Record<GameId, string> = {
  milestones: 'Phase 10',
  pileup: 'UNO',
  dozen: 'Skyjo',
  stepup: 'Skip-Bo',
};

export const likeTitle = (game: GameId): string => `like ${LIKE_TITLES[game]}`;

export const NEW_GAME_TITLE = 'New game';

const joined = (...parts: (string | false | undefined)[]): string =>
  parts.filter(Boolean).join(' · ');

export const versionTitle = (mode: ListedModeId, race?: boolean): string =>
  joined(
    (TITLES.versions as Partial<Record<ListedModeId, string>>)[mode] ?? NEW_GAME_TITLE,
    race && 'Race',
  );

export function modeTitle(mode: ListedModeId, race?: boolean): string {
  const game = gameOf(mode);
  if (game === undefined) {
    return joined(NEW_GAME_TITLE, race && 'Race');
  }
  return joined(TITLES.games[game.id], game.modes.length > 1 && versionTitle(mode), race && 'Race');
}
