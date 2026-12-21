import { describe, expect, it } from 'vitest';

import * as engine from './index.js';
import { ENGINE_VERSION, createDeck, faceOf, formMeld, hit } from './index.js';

describe('ENGINE_VERSION', () => {
  it('is 0.1.0', () => {
    expect(ENGINE_VERSION).toBe('0.1.0');
  });
});

describe('the package entry point', () => {
  it('re-exports the cards-slice API', () => {
    const names = [
      'COLORS',
      'createDeck',
      'faceOf',
      'penaltyPoints',
      'isNumber',
      'faceLabel',
      'seedRng',
      'nextFloat',
      'nextInt',
      'shuffle',
      'formMeld',
      'hit',
      'canHit',
      'ok',
      'err',
    ] as const;
    for (const name of names) {
      expect(engine[name], name).toBeDefined();
    }
  });

  it('re-exports the bot API', () => {
    expect(engine.chooseAction).toBeDefined();
    expect(engine.planMilestone).toBeDefined();
  });

  it('builds a deck, forms a meld and hits it through the index exports', () => {
    // Classic deck ids run by color, value 1..12, two copies each: amber 1
    // is 0, teal 2 is 26, violet 3 is 52 and violet 4 is 54.
    const deck = createDeck('classic');
    expect(faceOf(deck[0]!, 'color')).toMatchObject({ kind: 'number', value: 1, color: 'amber' });
    const meld = formMeld({ kind: 'run', size: 3 }, [deck[0]!, deck[26]!, deck[52]!], 'color');
    expect(meld.ok).toBe(true);
    if (!meld.ok) return;
    expect(meld.value.kind).toBe('run');
    expect(meld.value.start).toBe(1);
    expect(meld.value.end).toBe(3);
    expect(hit(meld.value, deck[54]!, 'color').ok).toBe(true); // violet 4 extends the run
  });
});
