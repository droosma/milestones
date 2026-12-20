import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

import { COLORS, type Color } from '@milestones/engine';

import { BlockMark, ColorShape, FlipMark, SHAPE_NAME, WildMark } from './Shapes';

describe('SHAPE_NAME', () => {
  it('maps each color to its shape name', () => {
    expect(SHAPE_NAME).toEqual({
      amber: 'circle',
      teal: 'triangle',
      violet: 'diamond',
      coral: 'square',
    });
  });
});

describe('ColorShape', () => {
  it.each(COLORS.map((color) => [color, SHAPE_NAME[color]] as const))(
    'renders an accessible %s %s with one path',
    (color: Color, shape: string) => {
      render(<ColorShape color={color} size={24} />);
      const svg = screen.getByRole('img', { name: `${color} ${shape}` });
      expect(svg.tagName.toLowerCase()).toBe('svg');
      expect(svg.querySelectorAll('path')).toHaveLength(1);
    },
  );

  it('uses a custom title when given', () => {
    render(<ColorShape color="amber" size={24} title="my shape" />);
    expect(screen.getByRole('img', { name: 'my shape' })).toBeDefined();
  });

  it('uses a custom fill when given', () => {
    render(<ColorShape color="teal" size={24} fill="#000000" />);
    const path = screen.getByRole('img', { name: 'teal triangle' }).querySelector('path');
    expect(path?.getAttribute('fill')).toBe('#000000');
  });
});

describe('WildMark', () => {
  it('renders all four shapes', () => {
    render(<WildMark size={24} />);
    const svg = screen.getByRole('img', { name: 'wild' });
    expect(svg.querySelectorAll('path')).toHaveLength(4);
  });

  it('places each shape in its own quadrant', () => {
    render(<WildMark size={24} />);
    const svg = screen.getByRole('img', { name: 'wild' });
    const groups = svg.querySelectorAll('g');
    expect(groups).toHaveLength(4);
    const transforms = new Set(Array.from(groups, (g) => g.getAttribute('transform')));
    expect(transforms.size).toBe(4);
    for (const group of groups) {
      expect(group.querySelector('path')).not.toBeNull();
    }
  });
});

describe('BlockMark', () => {
  it('renders with the accessible name block', () => {
    render(<BlockMark size={24} />);
    expect(screen.getByRole('img', { name: 'block' })).toBeDefined();
  });
});

describe('FlipMark', () => {
  it('renders with the accessible name flip card', () => {
    render(<FlipMark size={24} />);
    expect(screen.getByRole('img', { name: 'flip card' })).toBeDefined();
  });
});
