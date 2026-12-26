import type { BotLevel, ModeId } from '@milestones/engine';

/** One game mode as screen data: the name and one-line description Home
 *  shows, the typical length, and the icon path drawn in a 24x24 viewBox.
 *  Later screens look modes up by the id carried in the route. */
export type Mode = {
  id: ModeId;
  name: string;
  description: string;
  typicalLength: string;
  icon: string;
};

/** The modes, keyed by their id. */
export const MODES: Record<ModeId, Mode> = {
  express: {
    id: 'express',
    name: 'Express',
    description: '5-card hand · quick milestones',
    typicalLength: '~12 min',
    icon: 'M13 3 L5 14 H11 L10 21 L19 9 H13 Z',
  },
  flip: {
    id: 'flip',
    name: 'Flip',
    description: 'Double-sided deck · flip to the wild side',
    typicalLength: '~25 min',
    icon: 'M4.5 11 A7.5 7.5 0 0 1 18 7 M18.5 3 V7.5 H14 M19.5 13 A7.5 7.5 0 0 1 6 17 M5.5 21 V16.5 H10',
  },
  standard: {
    id: 'standard',
    name: 'Standard',
    description: 'All 10 milestones in order',
    typicalLength: '~30 min',
    icon: 'M7 21 V10 A5 5 0 0 1 17 10 V21 Z M4 21 H20',
  },
  pileup: {
    id: 'pileup',
    name: 'Pile-up',
    description: 'Match color or number · get rid of your cards',
    typicalLength: '~60 min',
    icon: 'M5 8 H15 V20 H5 Z M9 8 V4 H19 V16 H15',
  },
};

/** The name of a mode as a game of it is named, with the race option. */
export const modeName = (mode: ModeId, race?: boolean): string =>
  race ? `${MODES[mode].name} · Race` : MODES[mode].name;

export const raceLine = (mode: ModeId | 'any'): string => {
  if (mode === 'any') {
    return 'First to finish wins, no points: through all milestones, or in Pile-up out of cards in one hand.';
  }
  return mode === 'pileup'
    ? 'One hand: whoever is out of cards first wins. No points.'
    : 'First through all milestones wins. No points, and a hand ends when you have both laid down.';
};

export const NO_PASS_ON = 'Draw cards cannot be passed on';

/** The order the mode cards appear in on Home. */
export const MODE_ORDER: readonly ModeId[] = ['express', 'flip', 'standard', 'pileup'];

/** The levels of the bot, as the screens name them. */
export const LEVELS: Record<BotLevel, { name: string; description: string }> = {
  easy: { name: 'Easy', description: 'Makes mistakes, like a new player' },
  normal: { name: 'Normal', description: 'Plays a solid game' },
  hard: { name: 'Hard', description: 'Watches what you need' },
};
