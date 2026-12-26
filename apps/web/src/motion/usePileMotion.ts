// The DOM work of the motion of Pile-up, with the parts of the card motion. It
// follows the view, changes no state, and nothing ever waits for it.

import { type RefObject, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import type { PileTableView } from '../data/pileGame';
import type { ServerGameClient } from '../data/serverGame';
import { createCelebrations } from './celebrate';
import { guarded } from './guard';
import { pileCardsOf, pileMoments, pileMotions } from './pileMotions';
import { motionAllowed } from './preference';
import { type Snapshot, createStage, look, withHeld } from './useCardMotion';

const TURN_MS = 420;
const POP_MS = 320;

/** What the table last showed; `hand` is the one whose cards the player saw. */
type Shown = { view: PileTableView; hand: number };

export function usePileMotion(root: RefObject<HTMLElement | null>, client: ServerGameClient): void {
  const view = useSyncExternalStore(client.subscribe, () => client.pileUp()?.view() ?? null);
  const shown = useRef<Shown | null>(null);
  const before = useRef<Snapshot | null>(null);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  stage.current ??= createStage();
  const party = useRef<ReturnType<typeof createCelebrations> | null>(null);
  party.current ??= createCelebrations();

  useEffect(
    () =>
      client.subscribe(() => {
        before.current = null;
        guarded(() => {
          if (client.pileUp() !== null && root.current !== null && motionAllowed()) {
            before.current = look(root.current, true);
          }
        });
      }),
    [client, root],
  );

  useLayoutEffect(() => {
    if (view === null) return;
    const was = shown.current;
    const table = root.current;
    if (table === null) {
      if (was !== null) {
        guarded(() => {
          stage.current!.stop();
          party.current!.clear();
          const result = client.pileUp()?.result();
          if (result?.winner === 0 && result.replay !== true && motionAllowed()) {
            party.current!.win();
          }
        });
      }
      shown.current = null;
      return;
    }
    const covered = view.handSummary !== null;
    shown.current = { view, hand: covered ? (was?.hand ?? view.handNumber) : view.handNumber };
    const old = before.current;
    before.current = null;
    if (was === null) return;
    guarded(
      () => {
        party.current!.prune();
        if (!motionAllowed()) {
          stage.current!.stop();
          party.current!.clear();
          return;
        }
        const moments = pileMoments(was.view, view);
        if (moments.handEnded) {
          party.current!.play([{ type: 'hand-end' }], table);
          const winner = table.querySelector('[data-anchor="winner"]');
          if (moments.won && winner !== null) party.current!.cheer(winner);
        }
        if (moments.yourTurn) party.current!.play([{ type: 'your-turn' }], table);
        if (moments.penalty) {
          table
            .querySelector('[data-anchor="penalty"]')
            ?.animate([{ scale: '0.6' }, { scale: '1.3' }, { scale: '1' }], {
              duration: POP_MS,
              easing: 'ease-out',
            });
        }
        if (moments.turned) {
          table
            .querySelector('[data-anchor="direction"] svg')
            ?.animate([{ scale: '-1 1' }, { scale: '1 1' }], {
              duration: TURN_MS,
              easing: 'ease-in-out',
            });
        }
        // Timers and connections change the view too: what runs goes on.
        if (pileCardsOf(was.view) === pileCardsOf(view)) return;
        stage.current!.stop();
        if (covered || old === null) return;
        old.places = withHeld(old.places);
        const now = look(table, false);
        const motions = pileMotions(
          { view: was.view, places: old.places },
          { view, places: now.places },
          was.hand !== view.handNumber,
        );
        stage.current!.run(motions, old, now);
      },
      () => {
        stage.current!.remove();
        party.current!.remove();
      },
    );
  }, [client, root, view]);

  useEffect(() => {
    const unlisten = party.current!.listen();
    return () => {
      unlisten();
      stage.current!.remove();
      party.current!.remove();
    };
  }, []);
}
