import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import {
  type Card,
  type CardId,
  type GameEvent,
  type GameState,
  type PlayerIndex,
  chooseAction,
  newGame,
  duelOpponent,
  viewFor,
} from '@milestones/engine';
import type { Intent, ServerMessage, ViewerEvent } from '@milestones/protocol';

import { eventsFor } from '../src/privacy.js';
import { putGame } from '../src/storage.js';
import { connectAs, createRoom, nextOf, readStorage, signIn } from './helpers.js';

const SEATS = [0, 1] as const;

/** A seed whose hand, played by the bot, has every way a card moves. */
const SEED = 'privacy-5';

describe('eventsFor', () => {
  const draw = (player: PlayerIndex, source: 'pile' | 'discard'): GameEvent => ({
    type: 'drew',
    player,
    source,
    cardId: 7,
  });

  it.each(SEATS)('drops the card id of the opponent pile draw for seat %i', (viewer) => {
    const opponent = duelOpponent(viewer, 2);

    expect(eventsFor([draw(opponent, 'pile')], viewer)).toStrictEqual([
      { type: 'drew', player: opponent, source: 'pile' },
    ]);
  });

  it.each(SEATS)('keeps the own pile draw and every discard draw for seat %i', (viewer) => {
    const events = [
      draw(viewer, 'pile'),
      draw(viewer, 'discard'),
      draw(duelOpponent(viewer, 2), 'discard'),
    ];

    expect(eventsFor(events, viewer)).toStrictEqual(events);
  });

  it('passes every other event unchanged', () => {
    const events: GameEvent[] = [
      { type: 'laidDown', player: 0, milestone: 0 },
      { type: 'hit', player: 0, owner: 1, meldIndex: 0, cardId: 2 },
      { type: 'discarded', player: 0, cardId: 3 },
      { type: 'gameEnded', winner: 0 },
    ];

    expect(eventsFor(events, 1)).toStrictEqual(events);
  });
});

/** Every card id anywhere in a message. */
function cardIdsIn(value: unknown): CardId[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, child]) => {
    if (key === 'id' || key === 'cardId') {
      return [child as CardId];
    }
    if (key === 'cardIds') {
      return child as CardId[];
    }
    return cardIdsIn(child);
  });
}

const ids = (cards: readonly Card[]) => cards.map((card) => card.id);

/** The card ids an intent turns face up. */
function shownBy(intent: Intent): CardId[] {
  switch (intent.type) {
    case 'discard':
    case 'hit':
      return [intent.cardId];
    case 'layDown':
      return intent.groups.flatMap((group) => group.cardIds);
    default:
      return [];
  }
}

/** The card ids in `message` that `viewer` must not know in `state`: those of
 *  the opponent's hand and of the draw pile that were never face up. */
function leaks(
  message: unknown,
  state: GameState,
  viewer: PlayerIndex,
  seen: ReadonlySet<CardId>,
): CardId[] {
  const own = new Set(ids(state.players[viewer]!.hand));
  const hidden = new Set(
    [...ids(state.players[duelOpponent(viewer, 2)]!.hand), ...ids(state.drawPile)].filter(
      (id) => !seen.has(id) && !own.has(id),
    ),
  );
  return cardIdsIn(message).filter((id) => hidden.has(id));
}

describe('privacy over a full hand', () => {
  it('never sends a client a hidden card id', async () => {
    const { gameId, host, stub } = await createRoom();
    // The scripted deal: with a stored game, a join deals nothing.
    await runInDurableObject(stub, (_room, ctx) =>
      putGame(ctx.storage, {
        state: newGame('express', SEED, 0),
        seed: SEED,
        seedHash: '0'.repeat(64),
        deadline: Date.now(),
        movedAt: Date.now(),
      }),
    );
    const clients = [
      await connectAs(gameId, host),
      await connectAs(gameId, await signIn('Bo')),
    ] as const;
    const views: ReturnType<typeof viewFor>[] = [];
    let state = (await readStorage(stub)).game!.state;
    const seen = new Set<CardId>(ids(state.discardPile));
    for (const seat of SEATS) {
      clients[seat].join();
      await nextOf(clients[seat], 'joined');
      views[seat] = (await nextOf(clients[seat], 'state')).view;
      for (const frame of clients[seat].frames) {
        expect(leaks(JSON.parse(frame), state, seat, seen)).toEqual([]);
      }
    }

    const played: ViewerEvent[][] = [[], []];
    for (let moves = 0; state.handNumber === 1 && moves < 200; moves++) {
      const actor = state.current;
      const intent = chooseAction(views[actor]!) as Intent;
      shownBy(intent).forEach((id) => seen.add(id));
      clients[actor as 0 | 1].send(JSON.stringify(intent));

      const before = state;
      const messages: ServerMessage[][] = [];
      for (const seat of SEATS) {
        const events = await nextOf(clients[seat], 'events');
        const next = await nextOf(clients[seat], 'state');
        messages[seat] = [events, next];
        views[seat] = next.view;
      }
      state = (await readStorage(stub)).game!.state;

      // The events tell of the move, so they are held against the hands and the
      // pile before it. The state shows what follows: after the hand ends that
      // is a new deal of the same card ids, with only its discard top seen.
      const shown = new Set(seen);
      const drawn = ids(state.players[actor]!.hand).filter(
        (id) => !ids(before.players[actor]!.hand).includes(id),
      );
      const known = new Set([...shown, ...drawn]);
      if (state.handNumber !== before.handNumber) {
        seen.clear();
        ids(state.discardPile).forEach((id) => seen.add(id));
      }
      for (const seat of SEATS) {
        const [events, next] = clients[seat].frames.slice(-2).map((f) => JSON.parse(f) as unknown);
        expect(leaks(events, before, seat, seat === actor ? known : shown)).toEqual([]);
        expect(leaks(next, state, seat, seen)).toEqual([]);
        const message = messages[seat]![0] as Extract<ServerMessage, { type: 'events' }>;
        played[seat]!.push(...message.events);
      }
    }

    // The hand was played to its end, with every way a card moves.
    expect(state.handNumber).toBe(2);
    // The game still runs: no frame holds the seed or the rng it feeds.
    for (const client of clients) {
      expect(client.frames.join('')).not.toContain(SEED);
      expect(client.frames.join('')).not.toContain('"rng"');
    }
    for (const seat of SEATS) {
      expect(played[seat]!.map((event) => event.type)).toEqual(
        expect.arrayContaining(['drew', 'discarded', 'laidDown', 'hit', 'wentOut', 'handEnded']),
      );
      const draws = played[seat]!.filter((event) => event.type === 'drew');
      expect(new Set(draws.map((draw) => draw.source))).toEqual(new Set(['pile', 'discard']));
      for (const draw of draws) {
        expect('cardId' in draw).toBe(draw.player === seat || draw.source === 'discard');
      }
    }
  });
});
