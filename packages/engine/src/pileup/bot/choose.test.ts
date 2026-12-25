import { describe, expect, it } from 'vitest';
import { type BotLevel } from '../../bot/level.js';
import { type PlayerIndex } from '../../state.js';
import { type PileState } from '../state.js';
import { apply, idOf, type Name, names, play, spares, table } from '../test-helpers.js';
import { pileViewFor } from '../view.js';
import { choosePileAction } from './index.js';

const act = (state: PileState, level: BotLevel, seat: number = state.current) =>
  choosePileAction(pileViewFor(state, seat as PlayerIndex), level);

const played = (state: PileState, level: BotLevel) => {
  const action = act(state, level);
  if (action?.type !== 'play') {
    return action?.type;
  }
  const hand = state.players[state.current]!.hand;
  return names(hand.filter((card) => card.id === action.cardId))[0];
};

const facing = (hands: Name[][], top: Name, rest: Partial<PileState> = {}): PileState => ({
  ...table({ hands, top }),
  ...rest,
});

const answers = (state: PileState, level: BotLevel, of: (turn: PileState) => unknown) => {
  const seen = new Map<unknown, number>();
  for (let handNumber = 1; handNumber <= 40; handNumber++) {
    const turn = { ...state, handNumber };
    const answer = of(turn) ?? level;
    seen.set(answer, (seen.get(answer) ?? 0) + 1);
  }
  return seen;
};

describe('the Easy bot', () => {
  it('plays the first card that fits, a Wild too', () => {
    const state = facing([['teal-1', 'wild', 'amber-2'], ...spares(1)], 'amber-5');
    expect(played(state, 'easy')).toBe('wild');
  });

  it('passes a penalty on only half of the time', () => {
    const state = facing([['amber-plusTwo', 'coral-1', 'coral-2'], ...spares(1)], 'teal-plusTwo', {
      penalty: { count: 2, kind: 'plusTwo' },
    });
    const seen = answers(state, 'easy', (turn) => act(turn, 'easy')!.type);
    expect(Object.fromEntries(seen)).toEqual({ play: 20, take: 20 });
  });

  it('forgets to call the last card in about one of four, and does not call later', () => {
    const state = facing([['amber-1', 'coral-2'], ...spares(1)], 'amber-5');
    const seen = answers(state, 'easy', (turn) => {
      const action = act(turn, 'easy');
      return action?.type === 'play' && action.call;
    });
    expect(Object.fromEntries(seen)).toEqual({ true: 30, false: 10 });

    const exposed = play(state, 'amber-1').state;
    expect(act(exposed, 'easy', 0)).toBeNull();
    expect(act(exposed, 'easy', 1)!.type).not.toBe('catch');
  });

  it('keeps or draws when nothing fits, and takes a penalty it cannot pass on', () => {
    const state = facing([['coral-1', 'coral-2'], ...spares(1)], 'amber-5');
    expect(act(state, 'easy')).toEqual({ type: 'draw' });
    expect(act({ ...state, step: 'drawn' }, 'easy')).toEqual({ type: 'keep' });
    expect(act({ ...state, penalty: { count: 2, kind: 'plusTwo' } }, 'easy')).toEqual({
      type: 'take',
    });
  });
});

describe('the Normal bot', () => {
  it('plays an action card when the next player is low on cards', () => {
    const hand: Name[] = ['amber-1', 'amber-block', 'amber-plusTwo'];
    expect(played(facing([hand, ['coral-1', 'coral-2']], 'amber-5'), 'normal')).toBe(
      'amber-plusTwo',
    );
    expect(played(facing([hand, ['coral-1', 'coral-2', 'coral-3']], 'amber-5'), 'normal')).toBe(
      'amber-1',
    );
  });

  it('keeps a Wild while something else fits', () => {
    const state = facing([['wild', 'amber-2', 'coral-9'], ...spares(1, 4)], 'amber-5');
    expect(played(state, 'normal')).toBe('amber-2');
  });

  it('chooses the color it holds most of', () => {
    const state = facing([['wild', 'teal-1', 'coral-2', 'coral-3'], ...spares(1, 4)], 'amber-5');
    expect(act(state, 'normal')).toMatchObject({ color: 'coral' });
  });

  it('always passes a penalty on and keeps the Wild +4 while a +2 fits', () => {
    const state = facing([['wildFour', 'amber-plusTwo', 'coral-1'], ...spares(1)], 'teal-plusTwo', {
      penalty: { count: 2, kind: 'plusTwo' },
    });
    const seen = answers(state, 'normal', (turn) => played(turn, 'normal'));
    expect(Object.fromEntries(seen)).toEqual({ 'amber-plusTwo': 40 });
  });

  it('always calls the last card', () => {
    const state = facing([['amber-1', 'coral-2'], ...spares(1)], 'amber-5');
    const seen = answers(state, 'normal', (turn) => {
      const action = act(turn, 'normal');
      return action?.type === 'play' && action.call;
    });
    expect(Object.fromEntries(seen)).toEqual({ true: 40 });
  });

  it('catches an exposed player about half of the time, also out of turn', () => {
    const state = play(
      facing([['amber-1', 'coral-2'], ...spares(2, 3)], 'amber-5'),
      'amber-1',
    ).state;
    for (const seat of [1, 2]) {
      const seen = answers(state, 'normal', (turn) => act(turn, 'normal', seat)?.type);
      expect(seen.get('catch')).toBe(20);
    }
    expect(act(state, 'normal', 0)).toEqual({ type: 'call' });
  });
});

