import { type BotLevel } from '../../bot/level.js';
import { type PlayerIndex } from '../../state.js';
import { applyPileAction } from '../actions.js';
import { type PileGameOptions, type PileState, pileActiveSeats } from '../state.js';
import { newPileGame } from '../table.js';
import { pileViewFor } from '../view.js';
import { choosePileAction } from './index.js';

const MAX_ACTIONS = 50_000;

type Match = PileGameOptions & { onState?: (state: PileState) => void };

export function playBots(
  seed: string,
  levels: readonly BotLevel[],
  { onState, ...options }: Match = {},
  starter: PlayerIndex = 0,
): PileState {
  let state = newPileGame(seed, starter, { ...options, players: levels.length });
  for (let actions = 0; state.status === 'playing'; actions++) {
    if (actions >= MAX_ACTIONS) {
      throw new Error(`the game did not finish within ${MAX_ACTIONS} actions`);
    }
    onState?.(state);
    state = step(state, levels);
  }
  return state;
}

function step(state: PileState, levels: readonly BotLevel[]): PileState {
  const active = pileActiveSeats(state);
  const asked = state.exposed === null ? [state.current] : [...active, state.current];
  for (const seat of asked) {
    const action = choosePileAction(pileViewFor(state, seat), levels[seat]!);
    if (action !== null && (seat === state.current || action.type !== 'play')) {
      const result = applyPileAction(state, seat, action);
      if (!result.ok) {
        throw new Error(`illegal ${action.type} by seat ${seat}: ${result.error}`);
      }
      return result.value.state;
    }
  }
  throw new Error('no bot moved');
}

export function winShare(
  strong: BotLevel,
  weak: BotLevel,
  players: number,
  games: number,
  { race = true }: PileGameOptions = {},
): number {
  let wins = 0;
  for (let game = 0; game < games; game++) {
    const levels = Array.from({ length: players }, (_, seat) =>
      (seat + game) % 2 === 0 ? strong : weak,
    );
    const deal = Math.floor(game / 2);
    const starter = (deal % players) as PlayerIndex;
    const { winner } = playBots(`strength-${deal}`, levels, { race }, starter);
    wins += levels[winner!] === strong ? 1 : 0;
  }
  return wins / games;
}
