import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Face } from '@milestones/engine';

import { Card, cardLabel } from './Card';
import { SHAPE_PATH } from './Shapes';

afterEach(cleanup);

const TEAL_7: Face = { kind: 'number', value: 7, color: 'teal', flip: false };
const WILD: Face = { kind: 'wild', color: null, flip: false };
const BLOCK: Face = { kind: 'block' };
const WILD_SIDE_11_FLIP: Face = { kind: 'number', value: 11, color: null, flip: true };

/** The path data of every shape inside a card. */
function shapePaths(card: Element): string[] {
  return Array.from(card.querySelectorAll('path'), (path) => path.getAttribute('d') ?? '');
}

describe('cardLabel', () => {
  it('labels every face kind', () => {
    expect(cardLabel({ kind: 'number', value: 7, color: 'teal', flip: false })).toBe('teal 7');
    expect(cardLabel({ kind: 'number', value: 7, color: null, flip: false })).toBe('wild 7');
    expect(cardLabel(WILD)).toBe('wild');
    expect(cardLabel({ kind: 'wild', color: 'teal', flip: false })).toBe('teal star');
    expect(cardLabel(BLOCK)).toBe('block');
    expect(cardLabel(null)).toBe('card back');
  });

  it('adds the flip suffix to a flip face', () => {
    expect(cardLabel(WILD_SIDE_11_FLIP)).toBe('wild 11, flip card');
    expect(cardLabel({ kind: 'number', value: 7, color: 'teal', flip: true })).toBe(
      'teal 7, flip card',
    );
    expect(cardLabel({ kind: 'wild', color: 'teal', flip: true })).toBe('teal star, flip card');
  });
});

describe('Card', () => {
  it('renders a number face with its value and the color shape', () => {
    render(<Card face={TEAL_7} />);
    const card = screen.getByRole('img', { name: 'teal 7' });
    expect(card.textContent).toContain('7');
    // Teal is the triangle.
    expect(shapePaths(card)).toContain(SHAPE_PATH.teal);
  });

  it('renders a wild face with the four shapes and the WILD label', () => {
    render(<Card face={WILD} />);
    const card = screen.getByRole('img', { name: 'wild' });
    expect(card.textContent).toContain('WILD');
    const paths = shapePaths(card);
    for (const shape of Object.values(SHAPE_PATH)) {
      expect(paths).toContain(shape);
    }
  });

  it('renders a block face as a crossed circle', () => {
    render(<Card face={BLOCK} />);
    const card = screen.getByRole('img', { name: 'block' });
    expect(card.querySelector('circle')).not.toBeNull();
    expect(card.querySelector('path')).not.toBeNull();
  });

  it('renders the card back without a number', () => {
    render(<Card face={null} />);
    const card = screen.getByRole('img', { name: 'card back' });
    expect(card.textContent ?? '').not.toMatch(/\d/);
  });

  it('renders a wild-side number with the flip badge', () => {
    render(<Card face={WILD_SIDE_11_FLIP} side="wild" />);
    const card = screen.getByRole('img', { name: 'wild 11, flip card' });
    expect(card.textContent).toContain('11');
    const paths = shapePaths(card);
    // The flip mark arc, from docs/design/Card.dc.html.
    expect(paths).toContain('M4.5 11 A7.5 7.5 0 0 1 18 7');
    // The four-shape mark of the wild side.
    for (const shape of Object.values(SHAPE_PATH)) {
      expect(paths).toContain(shape);
    }
  });

  it('renders a color-side Star with its color shape and the STAR label', () => {
    render(<Card face={{ kind: 'wild', color: 'teal', flip: false }} />);
    const card = screen.getByRole('img', { name: 'teal star' });
    expect(card.textContent).toContain('STAR');
    expect(shapePaths(card)).toContain(SHAPE_PATH.teal);
  });

  it('renders a wild-side Star on the dark wild-side style', () => {
    render(<Card face={WILD} side="wild" />);
    const card = screen.getByRole('img', { name: 'wild' });
    expect(card.textContent).toContain('STAR');
    // jsdom does not resolve CSS variables: the card carries the wild-side
    // token of styles/tokens.css.
    expect(card.style.background).toBe('var(--color-card-wild-side)');
  });

  it('sizes the card from its width, with height = width x 80 / 56', () => {
    render(<Card face={TEAL_7} width={112} />);
    const card = screen.getByRole('img', { name: 'teal 7' });
    expect(card.style.width).toBe('112px');
    expect(card.style.height).toBe('160px');
  });

  it('lifts a raised card', () => {
    render(<Card face={TEAL_7} raised />);
    const card = screen.getByRole('img', { name: 'teal 7' });
    expect(card.style.transform).toBe('translateY(-14px)');
  });

  it('draws the selected card with a gold border', () => {
    render(<Card face={TEAL_7} selected />);
    const card = screen.getByRole('img', { name: 'teal 7' });
    expect(card.style.borderWidth).toBe('2px');
    expect(card.style.borderColor).toBe('var(--color-gold)');
  });

  it('renders a plain div with role img when there is no onClick', () => {
    render(<Card face={TEAL_7} />);
    expect(screen.getByRole('img', { name: 'teal 7' }).tagName).toBe('DIV');
  });

  it('renders a button when onClick is set', () => {
    render(<Card face={TEAL_7} onClick={() => undefined} />);
    expect(screen.getByRole('button', { name: 'teal 7' }).tagName).toBe('BUTTON');
  });

  it('marks a selected clickable card with aria-pressed and calls onClick', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(<Card face={TEAL_7} selected onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'teal 7' });
    expect(button.getAttribute('aria-pressed')).toBe('true');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
