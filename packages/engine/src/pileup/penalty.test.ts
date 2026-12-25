import { describe, expect, it } from 'vitest';
import { applyPileAction } from './actions.js';
import { type Name, apply, hands, idOf, play, spares, table } from './test-helpers.js';

const start = (seats: Name[][], options: { passOn?: boolean } = {}) => {
  const fill = spares(seats.length, 3);
  return table({
    hands: seats.map((seat, index) => [...seat, ...fill[index]!]),
    top: 'amber-5',
    ...options,
  });
};

const empty = (count: number) => Array.from({ length: count }, (): Name[] => []);

describe.each([2, 3, 6])('a penalty with %i players', (players) => {
  it.each([
    ['amber-plusTwo', 2, {}],
    ['wildFour', 4, { color: 'violet' as const }],
  ])('is taken at once after %s when the next player cannot add', (name, count, extra) => {
    const { state, events } = play(start([[name], ...empty(players - 1)]), name, extra);
    expect(hands(state)[1]).toBe(3 + count);
    expect(state.penalty).toBeNull();
    expect(state.current).toBe(2 % players);
    expect(events).toContainEqual(expect.objectContaining({ reason: 'penalty', count }));
    expect(events).toContainEqual({ type: 'turnEnded', player: 1 });
  });

  it('adds up over several players until one does not add', () => {
    const chain: [Name, object][] = [
      ['amber-plusTwo', {}],
      ['coral-plusTwo', {}],
      ['wildFour', { color: 'violet' }],
      ['wildFour', { color: 'coral' }],
    ];
    const seats: Name[][] = empty(players);
    chain.forEach(([name], turn) => seats[turn % players]!.push(name));
    seats[chain.length % players]!.push('wild');
    let state = start(seats);
    for (const [name, extra] of chain.slice(0, -1)) {
      state = play(state, name, extra).state;
    }
    const next = chain.length % players;
    const before = hands(state)[next]!;
    const { state: after, events } = play(state, 'wildFour', { color: 'coral' });
    expect(events).toContainEqual(expect.objectContaining({ player: next, count: 12 }));
    expect(hands(after)[next]).toBe(before + 12);
    expect(after).toMatchObject({ penalty: null, current: (next + 1) % players });
  });

  it('waits for a player who can add, who may also take it', () => {
    const state = play(
      start([['amber-plusTwo'], ['coral-plusTwo'], ...empty(players - 2)]),
      'amber-plusTwo',
    ).state;
    expect(state).toMatchObject({ current: 1, penalty: { count: 2, kind: 'plusTwo' } });
    const taken = apply(state, 1, { type: 'take' }).state;
    expect(hands(taken)[1]).toBe(6);
    expect(taken.current).toBe(2 % players);
  });
});

describe('what can be added', () => {
  const refusal = (seats: Name[][], first: Name, second: Name) => {
    const state = play(start(seats), first, first === 'wildFour' ? { color: 'teal' } : {}).state;
    const cardId = idOf(state, 1, second);
    const color = second.startsWith('wild') ? { color: 'teal' as const } : {};
    const result = applyPileAction(state, 1, { type: 'play', cardId, ...color });
    return result.ok ? 'accepted' : result.error;
  };

  it.each([
    ['amber-plusTwo', 'amber-7'],
    ['amber-plusTwo', 'wild'],
    ['amber-plusTwo', 'amber-block'],
    ['amber-plusTwo', 'amber-turn'],
  ])('refuses on %s the card %s', (first, second) => {
    expect(refusal([[first], [second, 'coral-plusTwo']], first, second)).toBe('card-does-not-fit');
  });

  it.each(['teal-plusTwo', 'teal-1', 'wild'])('refuses on a Wild +4 the card %s', (second) => {
    const state = table({
      hands: [
        ['wildFour', 'coral-1'],
        ['wildFour', 'teal-plusTwo', 'teal-1', 'wild'],
      ],
      top: 'amber-5',
    });
    const facing = play(state, 'wildFour', { color: 'teal' }).state;
    const result = applyPileAction(facing, 1, {
      type: 'play',
      cardId: idOf(facing, 1, second),
      ...(second === 'wild' && { color: 'teal' as const }),
    });
    expect(result).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('allows a Wild +4 on a +2 also with the color in play in hand', () => {
    const state = play(start([['amber-plusTwo'], ['wildFour', 'amber-1']]), 'amber-plusTwo').state;
    expect(play(state, 'wildFour', { color: 'teal' }).events).toContainEqual(
      expect.objectContaining({ player: 0, count: 6 }),
    );
  });

  it('refuses a draw while a penalty is faced', () => {
    const state = play(start([['amber-plusTwo'], ['teal-plusTwo']]), 'amber-plusTwo').state;
    expect(applyPileAction(state, 1, { type: 'draw' })).toEqual({
      ok: false,
      error: 'penalty-pending',
    });
  });

  it('takes at once without passing on', () => {
    const state = start([['amber-plusTwo'], ['coral-plusTwo', 'wildFour'], []], { passOn: false });
    const next = play(state, 'amber-plusTwo').state;
    expect(next).toMatchObject({ penalty: null, current: 2 });
    expect(hands(next)[1]).toBe(7);
  });
});
