import type { GameId } from '@milestones/engine';

export type SceneGame = Exclude<GameId, 'milestones'>;

export const SCENE_SAMPLES: Record<SceneGame, string> = {
  pileup: 'turn',
  dozen: 'turn',
  stepup: 'turn',
};

export const SCENE_GAMES = Object.keys(SCENE_SAMPLES) as SceneGame[];

export const isSceneGame = (value: string): value is SceneGame =>
  (SCENE_GAMES as readonly string[]).includes(value);

export const RULES_NAME_GAME: Record<GameId, boolean> = {
  milestones: true,
  pileup: false,
  dozen: false,
  stepup: false,
};
