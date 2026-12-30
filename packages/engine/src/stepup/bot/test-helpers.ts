import { type BotLevel } from '../../bot/level.js';
import { applyStepupAction } from '../actions.js';
import { type StepupGameOptions, type StepupState } from '../state.js';
import { newStepupGame } from '../table.js';
import { stepupViewFor } from '../view.js';
import { chooseStepupAction } from './index.js';

const MAX_ACTIONS = 20_000;

export function playBots(
  seed: string,
  levels: readonly BotLevel[],
  { onState, ...options }: StepupGameOptions & { onState?: (state: StepupState) => void } = {},
): { final: StepupState; turns: number } {
  let state = newStepupGame(seed, { ...options, players: levels.length });
  let turns = 0;
  for (let actions = 0; state.status === 'playing'; actions++) {
    if (actions >= MAX_ACTIONS) {
      throw new Error(`the game did not finish within ${MAX_ACTIONS} actions`);
    }
    onState?.(state);
    const player = state.current;
    const level = levels[player]!;
    const action = chooseStepupAction(stepupViewFor(state, player), level)!;
    const result = applyStepupAction(state, player, action);
    if (!result.ok) {
      throw new Error(`illegal ${action.type} by the ${level} bot: ${result.error}`);
    }
    state = result.value.state;
    turns += result.value.events.filter((event) => event.type === 'turnEnded').length;
  }
  return { final: state, turns };
}

export function winShare(strong: BotLevel, weak: BotLevel, players: number, games: number): number {
  let wins = 0;
  for (let game = 0; game < games; game++) {
    const parity = game % 2;
    const levels = Array.from({ length: players }, (_, seat) =>
      seat % 2 === parity ? strong : weak,
    );
    const { final } = playBots(`strength-${Math.floor(game / 2)}`, levels);
    wins += final.winner! % 2 === parity ? 1 : 0;
  }
  return wins / games;
}
