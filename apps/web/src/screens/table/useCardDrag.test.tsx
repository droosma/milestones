import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type GameClient, GameContext, createFakeGameClient } from '../../data/game';
import { useCardMotion } from '../../motion/useCardMotion';
import { TableBody } from './TableScreen';
import { warmUpTable } from './test-warm-up';

warmUpTable();

/** What lies under the pointer when it lets go. */
let under: Element | null;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  under = null;
  document.elementFromPoint = () => under;
});

afterEach(() => {
  // A drag leaves a timer that stops swallowing its click.
  vi.runOnlyPendingTimers();
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'elementFromPoint');
  Reflect.deleteProperty(Element.prototype, 'animate');
});

function Table({ client }: { client: GameClient }) {
  const root = useRef<HTMLDivElement>(null);
  useCardMotion(root, client);
  useSyncExternalStore(client.subscribe, client.view);
  return (
    <GameContext.Provider value={client}>
      <div ref={root}>
        <TableBody />
      </div>
    </GameContext.Provider>
  );
}

/** The standard table in the play step, or laid down with a card to add. */
function table(state: 'draw' | 'play' | 'laid-down'): GameClient {
  const client = createFakeGameClient('standard-hand3');
  if (state !== 'draw') {
    client.draw('pile');
  }
  if (state === 'laid-down') {
    const { hand } = client.view().you;
    const ids = (positions: number[]) => positions.map((position) => hand[position]!.id);
    client.layDown([{ cardIds: ids([0, 1, 2, 11]) }, { cardIds: ids([3, 4, 5, 6]) }]);
  }
  vi.spyOn(client, 'discard');
  vi.spyOn(client, 'hit');
  vi.spyOn(client, 'draw');
  render(<Table client={client} />);
  return client;
}

const card = (name: RegExp): HTMLElement => screen.getByRole('button', { name });
const pile = (): HTMLElement => screen.getByRole('button', { name: /^Discard pile/ });

function pointer(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
  element: Element | Window,
  x: number,
): void {
  const event = createEvent[type](element);
  for (const [key, value] of Object.entries({
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: 0,
  })) {
    Object.defineProperty(event, key, { value });
  }
  fireEvent(element, event);
}

/** Presses on `from`, moves `by` px and lets go over `to`. */
function drag(from: HTMLElement, to: Element | null, by = 100, end: 'up' | 'cancel' = 'up'): void {
  pointer('pointerDown', from, 0);
  pointer('pointerMove', window, by);
  under = to;
  pointer(end === 'up' ? 'pointerUp' : 'pointerCancel', window, by);
  act(() => {
    vi.runOnlyPendingTimers();
  });
}

describe('a card held near the edge of a scrolling area', () => {
  /** A box 50 px high with 200 px of content, its top at `top`. */
  function box(overflowY: string, top: number): HTMLElement {
    const element = document.createElement('div');
    element.style.overflowY = overflowY;
    Object.defineProperties(element, {
      scrollHeight: { value: 200 },
      clientHeight: { value: 50 },
      scrollTop: { value: 100, writable: true },
    });
    element.getBoundingClientRect = () => new DOMRect(0, top, 100, 50);
    return element;
  }
  const wait = (): void => {
    act(() => {
      vi.advanceTimersByTime(100);
    });
  };
  /** Holds a card still at y 0, over `element`. */
  function hold(element: HTMLElement): void {
    table('play');
    under = element;
    pointer('pointerDown', card(/^coral 3/), 0);
    pointer('pointerMove', window, 50);
  }
  afterEach(() => {
    under?.closest('body > div[style]')?.remove();
  });

  it.each(['pointerUp', 'pointerCancel'] as const)(
    'keeps scrolling a resting card down until %s',
    (end) => {
      // 10 px above the bottom edge.
      const area = box('auto', -40);
      document.body.append(area);
      hold(area);
      wait();
      const first = area.scrollTop;
      expect(first).toBeGreaterThan(100);
      wait();
      expect(area.scrollTop).toBeGreaterThan(first);

      under = area;
      pointer(end, window, 50);
      const last = area.scrollTop;
      wait();
      expect(area.scrollTop).toBe(last);
    },
  );

  it('scrolls up at the top edge', () => {
    const area = box('scroll', -10);
    document.body.append(area);
    hold(area);
    wait();
    expect(area.scrollTop).toBeLessThan(100);
    pointer('pointerCancel', window, 50);
  });

  it('stops when your turn ends while the card is held', () => {
    const area = box('auto', -40);
    document.body.append(area);
    const client = table('play');
    under = area;
    pointer('pointerDown', card(/^coral 3/), 0);
    pointer('pointerMove', window, 50);
    act(() => {
      client.discard(client.view().you.hand[0]!.id);
    });
    const last = area.scrollTop;
    wait();
    expect(area.scrollTop).toBe(last);
  });

  it('passes over boxes that are not scroll areas', () => {
    const outer = box('auto', -40);
    const overflowing = box('visible', -40);
    outer.append(overflowing);
    document.body.append(outer);
    hold(overflowing);
    wait();
    expect(overflowing.scrollTop).toBe(100);
    expect(outer.scrollTop).toBeGreaterThan(100);
    pointer('pointerCancel', window, 50);
  });

  it('leaves a clipped box alone', () => {
    const clipped = box('hidden', -40);
    document.body.append(clipped);
    hold(clipped);
    wait();
    expect(clipped.scrollTop).toBe(100);
    pointer('pointerCancel', window, 50);
  });
});

