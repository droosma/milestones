import type { BotLevel, ProfileId } from '@milestones/engine';

/** One game mode as screen data: the name and one-line description Home
 *  shows, the typical length, and the icon path drawn in a 24x24 viewBox.
 *  Later screens look modes up by the id carried in the route. */
export type Mode = {
  id: ProfileId;
  name: string;
  description: string;
  typicalLength: string;
  icon: string;
};

/** The three launch modes, keyed by profile id. */
export const MODES: Record<ProfileId, Mode> = {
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
};

/** The name of a mode as a game of it is named, with the race option. */
export const modeName = (mode: ProfileId, race?: boolean): string =>
  race ? `${MODES[mode].name} · Race` : MODES[mode].name;

/** What a race is, in one line. */
export const RACE_LINE =
  'First through all milestones wins. No points, and a hand ends when you have both laid down.';

/** The order the mode cards appear in on Home. */
export const MODE_ORDER: readonly ProfileId[] = ['express', 'flip', 'standard'];

/** The levels of the bot, as the screens name them. */
export const LEVELS: Record<BotLevel, { name: string; description: string }> = {
  easy: { name: 'Easy', description: 'Makes mistakes, like a new player' },
  normal: { name: 'Normal', description: 'Plays a solid game' },
  hard: { name: 'Hard', description: 'Watches what you need' },
};
