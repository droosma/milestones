import { type PileFace, type PlayerIndex, createPileDeck } from '@milestones/engine';
import { describe, expect, it } from 'vitest';

import { describeMove } from './pileGame';

type Events = Parameters<typeof describeMove>[0];

const DECK = createPileDeck();
const played = (player: PlayerIndex, match: (face: PileFace) => boolean, color = 'teal') => {
  const card = DECK.find(({ face }) => match(face))!;
  return { type: 'played' as const, player, cardId: card.id, face: card.face, color };
};
const teal = (player: PlayerIndex, kind: PileFace['kind']) =>
  played(player, (face) => face.kind === kind && face.color === 'teal');
const wild = (player: PlayerIndex) => played(player, (face) => face.kind === 'wild', 'violet');
const drew = (player: PlayerIndex, count: number, reason: 'turn' | 'penalty' | 'caught') => ({
  type: 'drewCards' as const,
  player,
  count,
  reason,
});

const NAMES = ['Ana', 'Mira', 'Ben'];
const describeAs = (events: unknown[], current: PlayerIndex = 2): string | null =>
  describeMove(events as Events, { you: 0, current, penalty: null }, (seat) => NAMES[seat]!);

describe('describeMove', () => {
  it.each<[string, unknown[]]>([
    [
      'You caught Mira, who drew 2 cards',
      [{ type: 'caught', player: 1, by: 0 }, drew(1, 2, 'caught')],
    ],
    [
      'Mira caught you, who drew 2 cards',
      [{ type: 'caught', player: 0, by: 1 }, drew(0, 2, 'caught')],
    ],
    ['You left the game', [{ type: 'left', player: 0 }]],
    ['Mira left the game', [{ type: 'left', player: 1 }]],
    ['Hand 3 ended without a winner', [{ type: 'handEnded', handNumber: 3, wentOut: null }]],
    [
      'You won hand 2 and scored 40',
      [teal(0, 'block'), { type: 'handEnded', handNumber: 2, wentOut: 0, scored: 40 }],
    ],
    ['Mira won hand 2', [{ type: 'handEnded', handNumber: 2, wentOut: 1, scored: 0 }]],
    ['You played wild and chose violet', [wild(0)]],
    ['Mira played wild and chose violet', [wild(1)]],
    [
      'You played teal block; Mira loses a turn',
      [teal(0, 'block'), { type: 'turnSkipped', player: 1 }],
    ],
    [
      'Mira played teal block; you lose a turn',
      [teal(1, 'block'), { type: 'turnSkipped', player: 0 }],
    ],
    [
      'You played teal turn; the direction turned',
      [teal(0, 'turn'), { type: 'directionTurned', direction: -1 }],
    ],
    [
      'Mira played teal turn; the direction turned',
      [teal(1, 'turn'), { type: 'directionTurned', direction: -1 }],
    ],
    ['You played teal block; last card!', [teal(0, 'block'), { type: 'called', player: 0 }]],
    ['Mira played teal block; last card!', [teal(1, 'block'), { type: 'called', player: 1 }]],
    ['You drew a card', [drew(0, 1, 'turn')]],
    ['Mira drew a card', [drew(1, 1, 'turn')]],
    ['You drew nothing', [drew(0, 0, 'turn')]],
    ['Mira drew nothing', [drew(1, 0, 'turn')]],
    ['You took 6 cards', [drew(0, 6, 'penalty')]],
    ['Mira took 6 cards', [drew(1, 6, 'penalty')]],
    ['You kept the card', [{ type: 'kept', player: 0 }]],
    ['Mira kept the card', [{ type: 'kept', player: 1 }]],
    ['You called the last card', [{ type: 'called', player: 0 }]],
    ['Mira called the last card', [{ type: 'called', player: 1 }]],
  ])('says "%s"', (line, events) => {
    expect(describeAs(events)).toBe(line);
  });

  it('says nothing about an event without a line', () => {
    expect(describeAs([{ type: 'turnEnded', player: 0 }])).toBeNull();
  });
});
