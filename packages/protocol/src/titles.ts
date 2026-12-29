import { type GameId, type ModeId, gameOf } from '@milestones/engine';

export const TITLES: { games: Record<GameId, string>; versions: Record<ModeId, string> } = {
  games: { milestones: 'Milestones', pileup: 'Pile-up' },
  versions: { express: 'Express', flip: 'Flip', standard: 'Standard', pileup: 'Pile-up' },
};

const joined = (...parts: (string | false | undefined)[]): string =>
  parts.filter(Boolean).join(' · ');

export const versionTitle = (mode: ModeId, race?: boolean): string =>
  joined(TITLES.versions[mode], race && 'Race');

export function modeTitle(mode: ModeId, race?: boolean): string {
  const game = gameOf(mode);
  return joined(
    TITLES.games[game.id],
    game.modes.length > 1 && TITLES.versions[mode],
    race && 'Race',
  );
}
