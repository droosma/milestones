import { PILE_MAX_PLAYERS, PILE_TURN_SECONDS } from './pileup/state.js';
import { type ProfileId, PROFILES, getProfile } from './profiles.js';

export type ModeId = ProfileId | 'pileup';

export const MODE_IDS: readonly ModeId[] = [...(Object.keys(PROFILES) as ProfileId[]), 'pileup'];

export function maxPlayersOf(mode: ModeId): number {
  return mode === 'pileup' ? PILE_MAX_PLAYERS : getProfile(mode).maxPlayers;
}

export function turnSecondsOf(mode: ModeId): number {
  return mode === 'pileup' ? PILE_TURN_SECONDS : getProfile(mode).turnSeconds;
}
