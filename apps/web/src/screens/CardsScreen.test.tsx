import { cleanup, render, screen } from '@testing-library/react';
import { type Card as DeckCard, type Face, type Side, createDeck } from '@milestones/engine';
import { afterEach, describe, expect, it } from 'vitest';

import { cardLabel } from '../cards/Card';
import { CardsScreen } from './CardsScreen';

afterEach(cleanup);

/** One entry per distinct face of a deck, by its own key. An independent
 *  implementation of the deduplication the screen does, so the test does not
 *  share the screen's assumptions. */
function distinctFaces(deck: DeckCard[]): Face[] {
  const seen = new Set<string>();
  const faces: Face[] = [];
  const add = (face: Face, side: Side): void => {
    const key = JSON.stringify([side, face]);
    if (!seen.has(key)) {
      seen.add(key);
      faces.push(face);
    }
  };
  for (const card of deck) {
    add(card.front, 'color');
    if (card.back !== null) {
      add(card.back, 'wild');
    }
  }
  return faces;
}

/** Count the rendered cards by their accessible name in one DOM pass. The
 *  gallery holds over 140 cards, so a named query per face would re-walk the
 *  whole DOM and recompute every accessible name for each of them; that cost
 *  seconds under full-suite load and exceeded the test timeout. Every card
 *  carries its name as aria-label, so one unfiltered role query plus the
 *  attribute gives the same names the named queries matched on. */
function cardNameCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of screen.getAllByRole('img')) {
    const name = card.getAttribute('aria-label') ?? '';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

describe('CardsScreen', () => {
  it('renders one card per distinct face of the classic deck', () => {
    render(<CardsScreen />);
    const counts = cardNameCounts();
    const faces = distinctFaces(createDeck('classic'));
    expect(faces.length).toBe(50);
    for (const face of faces) {
      expect(counts.get(cardLabel(face))).toBeGreaterThanOrEqual(1);
    }
  });

  it('renders one card per distinct face of the Flip deck, both sides', () => {
    render(<CardsScreen />);
    const counts = cardNameCounts();
    const faces = distinctFaces(createDeck('flip'));
    expect(faces.length).toBe(90);
    for (const face of faces) {
      expect(counts.get(cardLabel(face))).toBeGreaterThanOrEqual(1);
    }
  });

  it('renders the card back', () => {
    render(<CardsScreen />);
    expect(cardNameCounts().get('card back')).toBe(1);
  });

  it('renders the flip badge on the marked wild-side faces', () => {
    render(<CardsScreen />);
    const counts = cardNameCounts();
    // Every wild-side number has one flip copy (12) and one wild-side Star is
    // a flip card; both carry the ", flip card" label.
    expect(counts.get('wild 1, flip card')).toBe(1);
    expect(counts.get('wild 12, flip card')).toBe(1);
    expect(counts.get('wild, flip card')).toBe(1);
  });
});
