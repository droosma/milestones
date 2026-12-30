import { act, cleanup, render } from '@testing-library/react';
import { type JSX, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DozenHandSummary, DozenStep, DozenTableView } from '../data/dozenGame';
import { DOZEN_SCENES } from '../data/dozenScenes';
import type { ServerGameClient } from '../data/serverGame';
import { dozenCuesBetween } from '../sound/dozenCues';
import { dozenFlights } from './dozenMotions';
import { useDozenMotion } from './useDozenMotion';

const base = DOZEN_SCENES.turn!();
let view: DozenTableView;
let result: { winner: number; replay?: boolean } | null;
const listeners = new Set<() => void>();
const client = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  dozen: () => ({ view: () => view, result: () => result }),
} as unknown as ServerGameClient;

let animated: number;
let targets: Element[];
let still = false;

const Face = ({ value }: { value?: number }) => <span data-face data-value={value} />;

function Table({ bare }: { bare: boolean }): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  useDozenMotion(root, client);
  if (result !== null) return <span data-anchor="cup" />;
  return (
    <div ref={root}>
      {!bare && (
        <>
          {['draw', 'discard', 'held'].map((spot) => (
            <span key={spot} data-spot={spot}>
              <Face />
            </span>
          ))}
          <ul>
            <li data-seat-place="1" />
          </ul>
          {view.handSummary !== null &&
            [0, 1].map((seat) => <span key={seat} data-reveal={seat} />)}
          {[0, 1].flatMap((seat) =>
            Array.from({ length: 12 }, (_, slot) => (
              <span key={`${seat}-${slot}`} data-spot={`${seat}-${slot}`}>
                <Face value={5} />
              </span>
            )),
          )}
        </>
      )}
    </div>
  );
}

function show(next: Partial<DozenTableView>): void {
  view = { ...view, ...next };
  act(() => {
    for (const listener of listeners) listener();
  });
}

function change(steps: DozenStep[]): void {
  show({ move: { id: (view.move?.id ?? 0) + 1, steps } });
}

const summaryOf = (handNumber: number): DozenHandSummary => ({
  handNumber,
  closer: 1,
  doubled: false,
  starter: 1,
  rows: [],
});

function end(over: { winner: number; replay?: boolean }): void {
  result = over;
  show({});
  act(() => {
    vi.advanceTimersByTime(2000);
  });
}

const reveals = (): Element[] => [...document.querySelectorAll('[data-reveal]')];

const EVENTS: [string, DozenStep[], number][] = [
  ['my draw', [{ type: 'drew', seat: 0 }], 2],
  ['the draw of another', [{ type: 'drew', seat: 1 }], 1],
  ['a swap', [{ type: 'swapped', seat: 1, slot: 2, from: 'draw' }], 3],
  ['a card turned up', [{ type: 'turnedUp', seat: 1, slot: 2 }], 2],
  ['a cleared column', [{ type: 'cleared', seat: 1, column: 1, value: 5 }], 3],
];

beforeEach(() => {
  view = base;
  result = null;
  still = false;
  animated = 0;
  targets = [];
  listeners.clear();
  window.matchMedia = vi.fn(() => ({ matches: still }) as MediaQueryList);
  Element.prototype.animate = function (this: Element) {
    animated += 1;
    targets.push(this);
    return { cancel: () => {} } as Animation;
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(Element.prototype, 'animate');
});

describe('useDozenMotion', () => {
  it.each(EVENTS)('moves the cards of %s', (_, steps, count) => {
    render(<Table bare={false} />);
    change(steps);
    expect(animated).toBe(count);
  });

  it.each(EVENTS)('moves nothing of %s with reduced motion', (_, steps) => {
    still = true;
    render(<Table bare={false} />);
    change(steps);
    expect(animated).toBe(0);
    expect(document.body.querySelector('[inert]')).toBeNull();
  });

  it.each(EVENTS)('goes on after %s when the elements are missing', (_, steps) => {
    render(<Table bare />);
    change(steps);
    expect(animated).toBe(0);
  });
});

describe('useDozenMotion at the end of a hand', () => {
  it('turns over the revealed cards once for each hand', () => {
    render(<Table bare={false} />);
    show({ handSummary: summaryOf(1) });
    expect(targets).toEqual(reveals());
    expect(targets).toHaveLength(2);

    show({ handSummary: summaryOf(1) });
    expect(targets).toHaveLength(2);

    show({ handSummary: null });
    targets = [];
    show({ handSummary: summaryOf(2) });
    expect(targets).toEqual(reveals());
  });

  it('turns nothing with reduced motion', () => {
    still = true;
    render(<Table bare={false} />);
    show({ handSummary: summaryOf(1) });
    expect(reveals()).toHaveLength(2);
    expect(animated).toBe(0);
  });
});

describe('useDozenMotion at the end of a game', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('celebrates my win', () => {
    render(<Table bare={false} />);
    end({ winner: 0 });
    expect(animated).toBeGreaterThan(0);
    expect(document.body.querySelector('[inert]')).not.toBeNull();
  });

  it.each([
    ['my win with reduced motion', { winner: 0 }, true],
    ['the win of another', { winner: 1 }, false],
    ['a win that I saw before', { winner: 0, replay: true }, false],
  ])('does not celebrate %s', (_, over, reduced) => {
    still = reduced;
    render(<Table bare={false} />);
    end(over);
    expect(animated).toBe(0);
    expect(document.body.querySelector('[inert]')).toBeNull();
  });
});

describe('dozenFlights', () => {
  it('lifts the column of a swap that cleared it, after the card landed', () => {
    const flights = dozenFlights([
      { type: 'swapped', seat: 1, slot: 4, from: 'discard' },
      { type: 'cleared', seat: 1, column: 0, value: 9 },
    ]);

    expect(flights.map((flight) => [flight.type, flight.to, flight.delay])).toEqual([
      ['leave', '1-4', 0],
      ['leave', 'discard', 0],
      ['leave', 'discard', 420],
      ['leave', 'discard', 420],
      ['leave', 'discard', 420],
    ]);
  });

  it('turns over a card that another draws and places', () => {
    const [place] = dozenFlights([{ type: 'swapped', seat: 1, slot: 0, from: 'draw' }]);

    expect(place).toMatchObject({ type: 'fly', from: 'draw', to: '1-0', back: true });
  });
});

describe('dozenCuesBetween', () => {
  const moved = (steps: DozenStep[]): DozenTableView => ({ ...base, move: { id: 1, steps } });

  it('plays the sound of each step, softer for another player', () => {
    const steps: DozenStep[] = [
      { type: 'swapped', seat: 1, slot: 0, from: 'draw' },
      { type: 'cleared', seat: 1, column: 0, value: 2 },
    ];

    expect(dozenCuesBetween(base, moved(steps))).toEqual([
      { name: 'discard', level: 0.45 },
      { name: 'add', level: 0.45 },
    ]);
  });

  it('plays nothing after a reconnect, and the end of a hand once', () => {
    const summary = { handNumber: 2, closer: 1, doubled: false, starter: 1, rows: [] };
    const ended = { ...base, handSummary: summary };

    expect(dozenCuesBetween(base, { ...moved([{ type: 'drew', seat: 1 }]), joins: 2 })).toEqual([]);
    expect(dozenCuesBetween(base, ended)).toEqual([{ name: 'hand-end', level: 1 }]);
    expect(dozenCuesBetween(ended, ended)).toEqual([]);
    expect(dozenCuesBetween(ended, base)).toEqual([{ name: 'deal', level: 1 }]);
  });
});
