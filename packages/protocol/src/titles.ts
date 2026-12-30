import { type GameId, type ModeId, gameOf } from '@milestones/engine';

export const TITLES: { games: Record<GameId, string>; versions: Record<ModeId, string> } = {
  games: { milestones: 'Milestones', pileup: 'Pile-up', dozen: 'Blind Dozen' },
  versions: {
    express: 'Express',
    flip: 'Flip',
    standard: 'Standard',
    pileup: 'Pile-up',
    dozen: 'Blind Dozen',
  },
};

/** What a game is called when this build does not know its mode. */
export const NEW_GAME_TITLE = 'New game';

const joined = (...parts: (string | false | undefined)[]): string =>
  parts.filter(Boolean).join(' · ');

export const versionTitle = (mode: ModeId, race?: boolean): string =>
  joined(TITLES.versions[mode] ?? NEW_GAME_TITLE, race && 'Race');

export function modeTitle(mode: ModeId, race?: boolean): string {
  const game = gameOf(mode);
  if (game === undefined) {
    return joined(NEW_GAME_TITLE, race && 'Race');
  }
  return joined(
    TITLES.games[game.id],
    game.modes.length > 1 && TITLES.versions[mode],
    race && 'Race',
  );
}