describe('the Hard bot', () => {
  it('gets rid of expensive cards when somebody is close to going out', () => {
    const state = facing(
      [['amber-1', 'amber-9', 'wild'], ['coral-1', 'coral-2', 'coral-3'], ['teal-1']],
      'amber-5',
    );
    expect(played(state, 'hard')).toBe('wild');
    expect(played({ ...state, race: true }, 'hard')).not.toBe('wild');
  });

  it('chooses the color the next player could not follow', () => {
    const state = facing([['wild', 'teal-1', 'coral-2'], ...spares(1, 4)], 'amber-5');
    state.players[1]!.lacks = ['teal'];
    expect(act(state, 'hard')).toMatchObject({ color: 'teal' });
  });

  it('keeps the color it can leave again', () => {
    const state = facing([['amber-1', 'amber-2', 'teal-1'], ...spares(1, 4)], 'amber-5');
    expect(played(state, 'hard')).toBe('amber-2');
  });

  it('keeps a draw card to answer a penalty while others are low', () => {
    const hand: Name[] = ['amber-plusTwo', 'amber-1', 'amber-2'];
    const others: Name[][] = [
      ['coral-1', 'coral-2', 'coral-3'],
      ['teal-1', 'teal-2'],
    ];
    const state = facing([hand, ...others], 'amber-5');
    expect(played(state, 'hard')).not.toBe('amber-plusTwo');
    const only = facing([['amber-plusTwo', 'violet-1', 'violet-2'], ...others], 'amber-5');
    expect(played(only, 'hard')).toBe('amber-plusTwo');
  });

  it('attacks a next player who is low, and does not turn toward fewer cards', () => {
    const low = facing(
      [
        ['amber-1', 'amber-block', 'coral-1'],
        ['teal-1', 'teal-2'],
      ],
      'amber-5',
    );
    expect(played(low, 'hard')).toBe('amber-block');
    const turning = facing(
      [
        ['amber-turn', 'amber-1', 'coral-1'],
        ['teal-1', 'teal-2', 'teal-3', 'teal-4'],
        ['violet-1', 'violet-2', 'violet-3'],
      ],
      'amber-5',
    );
    expect(played(turning, 'hard')).toBe('amber-1');
  });

  it('draws instead of spending a Wild early', () => {
    const state = facing([['wild', 'coral-1', 'coral-2', 'coral-3'], ...spares(1, 4)], 'amber-5');
    expect(act(state, 'hard')).toEqual({ type: 'draw' });
    expect(act(state, 'normal')).toMatchObject({ type: 'play' });
  });

  it('plays a held back +2 or Turn instead of drawing when only a Wild else fits', () => {
    const keeping = facing(
      [
        ['amber-plusTwo', 'wild', 'coral-1', 'coral-2'],
        ['teal-1', 'teal-2', 'teal-3', 'teal-4'],
        ['violet-1', 'violet-2'],
      ],
      'amber-5',
    );
    expect(played(keeping, 'hard')).toBe('amber-plusTwo');
    const turning = facing(
      [
        ['amber-turn', 'wild', 'coral-1', 'coral-2'],
        ['teal-1', 'teal-2', 'teal-3', 'teal-4'],
        ['violet-1', 'violet-2', 'violet-3'],
      ],
      'amber-5',
    );
    expect(played(turning, 'hard')).toBe('amber-turn');
  });

  it('always catches an exposed player', () => {
    const state = play(facing([['amber-1', 'coral-2'], ...spares(1)], 'amber-5'), 'amber-1').state;
    const seen = answers(state, 'hard', (turn) => act(turn, 'hard', 1)?.type);
    expect(Object.fromEntries(seen)).toEqual({ catch: 40 });
  });
});

describe('the bot in a seat', () => {
  it('is Normal when no level is given', () => {
    const state = facing([['wild', 'amber-2', 'coral-9'], ...spares(1, 4)], 'amber-5');
    expect(choosePileAction(pileViewFor(state, 0))).toEqual(act(state, 'normal'));
  });

  it('does nothing out of turn, out of the game or after it', () => {
    const state = facing(spares(3), 'amber-5');
    expect(act(state, 'hard', 1)).toBeNull();
    expect(act(apply(state, 1, { type: 'leave' }).state, 'hard', 1)).toBeNull();
    expect(act({ ...state, status: 'finished' }, 'hard')).toBeNull();
  });

  it('plays the drawn card only', () => {
    const state = facing([['amber-1', 'amber-2'], ...spares(1)], 'amber-5');
    const drawn = { ...state, step: 'drawn' as const, drawnCardId: idOf(state, 0, 'amber-2') };
    expect(played(drawn, 'normal')).toBe('amber-2');
  });
});
