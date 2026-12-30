import { DOZEN_MAX_PLAYERS, DOZEN_TURN_SECONDS } from './dozen/state.js';
import { PILE_MAX_PLAYERS, PILE_TURN_SECONDS } from './pileup/state.js';
import { type ProfileId, PROFILES, getProfile } from './profiles.js';
import { STEPUP_MAX_PLAYERS, STEPUP_TURN_SECONDS } from './stepup/state.js';

export type ModeId = ProfileId | 'pileup' | 'dozen' | 'stepup';

export type ListedModeId = ModeId | (string & {});

export const MODE_IDS: readonly ModeId[] = [
  ...(Object.keys(PROFILES) as ProfileId[]),
  'pileup',
  'dozen',
  'stepup',
];

export type GameId = 'milestones' | 'pileup' | 'dozen' | 'stepup';

export type Game = { id: GameId; modes: readonly ModeId[]; unreleased?: true };

const GAME_MODES: Record<GameId, readonly ModeId[]> = {
  milestones: ['express', 'flip', 'standard'],
  pileup: ['pileup'],
  dozen: ['dozen'],
  stepup: ['stepup'],
};

const UNRELEASED: ReadonlySet<GameId> = new Set<GameId>(['dozen', 'stepup']);

export const GAMES: readonly Game[] = (Object.keys(GAME_MODES) as GameId[]).map((id) => ({
  id,
  modes: GAME_MODES[id],
  ...(UNRELEASED.has(id) && { unreleased: true as const }),
}));

export function gameOf(mode: ModeId): Game;
export function gameOf(mode: ListedModeId): Game | undefined;
export function gameOf(mode: ListedModeId): Game | undefined {
  return GAMES.find((game) => (game.modes as readonly ListedModeId[]).includes(mode));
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
  dozen: { maxPlayers: DOZEN_MAX_PLAYERS, turnSeconds: DOZEN_TURN_SECONDS },
  stepup: { maxPlayers: STEPUP_MAX_PLAYERS, turnSeconds: STEPUP_TURN_SECONDS },
};

export function maxPlayersOf(mode: ModeId): number {
  return MODE_LIMITS[mode].maxPlayers;
}

export function turnSecondsOf(mode: ModeId): number {
  return MODE_LIMITS[mode].turnSeconds;
}
