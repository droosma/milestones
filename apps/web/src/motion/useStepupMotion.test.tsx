import { act, cleanup, render } from '@testing-library/react';
import { type JSX, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServerGameClient } from '../data/serverGame';
import type { StepupStep, StepupTableView } from '../data/stepupGame';
import { STEPUP_SCENES } from '../data/stepupScenes';
import { stepupCuesBetween } from '../sound/stepupCues';
import { GAP_MS, MAX_MS, TRAVEL_MS, stepupFlights, waitFor } from './stepupMotions';
import { useStepupMotion } from './useStepupMotion';

const base = STEPUP_SCENES.turn!();
const card = { id: 900, kind: 'number', color: 'teal', value: 4 } as const;
let view: StepupTableView;
let result: { winner: number; replay?: boolean } | null;
const listeners = new Set<() => void>();
const client = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  stepup: () => ({ view: () => view, result: () => result }),
} as unknown as ServerGameClient;

let delays: number[];
let still = false;

const Face = () => <span />;

function Table({ bare }: { bare: boolean }): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  useStepupMotion(root, client);
  if (result !== null) return <span data-anchor="cup" />;
  return (
    <div ref={root}>
      {!bare && (
        <>
          {['build-0', 'own', 'discard-0', 'hand-900', 'seat-own-1', 'theirs-1-0'].map((spot) => (
            <span key={spot} data-spot={spot}>
              <Face />
            </span>
          ))}
          <ul>
            <li data-seat-place="1" />
          </ul>
          <span data-anchor="turn" />
          <span data-flight="900">
            <Face />
          </span>
        </>
      )}
    </div>
  );
}

function show(next: Partial<StepupTableView>): void {
  view = { ...view, ...next };
  act(() => {
    for (const listener of listeners) listener();
  });
}

function change(steps: StepupStep[]): void {
  show({ move: { id: (view.move?.id ?? 0) + 1, steps } });
}

const built = (seat: number, from: 'hand' | 'own' | 'discard' = 'hand'): StepupStep => ({
  type: 'built',
  seat,
  from,
  ...(from === 'discard' && { pile: 0 }),
  onto: 0,
  card,
  number: 4,
});

const EVENTS: [string, StepupStep[], number][] = [
  ['my card from the hand', [built(0)], 3],
  ['a card of the own pile of another', [built(1, 'own'), { type: 'turned', seat: 1 }], 4],
  ['a card of my discard pile', [built(0, 'discard')], 3],
  ['a full pile', [built(1), { type: 'setAside', seat: 1, onto: 0, card }], 4],
  ['the discard of another', [{ type: 'discarded', seat: 1, pile: 0, card }], 2],
];

beforeEach(() => {
  view = base;
  result = null;
  still = false;
  delays = [];
  listeners.clear();
  window.matchMedia = vi.fn(() => ({ matches: still }) as MediaQueryList);
  Element.prototype.animate = function (_: unknown, options: unknown) {
    delays.push((options as KeyframeAnimationOptions).delay ?? 0);
    return { cancel: () => {} } as Animation;
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'animate');
});

describe('useStepupMotion', () => {
  it.each(EVENTS)('moves the cards of %s', (_, steps, count) => {
    render(<Table bare={false} />);
    change(steps);
    expect(delays).toHaveLength(count);
  });

  it.each(EVENTS)('moves nothing of %s with reduced motion', (_, steps) => {
    still = true;
    render(<Table bare={false} />);
    change(steps);
    expect(delays).toEqual([]);
    expect(document.body.querySelector('[inert]')).toBeNull();
  });

  it.each(EVENTS)('goes on after %s when the elements are missing', (_, steps) => {
    render(<Table bare />);
    change(steps);
    expect(delays).toEqual([]);
  });

  it('lets the plays of another follow each other, within 2 seconds in all', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    render(<Table bare={false} />);
    const starts = Array.from({ length: 10 }, () => {
      delays = [];
      change([built(1)]);
      return delays.at(-2)!;
    });

    expect(starts.slice(0, 3)).toEqual([0, GAP_MS, 2 * GAP_MS]);
    expect(Math.max(...starts)).toBeLessThan(MAX_MS);
  });

  it('does not make me wait for the plays of another', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    render(<Table bare={false} />);
    change([built(1)]);
    delays = [];
    change([built(0)]);
    expect(Math.max(...delays)).toBe(0);
  });

  it('keeps the older top until the earlier card of a queued pile has landed', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    render(<Table bare={false} />);
    change([built(1)]);
    delays = [];
    change([built(1)]);

    expect(delays).toEqual([TRAVEL_MS, GAP_MS, 0]);
  });

  it('celebrates the start of my turn', () => {
    view = { ...base, step: 'done' };
    render(<Table bare={false} />);
    show({ step: 'play' });

    expect(delays).toHaveLength(1);
  });

  it('celebrates my win', () => {
    vi.useFakeTimers();
    render(<Table bare={false} />);
    result = { winner: 0 };
    show({});
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(delays.length).toBeGreaterThan(0);
  });

  it('keeps the longest motion within the limit', () => {
    expect(waitFor(0, 10_000, 840)).toBe(MAX_MS - 840);
    expect(waitFor(500, 100, 420)).toBe(0);
  });
});

describe('stepupFlights', () => {
  it('lifts a full pile after its last card landed', () => {
    const flights = stepupFlights([built(1), { type: 'setAside', seat: 1, onto: 0, card }]);

    expect(flights.map(({ type, delay }) => [type, delay])).toEqual([
      ['fly', 0],
      ['lift', 420],
    ]);
  });
});

describe('stepupCuesBetween', () => {
  const moved = (steps: StepupStep[]): StepupTableView => ({ ...base, move: { id: 1, steps } });

  it('plays one sound of a kind, softer for another player', () => {
    expect(stepupCuesBetween(base, moved([built(1), built(1)]))).toEqual([
      { name: 'add', level: 0.45 },
    ]);
  });

  it('deals at a first view of a new game', () => {
    const untouched = (seat: StepupTableView['you']) => ({
      ...seat,
      pileCount: 20,
      discards: [[], [], [], []],
    });
    const dealt: StepupTableView = {
      ...base,
      you: { ...base.you, ...untouched(base.you) },
      opponents: base.opponents.map((each) => ({ ...each, ...untouched(each) })),
      building: base.building.map(() => ({ number: 0, top: null })),
    };

    expect(stepupCuesBetween(null, dealt)).toEqual([{ name: 'deal', level: 1 }]);
  });

  it('tells when my turn starts', () => {
    expect(stepupCuesBetween({ ...base, step: 'done' }, base)).toEqual([
      { name: 'your-turn', level: 1 },
    ]);
  });

  it('plays nothing after a reconnect and nothing at a first view of a running game', () => {
    expect(stepupCuesBetween(base, { ...moved([built(1)]), joins: 2 })).toEqual([]);
    expect(stepupCuesBetween(null, base)).toEqual([]);
  });
});
