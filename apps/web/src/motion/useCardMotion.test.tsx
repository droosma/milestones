import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakeGameClient, GameContext, type GameClient, type TableView } from '../data/game';
import { TableBody } from '../screens/table/TableScreen';
import { useCardMotion } from './useCardMotion';

type FakeAnimation = { onfinish: (() => void) | null; cancel: () => void };

let animations: { element: Element; animation: FakeAnimation }[];
let reduced: boolean;

beforeEach(() => {
  animations = [];
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  Element.prototype.animate = function (this: Element) {
    const animation: FakeAnimation = { onfinish: null, cancel: () => {} };
    animations.push({ element: this, animation });
    return animation as unknown as Animation;
  };
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The fake client of a scene, with `set` to show another view. */
function testClient(scene = 'standard-hand3') {
  const fake = createFakeGameClient(scene);
  let view = fake.view();
  const listeners = new Set<() => void>();
  const notify = (): void => listeners.forEach((listener) => listener());
  fake.subscribe(() => {
    view = fake.view();
    notify();
  });
  const client: GameClient = {
    ...fake,
    view: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    client,
    set(patch: Partial<TableView>): void {
      act(() => {
        view = { ...view, ...patch };
        notify();
      });
    },
  };
}

function Table({ client }: { client: GameClient }) {
  const root = useRef<HTMLDivElement>(null);
  useCardMotion(root, client);
  const view = useSyncExternalStore(client.subscribe, client.view);
  return (
    <GameContext.Provider value={client}>
      <div ref={root}>
        <TableBody key={view.handNumber} />
      </div>
    </GameContext.Provider>
  );
}

const copies = (): Element[] => [...document.querySelectorAll('[aria-hidden][inert] > div')];
const names = (): (string | null)[] =>
  [...screen.getAllByRole('button'), ...screen.getAllByRole('img')].map((element) =>
    element.getAttribute('aria-label'),
  );
const land = (): void => {
  for (const { animation } of animations) animation.onfinish?.();
};

it('shows a first load without flights', () => {
  render(<Table client={testClient().client} />);
  expect(animations).toHaveLength(0);
});

it('flies a copy that changes no name and leaves nothing behind', () => {
  const { client } = testClient();
  render(<Table client={client} />);
  act(() => client.draw('pile'));
  expect(copies()).toHaveLength(1);
  const during = names();
  expect(document.querySelectorAll('[inert] [aria-label], [inert] [data-card]')).toHaveLength(0);
  act(land);
  expect(copies()).toHaveLength(0);
  expect(names()).toEqual(during);
});

it('drops a running flight for the next change', () => {
  const { client } = testClient();
  render(<Table client={client} />);
  act(() => client.draw('pile'));
  const first = copies()[0];
  act(() => client.discard(client.view().you.hand[0]!.id));
  expect(copies()).toHaveLength(1);
  expect(copies()[0]).not.toBe(first);
});

it('keeps a flight over a change that moves no card', () => {
  const { client, set } = testClient();
  render(<Table client={client} />);
  act(() => client.draw('pile'));
  const flying = copies()[0];
  set({ lastEvent: 'You drew from the pile' });
  expect(copies()[0]).toBe(flying);
});

it('deals a new hand once the sheet of the last one is closed', () => {
  const { client, set } = testClient();
  render(<Table client={client} />);
  const view = client.view();
  const score = { points: 0, total: 0, milestone: 1, advanced: false };
  set({
    handNumber: view.handNumber + 1,
    handSummary: {
      handNumber: view.handNumber,
      wentOut: 0,
      byDiscard: true,
      you: score,
      opponents: [score],
      starter: 0,
      suddenDeath: false,
    },
  });
  // The discard that went out: your whole hand leaves for the pile.
  expect(copies()).toHaveLength(view.you.hand.length);
  set({ handSummary: null });
  expect(copies()).toHaveLength(view.you.hand.length + view.opponents[0]!.handCount);
});

it('shows the lay down of the opponent that ends a hand', () => {
  const { client, set } = testClient();
  render(<Table client={client} />);
  const view = client.view();
  const score = { points: 0, total: 0, milestone: 1, advanced: false };
  set({
    handNumber: view.handNumber + 1,
    handSummary: {
      handNumber: view.handNumber,
      wentOut: 1,
      byDiscard: false,
      you: score,
      opponents: [score],
      starter: 0,
      suddenDeath: false,
    },
  });
  expect(copies()).toHaveLength(view.opponents[0]!.handCount);
});

it('lets the last move land when the result takes the place of the table', () => {
  const { client } = testClient();
  function Ending({ over }: { over: boolean }) {
    const root = useRef<HTMLDivElement>(null);
    useCardMotion(root, client);
    useSyncExternalStore(client.subscribe, client.view);
    return over ? (
      <p>Result</p>
    ) : (
      <GameContext.Provider value={client}>
        <div ref={root}>
          <TableBody />
        </div>
      </GameContext.Provider>
    );
  }
  const { rerender } = render(<Ending over={false} />);
  act(() => client.draw('pile'));
  rerender(<Ending over />);
  expect(copies()).toHaveLength(1);
});

it('shows the old discard until the new card lands', () => {
  const { client } = testClient();
  render(<Table client={client} />);
  act(() => client.draw('pile'));
  act(() => client.discard(client.view().you.hand[0]!.id));
  expect(document.querySelectorAll('[aria-hidden][inert] > span')).toHaveLength(1);
  act(land);
  expect(document.querySelectorAll('[aria-hidden][inert] > *')).toHaveLength(0);
});

describe.each([3, 6])('a Flip group of %i', (players) => {
  it('flips in both directions, and no tile moves', () => {
    const warn = vi.spyOn(console, 'warn');
    const { client, set } = testClient('group-flip-6');
    set({ opponents: client.view().opponents.slice(0, players - 1) });
    render(<Table client={client} />);
    const side = client.view().side;
    const other = side === 'color' ? 'wild' : 'color';

    for (const next of [other, side] as const) {
      animations = [];
      set({ side: next, discardCount: client.view().discardCount + 1 });
      expect(animations.length).toBeGreaterThan(0);
      for (const { element } of animations) {
        expect(element.closest('[data-seat-place]')).toBeNull();
      }
    }
    expect(warn).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Your hand' })).toBeDefined();
  });
});

it('keeps the table when a motion fails, and leaves nothing behind', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Element.prototype.animate = () => {
    throw new TypeError('no animation');
  };
  const { client } = testClient();
  render(<Table client={client} />);
  const cards = client.view().you.hand.length;

  act(() => client.draw('pile'));

  expect(client.view().you.hand).toHaveLength(cards + 1);
  expect(screen.getByRole('group', { name: 'Your hand' })).toBeDefined();
  expect(document.querySelectorAll('[aria-hidden][inert]')).toHaveLength(0);
});

describe('without motion', () => {
  it('does nothing for a player who asked for less motion', () => {
    reduced = true;
    const { client } = testClient();
    render(<Table client={client} />);
    act(() => client.draw('pile'));
    expect(animations).toHaveLength(0);
    expect(copies()).toHaveLength(0);
  });

  it('does nothing in a hidden tab', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { client } = testClient();
    render(<Table client={client} />);
    act(() => client.draw('pile'));
    expect(animations).toHaveLength(0);
  });
});