describe('the discard pile', () => {
  it('discards the selected card on a tap, with a coral edge', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const client = table('play');
    expect(pile().hasAttribute('disabled')).toBe(true);

    await user.click(card(/^coral 3/));
    expect(pile().className).toContain('pileDrop');
    await user.click(pile());

    expect(client.discard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /^coral 3/ })).toBeNull();
    expect(client.draw).not.toHaveBeenCalled();
  });

  it('takes the keyboard too', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const client = table('play');
    card(/^coral 3/).focus();
    await user.keyboard('{Enter}');
    pile().focus();
    await user.keyboard('{Enter}');
    expect(client.discard).toHaveBeenCalledTimes(1);
  });

  it('ignores the second tap of a double tap', () => {
    const client = table('play');
    fireEvent.click(card(/^coral 3/));
    fireEvent.click(pile(), { detail: 2 });
    expect(client.discard).not.toHaveBeenCalled();
  });

  it('only draws before the draw, also with a card selected', () => {
    const client = table('draw');
    fireEvent.click(card(/^coral 3/));
    expect(pile().className).not.toContain('pileDrop');
    fireEvent.click(pile());
    expect(client.discard).not.toHaveBeenCalled();
  });
});

describe('dragging a hand card', () => {
  it('discards it on the pile', () => {
    const client = table('play');
    pointer('pointerDown', card(/^coral 3/), 0);
    pointer('pointerMove', window, 30);
    // The same targets as after a tap.
    expect(pile().className).toContain('pileDrop');
    expect(card(/^coral 3/).style.translate).toBe('30px');
    under = pile().firstElementChild;
    pointer('pointerUp', window, 30);
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(client.discard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /^coral 3/ })).toBeNull();
  });

  it("adds it to the opponent's run", () => {
    const client = table('laid-down');
    pointer('pointerDown', card(/^amber 2/), 0);
    pointer('pointerMove', window, 30);
    under = card(/^Hit Mira K\.'s meld 1$/);
    pointer('pointerUp', window, 30);
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(client.hit).toHaveBeenCalledTimes(1);
    expect(client.discard).not.toHaveBeenCalled();
  });

  it('comes back from a drop on nothing and from a cancelled touch', () => {
    const client = table('play');
    for (const end of ['up', 'cancel'] as const) {
      drag(card(/^coral 3/), end === 'up' ? document.body : pile(), 100, end);
      expect(card(/^coral 3/).getAttribute('style')).not.toMatch(/translate:|z-index|pointer/);
    }
    expect(client.discard).not.toHaveBeenCalled();
  });

  it('treats a move under 9 px as a tap', () => {
    const client = table('play');
    drag(card(/^coral 3/), null, 8);
    expect(card(/^coral 3/).style.translate).toBeFalsy();
    fireEvent.click(card(/^coral 3/));
    expect(card(/^coral 3/).getAttribute('aria-pressed')).toBe('true');
    expect(client.discard).not.toHaveBeenCalled();
  });

  it('keeps the click that follows a drag away from the card', () => {
    table('play');
    pointer('pointerDown', card(/^coral 3/), 0);
    pointer('pointerMove', window, 30);
    pointer('pointerUp', window, 30);
    fireEvent.click(card(/^teal 5/));
    expect(card(/^teal 5/).getAttribute('aria-pressed')).toBe('false');
  });

  it('flashes the line that says to draw first', () => {
    const client = table('draw');
    drag(card(/^coral 3/), pile());
    expect(screen.getByRole('status').querySelector('[class*="stepNudge"]')).not.toBeNull();
    expect(client.discard).not.toHaveBeenCalled();
    expect(client.draw).not.toHaveBeenCalled();
  });

  it('does nothing in the turn of the opponent', () => {
    const client = table('play');
    act(() => {
      client.discard(client.view().you.hand[0]!.id);
    });
    const [first] = screen
      .getByRole('group', { name: 'Your hand' })
      .querySelectorAll<HTMLElement>('button');
    pointer('pointerDown', first!, 0);
    pointer('pointerMove', window, 30);
    expect(first!.style.translate).toBeFalsy();
  });

  it('lets the card go when your turn ends while it is held', () => {
    const client = table('play');
    const held = card(/^coral 3/);
    pointer('pointerDown', held, 0);
    pointer('pointerMove', window, 30);
    act(() => {
      client.discard(client.view().you.hand[0]!.id);
    });
    expect(held.style.translate).toBeFalsy();
    under = pile();
    pointer('pointerUp', window, 30);
    expect(client.discard).toHaveBeenCalledTimes(1);
  });

  it('starts the flight where the card was let go, and moves nothing with less motion', () => {
    let reduced = false;
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    const frames: Keyframe[][] = [];
    Element.prototype.animate = function (keyframes) {
      frames.push(keyframes as Keyframe[]);
      return { cancel: () => {} } as Animation;
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const left = Number.parseFloat((this as HTMLElement).style?.translate) || 0;
      return { left, top: 0, width: 10, height: 10 } as DOMRect;
    });
    table('play');
    drag(card(/^coral 3/), pile());
    expect(JSON.stringify(frames)).toContain('translate(100px,0px)');

    reduced = true;
    frames.length = 0;
    drag(card(/^teal 5/), document.body);
    expect(frames).toHaveLength(0);
  });
});
