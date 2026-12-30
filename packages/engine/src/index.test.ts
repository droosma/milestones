import { describe, expect, it } from 'vitest';

import * as engine from './index.js';
import { ENGINE_VERSION, createDeck, faceOf, formMeld, hit } from './index.js';

describe('ENGINE_VERSION', () => {
  it('is 0.1.0', () => {
    expect(ENGINE_VERSION).toBe('0.1.0');
  });
});

describe('the package entry point', () => {
  it('exports exactly the public API that docs/engine.md documents', () => {
    // The runtime surface of the package: every value exported from
    // src/index.ts and nothing else. A type-only export does not show up
    // here; docs/engine.md is the record of those. When the API changes on
    // purpose, update docs/engine.md and this list together.
    const documented = [
      'ENGINE_VERSION',
      'COLORS',
      'createDeck',
      'faceOf',
      'penaltyParts',
      'penaltyPoints',
      'rankPlaces',
      'isNumber',
      'faceLabel',
      'seedRng',
      'nextFloat',
      'nextInt',
      'shuffle',
      'formMeld',
      'runGapValues',
      'hit',
      'canHit',
      'hitPair',
      'pairHits',
      'PROFILES',
      'getProfile',
      'ok',
      'err',
      'newGame',
      'dealHand',
      'MIN_PLAYERS',
      'MAX_PLAYERS',
      'nextSeat',
      'activeSeats',
      'nextActive',
      'otherSeats',
      'duelOpponent',
      'allCardIds',
      'applyAction',
      'removePlayer',
      'canTakeDiscard',
      'currentMilestone',
      'endHand',
      'applyAbandon',
      'applyTimeout',
      'applyTimeoutForfeit',
      'TIMEOUTS_TO_FORFEIT',
      'viewFor',
      'chooseAction',
      'BOT_LEVELS',
      'NO_MEMORY',
      'notePickups',
      'recall',
      'planMilestone',
      'possibleStarts',
      'simulateGame',
      'GAMES',
      'MODE_IDS',
      'gameOf',
      'maxPlayersOf',
      'turnSecondsOf',
      'PILE_HAND_SIZE',
      'PILE_MAX_PLAYERS',
      'PILE_TURN_SECONDS',
      'PILE_TARGET_POINTS',
      'PILE_CAUGHT_CARDS',
      'createPileDeck',
      'pilePoints',
      'newPileGame',
      'applyPileAction',
      'applyPileForfeit',
      'pileViewFor',
      'pileActiveSeats',
      'allPileCardIds',
      'simulatePileGame',
      'choosePileAction',
      'DOZEN_ROWS',
      'DOZEN_COLUMNS',
      'DOZEN_SLOTS',
      'DOZEN_MAX_PLAYERS',
      'DOZEN_TURN_SECONDS',
      'DOZEN_TARGET_POINTS',
      'createDozenDeck',
      'dozenColor',
      'newDozenGame',
      'applyDozenAction',
      'applyDozenForfeit',
      'dozenViewFor',
      'dozenActiveSeats',
      'allDozenCardIds',
      'simulateDozenGame',
      'chooseDozenAction',
      'chooseStepupAction',
      'STEPUP_TOP_NUMBER',
      'STEPUP_HAND_SIZE',
      'STEPUP_MAX_PLAYERS',
      'STEPUP_TURN_SECONDS',
      'STEPUP_BUILD_PILES',
      'STEPUP_DISCARD_PILES',
      'STEPUP_PILE_SIZE',
      'STEPUP_BIG_TABLE_PILE_SIZE',
      'STEPUP_RACE_PILE_SIZE',
      'createStepupDeck',
      'newStepupGame',
      'stepupPileSize',
      'applyStepupAction',
      'applyStepupForfeit',
      'stepupViewFor',
      'stepupActiveSeats',
      'allStepupCardIds',
      'simulateStepupGame',
    ] as const;
    expect(Object.keys(engine).sort()).toEqual([...documented].sort());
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
