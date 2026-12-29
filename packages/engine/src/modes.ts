import { PILE_MAX_PLAYERS, PILE_TURN_SECONDS } from './pileup/state.js';
import { type ProfileId, PROFILES, getProfile } from './profiles.js';

export type ModeId = ProfileId | 'pileup';

export const MODE_IDS: readonly ModeId[] = [...(Object.keys(PROFILES) as ProfileId[]), 'pileup'];

export type GameId = 'milestones' | 'pileup';

export type Game = { id: GameId; modes: readonly ModeId[] };

const GAME_MODES: Record<GameId, readonly ModeId[]> = {
  milestones: ['express', 'flip', 'standard'],
  pileup: ['pileup'],
};

export const GAMES: readonly Game[] = (Object.keys(GAME_MODES) as GameId[]).map((id) => ({
  id,
  modes: GAME_MODES[id],
}));

export function gameOf(mode: ModeId): Game {
  return GAMES.find((game) => game.modes.includes(mode))!;
}

type ModeLimits = { maxPlayers: number; turnSeconds: number };

const profileLimits = (id: ProfileId): ModeLimits => {
  const { maxPlayers, turnSeconds } = getProfile(id);
  return { maxPlayers, turnSeconds };
};

const MODE_LIMITS: Record<ModeId, ModeLimits> = {
  express: profileLimits('express'),
  flip: profileLimits('flip'),
  standard: profileLimits('standard'),
  pileup: { maxPlayers: PILE_MAX_PLAYERS, turnSeconds: PILE_TURN_SECONDS },
};

export function maxPlayersOf(mode: ModeId): number {
  return MODE_LIMITS[mode].maxPlayers;
}

export function turnSecondsOf(mode: ModeId): number {
  return MODE_LIMITS[mode].turnSeconds;
}
