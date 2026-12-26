import { describe, expect, it } from 'vitest';

import { PILE_SCENES } from '../data/pileScenes';
import type { PileTableView } from '../data/pileGame';
import { pileCuesBetween } from '../sound/pileCues';
import { DRAW_TOTAL_MS, type PilePicture, pileMoments, pileMotions } from './pileMotions';
import type { Place, Zone } from './motions';

const base = PILE_SCENES.turn!();
const view = (patch: Partial<PileTableView> = {}): PileTableView => ({ ...base, ...patch });
const [first, second] = base.hand;

const place = (zone: Zone, left: number): Place => ({
  zone,
  rect: { left, top: 0, width: 56, height: 80 },
});

function picture(of: PileTableView, extra: [string, Place][] = []): PilePicture {
  return {
    view: of,
    places: new Map<string, Place>([
      ['draw', place('draw', 0)],
      [`card-${of.discardTop.id}`, place('discard', 100)],
      ...of.hand.map(({ id }, index): [string, Place] => [`card-${id}`, place('hand', index * 60)]),
      ...of.opponents.map((_, index): [string, Place] => [
        `seat-${index + 1}`,
        place('seat', index * 100),
      ]),
      ...extra,
    ]),
  };
}

describe('motion', () => {
  it('lets your card fly from the hand to the pile', () => {
    const after = view({ hand: base.hand.slice(1), discardTop: first! });
    expect(pileMotions(picture(view()), picture(after), false)[0]).toMatchObject({
      type: 'fly',
      key: `card-${first!.id}`,
      from: { left: 0 },
    });
  });

  it('lets the card of another fly from their seat', () => {
    const after = view({ discardTop: { ...first!, id: 999 } });
    const motions = pileMotions(picture(view({ turn: 2 })), picture(after), false);
    expect(motions[0]).toMatchObject({ type: 'fly', key: 'card-999', from: { left: 100 } });
  });

  it.each(['hand', 'seat'])('lands twelve cards for the %s within a second', (who) => {
    const was = view({ hand: [] });
    const drawn = Array.from({ length: 12 }, (_, index) => ({ ...first!, id: 500 + index }));
    const after =
      who === 'hand'
        ? view({ hand: drawn })
        : view({
            hand: [],
            opponents: base.opponents.map((opponent, index) =>
              index === 0 ? { ...opponent, handCount: opponent.handCount + 12 } : opponent,
            ),
          });
    const motions = pileMotions(picture(was), picture(after), false);
    const ends = motions.map((m) => (m.type === 'fly' || m.type === 'leave' ? m.delay! : 0));
    expect(motions).toHaveLength(12);
    expect(new Set(ends).size).toBe(12);
    expect(Math.max(...ends) + 420).toBeLessThanOrEqual(DRAW_TOTAL_MS);
  });

  it('leaves out what has no element on the page', () => {
    const after = view({ discardTop: second!, hand: [{ ...first!, id: 700 }] });
    const bare: PilePicture = { view: view(), places: new Map() };
    expect(pileMotions(bare, { view: after, places: new Map() }, false)).toEqual([]);
  });

  it('tells a penalty that grew, a turned direction and a won hand', () => {
    const penalty = (count: number) => view({ penalty: { count, kind: 'plusTwo' } });
    expect(pileMoments(penalty(2), penalty(4)).penalty).toBe(true);
    expect(pileMoments(penalty(4), view()).penalty).toBe(false);
    expect(pileMoments(view(), view({ direction: -1 })).turned).toBe(true);
    const summary = { handNumber: 1, wentOut: 0, scored: 5, starter: 1 };
    expect(pileMoments(view(), view({ handSummary: summary })).won).toBe(true);
    expect(pileMoments(view(), view({ handSummary: { ...summary, wentOut: 1 } })).won).toBe(false);
  });
});

describe('sound', () => {
  const two = view({ penalty: { count: 2, kind: 'plusTwo' } });
  const plusTwo = base.hand.find(({ face }) => face.kind === 'plusTwo')!;

  it.each([
    ['passed on', two, view({ penalty: { count: 4, kind: 'plusTwo' }, discardTop: plusTwo })],
    ['passed on and taken at once', two, view({ discardTop: plusTwo })],
  ])('has its own sound for a penalty that is %s', (_, was, now) => {
    expect(pileCuesBetween(was, now).map(({ name }) => name)).toContain('pass');
  });

  it('plays a first penalty as a card, and nothing after a reconnect', () => {
    const now = view({ penalty: { count: 2, kind: 'plusTwo' }, discardTop: plusTwo });
    expect(pileCuesBetween(view(), now).map(({ name }) => name)).toEqual(['discard']);
    expect(pileCuesBetween(view(), { ...now, joins: 2 })).toEqual([]);
  });
});
