import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { TableScreen } from '../screens/table/TableScreen';
import { WIDE_MIN_HEIGHT, WIDE_MIN_WIDTH, sizesFor } from './useSizes';

const PHONE = {
  wide: false,
  hand: 52,
  pile: 64,
  meld: 30,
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
    expect(sizesFor(1920, 639)).toEqual(PHONE);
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
