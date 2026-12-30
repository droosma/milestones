import { type BotLevel, type GameId, gameOf, GAMES, type ModeId } from '@milestones/engine';
import { modeTitle, TITLES } from '@milestones/protocol';

import { formatRoute } from '../router';
import type { PickerGame } from './GamePicker';

export type Mode = {
  description?: string;
  length: string;
};

/** The modes, keyed by their id. */
export const MODES: Record<ModeId, Mode> = {
  express: { description: '5-card hand · quick milestones', length: '~12 min' },
  flip: { description: 'Double-sided deck · flip to the wild side', length: '~25 min' },
  standard: { description: 'All 10 milestones in order', length: '~30 min' },
  pileup: { length: '~60 min' },
  dozen: { length: '~20 min' },
  stepup: { length: '~20 min' },
};

type GameCard = Pick<PickerGame<ModeId>, 'line' | 'icon' | 'rules'> & {
  versionRules?: true;
  raceLine: string;
};

const GAME_CARDS: Record<GameId, GameCard> = {
  milestones: {
    line: 'Collect sets and runs through 10 milestones',
    icon: 'M7 21 V10 A5 5 0 0 1 17 10 V21 Z M4 21 H20',
    versionRules: true,
    raceLine:
      'First through all milestones wins. No points, and a hand ends when you have both laid down.',
  },
  pileup: {
    line: 'Match color or number, get rid of your cards',
    icon: 'M5 8 H15 V20 H5 Z M9 8 V4 H19 V16 H15',
    rules: formatRoute({ screen: 'cards', mode: 'pileup' }),
    raceLine: 'One hand: whoever is out of cards first wins. No points.',
  },
  dozen: {
    line: 'Keep your twelve cards low',
    icon: 'M4 5 H20 V19 H4 Z M4 12 H20 M9.5 5 V19 M14.5 5 V19',
    raceLine: 'One hand: the lowest total wins.',
  },
  stepup: {
    line: 'Build from 1 to 12 and empty your pile',
    icon: 'M4 20 H9 V14 H14 V9 H20 V20',
    raceLine: 'A short game with a pile of 10 cards.',
  },
};

const OFFERED = GAMES.filter((game) => !game.unreleased);

export const PICKER_GAMES: readonly PickerGame<ModeId>[] = OFFERED.map(({ id, modes }) => {
  const { line, icon, rules, versionRules } = GAME_CARDS[id];
  return {
    id,
    name: TITLES.games[id],
    line,
    icon,
    ...(rules && { rules }),
    versions: modes.map((mode) => ({
      id: mode,
      name: TITLES.versions[mode],
      ...MODES[mode],
      ...(versionRules && { rules: formatRoute({ screen: 'cards', mode }) }),
    })),
  };
});

/** The name of a mode as a game of it is named, with the race option. */
export const modeName = modeTitle;

export const raceLine = (mode: ModeId | 'any'): string => {
  if (mode === 'any') {
    return 'First to finish wins, no points: through all milestones, or in Pile-up out of cards in one hand.';
  }
  return GAME_CARDS[gameOf(mode).id].raceLine;
};

export const NO_PASS_ON = 'Draw cards cannot be passed on';

export const MODE_ORDER: readonly ModeId[] = OFFERED.flatMap((game) => game.modes);

/** The levels of the bot, as the screens name them. */
export const LEVELS: Record<BotLevel, { name: string; description: string }> = {
  easy: { name: 'Easy', description: 'Makes mistakes, like a new player' },
  normal: { name: 'Normal', description: 'Plays a solid game' },
  hard: { name: 'Hard', description: 'Watches what you need' },
};
