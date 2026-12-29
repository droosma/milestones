import { type BotLevel, type GameId, GAMES, type ModeId } from '@milestones/engine';
import { modeTitle, TITLES } from '@milestones/protocol';

import { formatRoute } from '../router';
import type { PickerGame } from './GamePicker';

/** One version of a game as screen data: the typical length, and the line
 *  Home shows for a game with more than one version. */
export type Mode = {
  description?: string;
  typicalLength: string;
};

/** The modes, keyed by their id. */
export const MODES: Record<ModeId, Mode> = {
  express: { description: '5-card hand · quick milestones', typicalLength: '~12 min' },
  flip: { description: 'Double-sided deck · flip to the wild side', typicalLength: '~25 min' },
  standard: { description: 'All 10 milestones in order', typicalLength: '~30 min' },
  pileup: { typicalLength: '~60 min' },
};

const GAME_CARDS: Record<GameId, Pick<PickerGame<ModeId>, 'line' | 'icon' | 'rules'>> = {
  milestones: {
    line: 'Collect sets and runs through 10 milestones',
    icon: 'M7 21 V10 A5 5 0 0 1 17 10 V21 Z M4 21 H20',
  },
  pileup: {
    line: 'Match color or number, get rid of your cards',
    icon: 'M5 8 H15 V20 H5 Z M9 8 V4 H19 V16 H15',
    rules: formatRoute({ screen: 'cards', mode: 'pileup' }),
  },
};

/** The games as the picker of a game shows them. */
export const PICKER_GAMES: readonly PickerGame<ModeId>[] = GAMES.map(({ id, modes }) => ({
  id,
  name: TITLES.games[id],
  ...GAME_CARDS[id],
  versions: modes.map((mode) => ({
    id: mode,
    name: TITLES.versions[mode],
    length: MODES[mode].typicalLength,
    ...MODES[mode],
  })),
}));

/** The name of a mode as a game of it is named, with the race option. */
export const modeName = modeTitle;

export const raceLine = (mode: ModeId | 'any'): string => {
  if (mode === 'any') {
    return 'First to finish wins, no points: through all milestones, or in Pile-up out of cards in one hand.';
  }
  return mode === 'pileup'
    ? 'One hand: whoever is out of cards first wins. No points.'
    : 'First through all milestones wins. No points, and a hand ends when you have both laid down.';
};

export const NO_PASS_ON = 'Draw cards cannot be passed on';

/** The order of the modes where a screen lists them all. */
export const MODE_ORDER: readonly ModeId[] = GAMES.flatMap((game) => game.modes);

/** The levels of the bot, as the screens name them. */
export const LEVELS: Record<BotLevel, { name: string; description: string }> = {
  easy: { name: 'Easy', description: 'Makes mistakes, like a new player' },
  normal: { name: 'Normal', description: 'Plays a solid game' },
  hard: { name: 'Hard', description: 'Watches what you need' },
};
