// What the addresses of the app hold of each game.

import type { GameId } from '@milestones/engine';

/** The games whose preview table is at `#/<game id>`; that of Milestones is
 *  `#/table`. */
export type SceneGame = Exclude<GameId, 'milestones'>;

/** The scene that the screenshot of each preview shows. */
export const SCENE_SAMPLES: Record<SceneGame, string> = { pileup: 'turn' };

export const SCENE_GAMES = Object.keys(SCENE_SAMPLES) as SceneGame[];

export const isSceneGame = (value: string): value is SceneGame =>
  (SCENE_GAMES as readonly string[]).includes(value);

/** Whether the address of the rules of a game names the game, and not only the
 *  mode. Without a mode it then opens the rules of its first one. */
export const RULES_NAME_GAME: Record<GameId, boolean> = { milestones: true, pileup: false };
