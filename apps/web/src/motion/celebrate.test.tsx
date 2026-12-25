import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useRef, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createFakeGameClient,
  type GameClient,
  GameContext,
  type GameResult,
  type HandSummary,
  type TableView,
} from '../data/game';
import { TableBody } from '../screens/table/TableScreen';
import { freeSpot } from './celebrate';
import { setMotionSwitch } from './preference';
import { useCardMotion } from './useCardMotion';

let reduced: boolean;
const vibrate = vi.fn();

beforeEach(() => {
  reduced = false;
  vibrate.mockClear();
  setMotionSwitch(true);
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  Element.prototype.animate = function () {
    return { onfinish: null, cancel: () => {} } as unknown as Animation;
  };
});

afterEach(() => {
  cleanup();
  setMotionSwitch(true);
  Reflect.deleteProperty(Element.prototype, 'animate');
  Reflect.deleteProperty(navigator, 'vibrate');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The fake client of a scene, with `set` to show another view and `end` to
 *  end the game. */
function testClient(patch: Partial<TableView> = {}) {
  const fake = createFakeGameClient('standard-hand3');
  let view: TableView = { ...fake.view(), ...patch };
  let result: GameResult | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => listeners.forEach((listener) => listener());
  const client: GameClient = {
    ...fake,
    view: () => view,
    result: () => result,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (next: Partial<TableView>): void => {
    act(() => {
      view = { ...view, ...next };
      notify();
    });
  };
  return {
    client,
    set,
    end(winner: GameResult['winner'], replay = false): void {
      fake.resign();
      act(() => {
        result = { ...fake.result()!, winner, replay };
        view = { ...view };
        notify();
      });
    },
  };
}

function Table({ client }: { client: GameClient }) {
  const root = useRef<HTMLDivElement>(null);
  useCardMotion(root, client);
  const view = useSyncExternalStore(client.subscribe, client.view);
  return client.result() !== null ? (
    <div data-anchor="cup">Result</div>
  ) : (
    <GameContext.Provider value={client}>
      <div ref={root}>
        <TableBody key={view.handNumber} />
      </div>
    </GameContext.Provider>
  );
}

const labels = (): (string | null)[] =>
  [...document.querySelectorAll('[aria-hidden][inert] > b')].map((label) => label.textContent);
const bits = (): number => document.querySelectorAll('[aria-hidden][inert] > i').length;
const wait = (ms = 2_000): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

const score = { points: 25, total: 60, milestone: 4, advanced: false };
const summaryOf = (handNumber: number): HandSummary => ({
  handNumber,
  wentOut: 1,
  byDiscard: true,
  you: score,
  opponents: [score],
  starter: 0,
  suddenDeath: false,
});

/** You and the opponent lay down. */
function layDown({ client, set }: ReturnType<typeof testClient>): void {
  const view = client.view();
  set({
    you: { ...view.you, laidDown: true },
    opponents: [{ ...view.opponents[0]!, laidDown: true }],
  });
}

const notLaidDown = (): Partial<TableView> => {
  const opponent = createFakeGameClient('standard-hand3').view().opponents[0]!;
  return { opponents: [{ ...opponent, laidDown: false, melds: [] }] };
};

describe('the moments', () => {
  it('celebrates a lay down once, hidden from screen readers', () => {
    const game = testClient(notLaidDown());
    render(<Table client={game.client} />);
    layDown(game);
    wait(400);
    expect(labels()).toEqual([
      `Milestone ${game.client.view().you.progress.milestone}!`,
      'Laid down',
    ]);
    expect(bits()).toBe(22);
    expect(screen.queryByRole('img', { name: /Milestone 3!/ })).toBeNull();
    game.set({ lastEvent: 'again' });
    wait(400);
    expect(labels()).toHaveLength(2);
  });

  it('fills the segment of the trail that is laid down', () => {
    const game = testClient(notLaidDown());
    render(<Table client={game.client} />);
    const segments = (): string[] =>
      [...document.querySelectorAll('[data-anchor="seat-1"] [data-anchor="trail"] > div')].map(
        (segment) => segment.className,
      );
    const before = segments();
    layDown(game);
    const { milestone } = game.client.view().opponents[0]!;
    const after = segments();
    expect(after[milestone - 1]).toBe(before[0]); // done, as the first one
    expect(after.filter((name, index) => name !== before[index])).toHaveLength(1);
  });

  it('says who is blocked', () => {
    const game = testClient();
    render(<Table client={game.client} />);
    game.set({ block: { at: 0, count: 1 } });
    wait(300);
    expect(labels()).toEqual(['You are blocked']);
    game.set({ block: { at: 1, count: 2 } });
    wait(300);
    expect(labels()).toContain('Blocked!');
  });

  it('vibrates once when your turn comes', () => {
    const game = testClient({ step: 'done' });
    render(<Table client={game.client} />);
    expect(vibrate).not.toHaveBeenCalled();
    game.set({ step: 'draw' });
    game.set({ lastEvent: 'again' });
    expect(vibrate.mock.calls).toEqual([[35]]);
  });

  it('counts the points of a hand up to the exact value, which alone is read', () => {
    const game = testClient({ step: 'done' });
    render(<Table client={game.client} />);
    const { handNumber } = game.client.view();
    game.set({ handNumber: handNumber + 1, handSummary: summaryOf(handNumber) });
    const counted = [...document.querySelectorAll<HTMLElement>('[data-count]')];
    expect(counted.map((number) => number.textContent)).toEqual(['0', '35', '0', '35']);
    for (const number of counted) {
      expect(number.getAttribute('aria-hidden')).toBe('true');
    }
    wait(1_000);
    expect(counted.map((number) => number.textContent)).toEqual(['25', '60', '25', '60']);
  });

  it('bursts three times for a win', () => {
    const game = testClient();
    render(<Table client={game.client} />);
    game.end(0);
    wait();
    expect(bits()).toBe(3 * 34);
  });

  it('shows nothing for a loss or a game that was over before', () => {
    for (const [winner, replay] of [
      [1, false],
      [0, true],
    ] as const) {
      const game = testClient();
      render(<Table client={game.client} />);
      game.end(winner, replay);
      wait();
      expect(bits()).toBe(0);
      cleanup();
    }
  });

  it('shows nothing for what was already there on a load or a reload', () => {
    const game = testClient({
      step: 'draw',
      block: { at: 0, count: 1 },
      handSummary: summaryOf(2),
    });
    render(<Table client={game.client} />);
    wait();
    expect(labels()).toEqual([]);
    expect(bits()).toBe(0);
    expect(vibrate).not.toHaveBeenCalled();
    expect(document.querySelector('[data-count]')?.textContent).toBe('25');
  });

  it.each([
    ['reduced motion', () => (reduced = true)],
    ['the switch off', () => setMotionSwitch(false)],
  ])('shows and vibrates nothing with %s', (_, turnOff) => {
    turnOff();
    const game = testClient({ ...notLaidDown(), step: 'done' });
    render(<Table client={game.client} />);
    layDown(game);
    game.set({ step: 'draw', block: { at: 0, count: 1 } });
    wait();
    const { handNumber } = game.client.view();
    game.set({ handNumber: handNumber + 1, handSummary: summaryOf(handNumber) });
    expect(document.querySelector('[data-count]')).toBeNull();
    game.set({ handSummary: null });
    game.end(0);
    wait();
    expect(labels()).toEqual([]);
    expect(bits()).toBe(0);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('takes the labels away when the screen changes', () => {
    const game = testClient();
    const { unmount } = render(<Table client={game.client} />);
    game.set({ block: { at: 0, count: 1 } });
    wait(300);
    const { handNumber } = game.client.view();
    game.set({ handNumber: handNumber + 1, handSummary: summaryOf(handNumber) });
    expect(labels()).toEqual([]);
    game.set({ handSummary: null, block: { at: 0, count: 2 } });
    wait(300);
    expect(labels()).toHaveLength(1);
    game.end(1);
    expect(labels()).toEqual([]);
    unmount();
    expect(document.querySelector('[aria-hidden][inert]')).toBeNull();
  });
});

describe('a celebration that fails', () => {
  const layers = (): number => document.querySelectorAll('body > [aria-hidden][inert]').length;

  /** From now on the animation of an element that matches `selector` throws. */
  const breakAnimation = (selector: string): void => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { animate } = Element.prototype;
    Element.prototype.animate = function (this: Element, ...args) {
      if (this.matches(selector)) {
        throw new TypeError('no animation');
      }
      return animate.apply(this, args);
    };
  };

  it('keeps the table, and takes away what was on show and what waits', () => {
    // Not your draw yet, so that the next change can begin your turn.
    const game = testClient({ ...notLaidDown(), step: 'play' });
    render(<Table client={game.client} />);
    game.set({ block: { at: 0, count: 1 } });
    wait(400);
    expect(labels()).toHaveLength(1);
    breakAnimation('[data-anchor="turn"]');

    // The lay down waits for its label when the turn ring fails.
    game.set({
      step: 'draw',
      opponents: [{ ...game.client.view().opponents[0]!, laidDown: true }],
    });

    expect(layers()).toBe(0);
    wait();
    expect(layers()).toBe(0);
    expect(screen.getByRole('group', { name: 'Your hand' })).toBeDefined();
  });

  it('takes away a label that a delayed step left half made', () => {
    const game = testClient();
    render(<Table client={game.client} />);
    breakAnimation('b');

    game.set({ block: { at: 0, count: 1 } });
    wait();

    expect(layers()).toBe(0);
    expect(screen.getByRole('group', { name: 'Your hand' })).toBeDefined();
  });

  it('keeps the result, and takes away a burst that a win left half made', () => {
    const game = testClient();
    render(<Table client={game.client} />);
    breakAnimation('i');

    game.end(0);
    wait();

    expect(layers()).toBe(0);
    expect(screen.getByText('Result')).toBeDefined();
  });
});

describe('a page that moves', () => {
  it.each(['scroll', 'resize'] as const)('keeps what still waits after a %s', (type) => {
    const game = testClient(notLaidDown());
    render(<Table client={game.client} />);
    layDown(game);
    fireEvent(window, new Event(type));
    wait(400);
    expect(labels()).toHaveLength(2);
    expect(bits()).toBe(22);
    fireEvent(window, new Event(type));
    expect(labels()).toEqual([]);
    expect(bits()).toBe(22);
  });

  it('keeps the bursts of a win after a scroll', () => {
    const game = testClient();
    render(<Table client={game.client} />);
    game.end(0);
    fireEvent.scroll(window);
    wait();
    expect(bits()).toBe(3 * 34);
  });

  it('takes the labels away after a scroll in StrictMode too', () => {
    const game = testClient();
    render(
      <StrictMode>
        <Table client={game.client} />
      </StrictMode>,
    );
    game.set({ block: { at: 0, count: 1 } });
    wait(300);
    expect(labels()).toHaveLength(1);
    fireEvent.scroll(window);
    expect(labels()).toEqual([]);
  });
});

describe('a label and the cards', () => {
  const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height }) as DOMRect;

  /** jsdom lays nothing out: the hand, its cards and a label get a size here,
   *  and every other element has none. */
  function layOut(card: () => DOMRect): void {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.matches('[data-zone="hand"]')) return rect(0, 600, 1024, 100);
      if (this.matches('[data-zone="hand"] [data-card]')) return card();
      return rect(0, 0, 0, 0);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
  }

  it('leaves the room a card of the hand lifts into', () => {
    layOut(() => rect(0, 600, 1024, 100));
    const game = testClient();
    render(<Table client={game.client} />);
    game.set({ block: { at: 0, count: 1 } });
    wait(300);
    const label = document.querySelector<HTMLElement>('[aria-hidden][inert] > b')!;
    const bottom = Number.parseFloat(label.style.top) + (40 * 1.15 + 100 * 0.06) / 2;
    expect(bottom).toBeLessThanOrEqual(600 - 22);
  });

  it('drops a label that a change of the view put a card under', () => {
    let card = rect(0, 600, 1024, 100);
    layOut(() => card);
    const game = testClient();
    render(<Table client={game.client} />);
    game.set({ block: { at: 0, count: 1 } });
    wait(300);
    game.set({ lastEvent: 'again' });
    expect(labels()).toHaveLength(1);
    card = rect(0, 500, 1024, 200);
    game.set({ lastEvent: 'and again' });
    expect(labels()).toEqual([]);
  });
});

describe('one label for each player', () => {
  const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height }) as DOMRect;
  const all = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>('[aria-hidden][inert] > b'),
  ];

  /** A hand in the middle of the window, with one narrow card in its middle. */
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const x = Number.parseFloat((this as HTMLElement).style.translate || '0');
      if (this.matches('[data-zone="hand"]')) return rect(212 + x, 600, 600, 100);
      if (this.matches('[data-zone="hand"] [data-card]')) return rect(482 + x, 600, 60, 100);
      return rect(0, 0, 0, 0);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
  });

  it('replaces the label of two blocks in a row, at the same place', () => {
    const game = testClient();
    render(<Table client={game.client} />);
    game.set({ block: { at: 0, count: 1 } });
    wait(300);
    const [first] = all();
    const { left, top } = first!.style;
    game.set({ block: { at: 0, count: 2 } });
    wait(300);
    expect(labels()).toEqual(['You are blocked']);
    expect(all()[0]).not.toBe(first);
    expect([all()[0]!.style.left, all()[0]!.style.top]).toEqual([left, top]);
    expect(left).toBe('512px');
  });

  it('centres a block on a new hand that still slides or shakes', () => {
    const game = testClient({ step: 'done' });
    render(<Table client={game.client} />);
    game.set({ handNumber: game.client.view().handNumber + 1 });
    game.set({ block: { at: 0, count: 1 } });
    document.querySelector<HTMLElement>('[data-zone="hand"]')!.style.translate = '-7px';
    wait(300);
    expect(all().map((label) => label.style.left)).toEqual(['512px']);
  });

  it('shows one for each player for a block with a lay down', () => {
    const game = testClient(notLaidDown());
    render(<Table client={game.client} />);
    const opponent = game.client.view().opponents[0]!;
    game.set({ opponents: [{ ...opponent, laidDown: true }], block: { at: 0, count: 1 } });
    wait(400);
    expect(labels()).toEqual(['You are blocked', 'Laid down']);
    game.set({ block: { at: 1, count: 2 } });
    wait(300);
    expect(labels()).toEqual(['You are blocked', 'Blocked!']);
  });
});

