import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { expect, it } from 'vitest';

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../screens/table/Reactions.module.css'),
  'utf8',
);

// jsdom applies no media query, so the rule is read from the style sheet.
it('moves a reaction only for a player who did not ask for less motion', () => {
  const [before, guarded] = css.split('@media (prefers-reduced-motion: no-preference)');
  expect(before).not.toContain('animation');
  expect(guarded).toContain('animation: popAndFloat');
});
