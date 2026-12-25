import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { TableScreen } from '../screens/table/TableScreen';
import { WIDE_MIN_HEIGHT, WIDE_MIN_WIDTH, sizesFor } from './useSizes';

const PHONE = {
  wide: false,
  compact: 0,
  hand: 52,
  pile: 64,
  meld: 30,
  groupMeld: 30,
  back: 18,
  otherSide: 28,
  timer: 92,
  sheetGroup: 52,
  sheetHand: 44,
};

/** Sets the size of the window of jsdom, and tells the app. */
function resize(width: number, height: number): void {
  act(() => {
    window.innerWidth = width;
    window.innerHeight = height;
    window.dispatchEvent(new Event('resize'));
  });
}

afterEach(() => {
  cleanup();
  resize(1024, 768);
  resize(390, 844);
});

describe('sizesFor', () => {
  it('gives the phone sizes below the limit in either direction', () => {
    expect(sizesFor(390, 844)).toEqual(PHONE);
    expect(sizesFor(899, 1200)).toEqual(PHONE);
    expect(sizesFor(1920, 780)).toMatchObject({ wide: true });
  });

  it.each([
    { width: 390, height: 844, compact: 0, pile: 64, timer: 92 },
    { width: 412, height: 780, compact: 0, pile: 64, timer: 92 },
    { width: 390, height: 740, compact: 1, pile: 54, timer: 80 },
    { width: 390, height: 664, compact: 2, pile: 46, timer: 76 },
    { width: 360, height: 640, compact: 2, pile: 46, timer: 76 },
    { width: 1920, height: 639, compact: 2, pile: 46, timer: 76 },
  ])('gives the phone sizes of $width x $height', ({ width, height, ...sizes }) => {
    expect(sizesFor(width, height)).toEqual({ ...PHONE, ...sizes });
  });

  it('gives the wide sizes from the limit in both directions', () => {
    expect(sizesFor(900, 640)).toMatchObject({ wide: true, hand: 72, pile: 68, timer: 96 });
  });

  it('grows with the height of the window up to 880 px', () => {
    const hands = [640, 700, 760, 820, 880].map((height) => sizesFor(1440, height).hand);
    expect(hands).toEqual([72, 82, 92, 102, 112]);
    expect(sizesFor(1440, 900).hand).toBeGreaterThanOrEqual(110);
    expect(sizesFor(1440, 900)).toEqual(sizesFor(1440, 880));
  });

  it('grows by at most a quarter more on a large monitor', () => {
    expect(sizesFor(1920, 1080).hand).toBe(140);
    expect(sizesFor(3840, 2160)).toEqual(sizesFor(1920, 1080));
  });

  it('keeps twelve cards beside each other in a high, narrow window', () => {
    const { hand } = sizesFor(900, 1200);
    expect(hand + 11 * 0.76 * hand).toBeLessThanOrEqual(900 - 48);
  });
});

/** The widths of the cards inside an element, as Card.tsx sets them. */
function widths(element: HTMLElement): Set<string> {
  return new Set(
    [...element.querySelectorAll<HTMLElement>('[aria-label][style]')].map(
      (card) => card.style.width,
    ),
  );
}

describe('the table', () => {
  const hand = () => screen.getByRole('group', { name: 'Your hand' });
  const timer = () => screen.getByRole('progressbar');

  it('takes the new sizes when the window is resized, and the phone sizes back', () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);
    expect(widths(hand())).toEqual(new Set(['52px']));
    expect(timer().style.width).toBe('92px');

    resize(1440, 900);
    expect(widths(hand())).toEqual(new Set(['112px']));
    expect(widths(screen.getByRole('group', { name: 'Laid-down melds' }))).toEqual(
      new Set(['50px']),
    );
    expect(timer().style.width).toBe('132px');

    resize(390, 844);
    expect(widths(hand())).toEqual(new Set(['52px']));
    expect(timer().style.width).toBe('92px');
  });

  it('gives the lay-down sheet larger cards on a wide window', () => {
    resize(1440, 900);
    render(<TableScreen scene="standard-hand3" sheet="laydown" />);

    const sheet = screen.getByRole('dialog');
    expect(widths(within(sheet).getByRole('group', { name: 'Your hand' }))).toEqual(
      new Set(['72px']),
    );
  });

  /** The parts of the table in the order of the page. */
  function order(): string[] {
    const parts = {
      milestone: screen.getByRole('region', { name: 'Your milestone' }),
      piles: screen.getByRole('region', { name: 'Draw and discard piles' }),
      melds: screen.getByText('Lay down your milestone to play cards here'),
      hand: hand(),
    };
    return Object.entries(parts)
      .sort(([, a], [, b]) =>
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )
      .map(([name]) => name);
  }

  it('orders the page as the eye sees it, on a phone and on a wide window', () => {
    render(<TableScreen scene="standard-hand3" sheet={null} />);
    expect(order()).toEqual(['piles', 'milestone', 'melds', 'hand']);

    resize(1440, 900);
    expect(order()).toEqual(['milestone', 'piles', 'melds', 'hand']);
  });
});

describe('a low phone window', () => {
  it('marks the table, and puts the sort button beside the instruction line', () => {
    resize(390, 664);
    render(<TableScreen scene="standard-hand3" sheet={null} />);

    const line = screen.getByRole('status');
    const sort = screen.getByRole('button', { name: 'Sorted by number' });
    expect(sort.parentElement).toBe(line.parentElement);
    const table = line.closest('[data-phone]');
    expect(table?.hasAttribute('data-compact')).toBe(true);
    expect(table?.hasAttribute('data-tight')).toBe(true);
    // The opponent's points stand in their line.
    const opponent = screen.getByRole('region', { name: /^Opponent / });
    expect(within(opponent).getByText('35 pts')).toBeDefined();

    resize(390, 844);
    expect(table?.hasAttribute('data-compact')).toBe(false);
    expect(within(opponent).queryByText('35 pts')).toBeNull();

    resize(1440, 900);
    expect(table?.hasAttribute('data-phone')).toBe(false);
    expect(table?.hasAttribute('data-compact')).toBe(false);
  });

  it('draws Flip compact at the reference height too', () => {
    resize(390, 844);
    render(<TableScreen scene="flip-wild" sheet={null} />);

    const table = screen.getByRole('status', { name: '' }).closest('[data-phone]');
    expect(table?.hasAttribute('data-compact')).toBe(true);
    expect(table?.hasAttribute('data-tight')).toBe(false);
    const opponent = screen.getByRole('region', { name: /^Opponent / });
    expect(within(opponent).getByText(/^\d+ pts$/)).toBeDefined();
  });
});

describe('the style sheets', () => {
  const srcDir = dirname(dirname(fileURLToPath(import.meta.url)));

  it('use the same condition for a wide window as the script', () => {
    const wide = `@media (min-width: ${WIDE_MIN_WIDTH}px) and (min-height: ${WIDE_MIN_HEIGHT}px) {`;
    const rules = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.css'))
      .flatMap((path) => readFileSync(join(srcDir, path), 'utf8').match(/@media[^{]*\{/g) ?? [])
      .filter((rule) => /width|height/.test(rule));
    expect(rules.length).toBeGreaterThan(0);
    expect(new Set(rules)).toEqual(new Set([wide]));
  });
});