describe('freeSpot', () => {
  const window = { width: 390, height: 844 };
  const size = { width: 100, height: 40 };
  const card = { left: 100, top: 400, width: 200, height: 80 };

  it('keeps the wanted place when it is free', () => {
    expect(freeSpot({ x: 195, y: 200 }, size, [card], window)).toEqual({ x: 195, y: 200 });
  });

  it('moves off a card to the nearest free place, inside the window', () => {
    const spot = freeSpot({ x: 195, y: 430 }, size, [card], window)!;
    const clear =
      spot.y + 20 <= card.top ||
      spot.y - 20 >= card.top + card.height ||
      spot.x + 50 <= card.left ||
      spot.x - 50 >= card.left + card.width;
    expect(clear).toBe(true);
    expect(spot.x).toBe(195);
    expect(Math.abs(spot.y - 430)).toBeLessThanOrEqual(66);
    expect(freeSpot({ x: 0, y: 0 }, size, [], window)).toEqual({ x: 50, y: 20 });
  });

  it('gives no place when there is none', () => {
    const all = { left: 0, top: 0, width: 390, height: 844 };
    expect(freeSpot({ x: 195, y: 430 }, size, [all], window)).toBeNull();
  });
});

describe('a lay down that ends the hand of a race', () => {
  it('is celebrated over the sheet of the hand', () => {
    const table = testClient({ race: true });
    const { you, handNumber } = table.client.view();
    render(<Table client={table.client} />);
    table.set({
      step: 'done',
      handNumber: handNumber + 1,
      handSummary: {
        ...summaryOf(handNumber),
        wentOut: null,
        bothLaidDown: true,
        you: { ...score, advanced: true },
      },
    });
    wait(500);
    expect(screen.getByRole('dialog', { name: 'Both laid down' })).toBeDefined();
    expect(labels()).toEqual([`Milestone ${you.progress.milestone}!`]);
    expect(bits()).toBeGreaterThan(0);
  });

  it('marks the row of the opponent when their lay down ends the hand', () => {
    const table = testClient({ race: true });
    const { you, opponents, handNumber } = table.client.view();
    const opponent = opponents[0]!;
    table.set({
      you: { ...you, laidDown: true },
      opponents: [{ ...opponent, laidDown: false }],
    });
    render(<Table client={table.client} />);
    table.set({
      step: 'done',
      handNumber: handNumber + 1,
      you: { ...you, laidDown: false },
      handSummary: {
        ...summaryOf(handNumber),
        wentOut: null,
        bothLaidDown: true,
        opponents: [{ ...score, advanced: true }],
      },
    });
    wait(500);
    expect(screen.getByRole('dialog', { name: 'Both laid down' })).toBeDefined();
    expect(labels()).toEqual(['Laid down']);
  });
});

describe('the moments of a group', () => {
  const table = () => createFakeGameClient('group-3').view();

  it('labels the tile of who laid down', () => {
    const [mira, ben] = table().opponents;
    const game = testClient({ ...table(), opponents: [mira!, { ...ben!, laidDown: false }] });
    render(<Table client={game.client} />);

    game.set({ opponents: [mira!, { ...ben!, laidDown: true }] });
    wait(400);

    expect(labels()).toEqual(['Laid down']);
  });

  it('shakes the tile of who is blocked', () => {
    const shaken: (string | null)[] = [];
    Element.prototype.animate = function (this: Element) {
      shaken.push(this.getAttribute('data-anchor'));
      return { onfinish: null, cancel: () => {} } as unknown as Animation;
    };
    const game = testClient(table());
    render(<Table client={game.client} />);

    game.set({ block: { at: 2, count: 1 } });
    wait(400);

    expect(shaken).toContain('seat-2');
  });
});
