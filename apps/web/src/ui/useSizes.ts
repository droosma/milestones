import { useSyncExternalStore } from 'react';

/** A wide window: at least this wide and this high. The one definition for the
 *  script; the `@media` rules of the style sheets use the same numbers. */
export const WIDE_MIN_WIDTH = 900;
export const WIDE_MIN_HEIGHT = 640;

/** The card widths and the timer size of the table and the lay-down sheet, in
 *  px, and whether the window gets the wide layout. */
export type Sizes = {
  wide: boolean;
  hand: number;
  pile: number;
  meld: number;
  back: number;
  otherSide: number;
  timer: number;
  sheetGroup: number;
  sheetHand: number;
};

/** The reference phone, 390 px wide. */
const PHONE: Sizes = {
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

/** The width of twelve overlapping hand cards, in card widths: one card and
 *  eleven that show all but the quarter of Hand.module.css (0.24). */
const TWELVE_CARDS = 1 + 11 * 0.76;

/** The padding left and right of the wide table. */
const TABLE_PADDING = 48;

/** The sizes for a window: the phone sizes, or on a wide window sizes that grow
 *  with its height, so the whole table fits without scrolling. */
export function sizesFor(width: number, height: number): Sizes {
  if (width < WIDE_MIN_WIDTH || height < WIDE_MIN_HEIGHT) {
    return PHONE;
  }
  // From the smallest wide window to 880 px high.
  const grow = Math.min(1, (height - WIDE_MIN_HEIGHT) / 240);
  // A large monitor, both high and wide: up to a quarter more.
  const large = 1 + 0.25 * Math.max(0, Math.min(1, (height - 900) / 180, (width - 1440) / 360));
  const between = (low: number, high: number): number =>
    Math.round((low + (high - low) * grow) * large);
  return {
    wide: true,
    // A high, narrow window: twelve cards still fit beside each other.
    hand: Math.min(between(72, 112), Math.floor((width - TABLE_PADDING) / TWELVE_CARDS)),
    pile: between(68, 108),
    meld: between(36, 50),
    back: between(26, 36),
    otherSide: between(36, 46),
    timer: between(96, 132),
    sheetGroup: between(60, 80),
    sheetHand: between(56, 72),
  };
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
  };
}

/** The last result, kept while the window keeps its size: React needs the same
 *  object for the same snapshot. */
let last = { width: 0, height: 0, sizes: PHONE };

function snapshot(): Sizes {
  const { innerWidth: width, innerHeight: height } = window;
  if (width !== last.width || height !== last.height) {
    last = { width, height, sizes: sizesFor(width, height) };
  }
  return last.sizes;
}

/** The sizes for the window, which follow a resize. */
export function useSizes(): Sizes {
  return useSyncExternalStore(subscribe, snapshot);
}
