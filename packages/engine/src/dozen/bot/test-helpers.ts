import { type BotLevel } from '../../bot/level.js';
import { applyDozenAction } from '../actions.js';
import { type DozenGameOptions, type DozenState } from '../state.js';
import { newDozenGame } from '../table.js';
import { dozenViewFor } from '../view.js';
import { chooseDozenAction } from './index.js';

const MAX_ACTIONS = 20_000;

type Match = DozenGameOptions & { onState?: (state: DozenState) => void };

export function playBots(
  seed: string,
  levels: readonly BotLevel[],
  { onState, ...options }: Match = {},
): { final: DozenState; turns: number } {
  let state = newDozenGame(seed, { ...options, players: levels.length });
  let turns = 0;
  for (let actions = 0; state.status === 'playing'; actions++) {
    if (actions >= MAX_ACTIONS) {
      throw new Error(`the game did not finish within ${MAX_ACTIONS} actions`);
    }
    onState?.(state);
    const seat = state.current;
    const action = chooseDozenAction(dozenViewFor(state, seat), levels[seat]!);
    if (action === null) {
      throw new Error(`no move for seat ${seat}`);
    }
    const result = applyDozenAction(state, seat, action);
    if (!result.ok) {
      throw new Error(`illegal ${action.type} by seat ${seat}: ${result.error}`);
    }
    state = result.value.state;
    turns += result.value.events.filter((event) => event.type === 'turnEnded').length;
  }
  return { final: state, turns };
}

export function winShare(strong: BotLevel, weak: BotLevel, players: number, games: number): number {
  let wins = 0;
  for (let game = 0; game < games; game++) {
    const levels = Array.from({ length: players }, (_, seat) =>
      (seat + game) % 2 === 0 ? strong : weak,
    );
    const { final } = playBots(`strength-${Math.floor(game / 2)}`, levels);
    wins += levels[final.winner!] === strong ? 1 : 0;
  }
  return wins / games;
}
