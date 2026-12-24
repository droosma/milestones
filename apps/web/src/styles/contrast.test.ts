import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const tokens = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tokens.css'), 'utf8');

function rgb(name: string): number[] {
  const hex = new RegExp(`--${name}: #([0-9a-f]{6});`).exec(tokens)![1]!;
  return [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

function luminance(color: number[]): number {
  const [r, g, b] = color.map((channel) => {
    const part = channel / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: number[], b: number[]): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

/** The opacity of the white print of the shapes on the table. */
const print = Number(/body::before \{[^}]*opacity: ([\d.]+);/.exec(tokens)![1]);
const printed = (color: number[]): number[] => color.map((c) => c + (255 - c) * print);

describe('text on the table', () => {
  it.each(['color-text', 'color-text-muted', 'color-gold', 'color-card-coral'])(
    '%s reads on the lightest spot of the background',
    (text) => {
      expect(contrast(rgb(text), printed(rgb('color-table-light')))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([
    ['color-on-gold', 'color-gold'],
    ['color-on-coral', 'color-card-coral'],
  ])('%s reads on the label of %s', (text, label) => {
    expect(contrast(rgb(text), rgb(label))).toBeGreaterThanOrEqual(4.5);
  });
});
