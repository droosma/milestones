import {
  type BotLevel,
  DOZEN_TARGET_POINTS,
  type GameId,
  gameOf,
  GAMES,
  type ModeId,
  STEPUP_RACE_PILE_SIZE,
} from '@milestones/engine';
import { likeTitle, modeTitle, TITLES } from '@milestones/protocol';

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
  dozen: { length: '~11 min' },
  stepup: { length: '~13 min' },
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
    line: 'Twelve cards face down. The lowest total wins.',
    icon: 'M3 4 H21 V20 H3 Z M3 9.3 H21 M3 14.7 H21 M7.5 4 V20 M12 4 V20 M16.5 4 V20',
    rules: formatRoute({ screen: 'cards', mode: 'dozen' }),
    raceLine: `One hand, not up to ${DOZEN_TARGET_POINTS} points: the lowest total wins.`,
  },
  stepup: {
    line: 'Build piles from 1 to 12. Empty your own pile first.',
    icon: 'M4 20 V15 H9.3 V10 H14.7 V5 H20 V20 Z',
    rules: formatRoute({ screen: 'cards', mode: 'stepup' }),
    raceLine: `A short game: everybody's own pile has only ${STEPUP_RACE_PILE_SIZE} cards.`,
  },
};

export const PICKER_GAMES: readonly PickerGame<ModeId>[] = GAMES.map(({ id, modes }) => {
  const { line, icon, rules, versionRules } = GAME_CARDS[id];
  return {
    id,
    name: TITLES.games[id],
    like: likeTitle(id),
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
    return 'First to finish wins, no points: through all milestones, or in Pile-up out of cards in one hand. In Blind Dozen the lowest total of one hand wins, and in Step-up the own piles are short.';
  }
  return GAME_CARDS[gameOf(mode).id].raceLine;
};

export const NO_PASS_ON = 'Draw cards cannot be passed on';

export const MODE_ORDER: readonly ModeId[] = GAMES.flatMap((game) => game.modes);

/** The levels of the bot, as the screens name them. */
export const LEVELS: Record<BotLevel, { name: string; description: string }> = {
  easy: { name: 'Easy', description: 'Makes mistakes, like a new player' },
  normal: { name: 'Normal', description: 'Plays a solid game' },
  hard: { name: 'Hard', description: 'Watches what you need' },
};
