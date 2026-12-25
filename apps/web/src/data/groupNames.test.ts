import { describe, expect, it } from 'vitest';

import { parseRoute, formatRoute } from '../router';
import { groupName, listNames } from './groupNames';

describe('the names of a group', () => {
  it.each([
    [['Ben'], 'Ben'],
    [['Ben', 'Mia'], 'Ben and Mia'],
    [['Ben', 'Mia', 'Noor'], 'Ben, Mia and 1 more'],
    [['Ben', 'Mia', 'Noor', 'Sam'], 'Ben, Mia and 2 more'],
  ])('shortens %j to %s', (names, text) => {
    expect(groupName(names)).toBe(text);
  });

  it('counts those without a name', () => {
    expect(groupName(['Milo'], 3)).toBe('Milo and 2 more');
  });

  it('lists all who are asked', () => {
    expect(listNames(['Ben', 'Mia', 'Noor'])).toBe('Ben, Mia and Noor');
  });
});

describe('the words of a group link', () => {
  it('keeps who asks and who is asked, also with marks in a name', () => {
    const route = {
      screen: 'game' as const,
      gameId: 'g1',
      words: { mode: 'flip' as const, from: 'Ana & Co', with: ['Ben', 'Mia, M.'] },
    };

    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it('takes no more than a group holds', () => {
    const hash = `#/game/g1?mode=flip&${'with=abcdefghijklmnopqrstuvwxyz&'.repeat(9)}`;
    const route = parseRoute(hash);

    expect(route.screen === 'game' && route.words?.with).toEqual(
      Array.from({ length: 5 }, () => 'abcdefghijklmnopqrst'),
    );
  });
});
