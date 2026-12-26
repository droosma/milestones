import { act, cleanup, render } from '@testing-library/react';
import { type JSX, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PILE_SCENES } from '../data/pileScenes';
import type { PileTableView } from '../data/pileGame';
import type { ServerGameClient } from '../data/serverGame';
import { usePileMotion } from './usePileMotion';

const base = PILE_SCENES.turn!();
let view: PileTableView;
const listeners = new Set<() => void>();
const client = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  pileUp: () => ({ view: () => view, result: () => null }),
} as unknown as ServerGameClient;

const animated: (string | undefined)[] = [];
let still = false;

function Table({ bare }: { bare: boolean }): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  usePileMotion(root, client);
  return (
    <div ref={root}>
      {!bare && (
        <>
          <strong data-anchor="penalty">+2</strong>
          <div data-anchor="direction">
            <svg data-anchor="arrow" />
          </div>
        </>
      )}
    </div>
  );
}

function change(patch: Partial<PileTableView>): void {
  view = { ...view, ...patch };
  act(() => {
    for (const listener of listeners) listener();
  });
}

beforeEach(() => {
  view = base;
  still = false;
  animated.length = 0;
  listeners.clear();
  window.matchMedia = vi.fn(() => ({ matches: still }) as MediaQueryList);
  Element.prototype.animate = function (this: HTMLElement) {
    animated.push(this.dataset.anchor);
    return { cancel: () => {} } as Animation;
  };
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'animate');
});

const MOVE: Partial<PileTableView> = { penalty: { count: 4, kind: 'plusTwo' }, direction: -1 };

describe('usePileMotion', () => {
  it('pops the penalty and turns the direction line', () => {
    render(<Table bare={false} />);
    change(MOVE);
    expect(animated).toEqual(['penalty', 'arrow']);
  });

  it('moves nothing with reduced motion', () => {
    still = true;
    render(<Table bare={false} />);
    change(MOVE);
    expect(animated).toEqual([]);
  });

  it('goes on when the elements are missing', () => {
    render(<Table bare />);
    change({ ...MOVE, hand: base.hand.slice(1), discardTop: base.hand[0]! });
    expect(animated).toEqual([]);
  });
});
