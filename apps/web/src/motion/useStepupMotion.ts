import { type RefObject, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import type { ServerGameClient } from '../data/serverGame';
import type { StepupTableView } from '../data/stepupGame';
import { createCelebrations } from './celebrate';
import { guarded } from './guard';
import type { Motion, Rect } from './motions';
import { motionAllowed } from './preference';
import {
  type Flight,
  GAP_MS,
  type Spot,
  TRAVEL_MS,
  lengthOf,
  stepupFlights,
  waitFor,
} from './stepupMotions';
import { type Snapshot, createStage } from './useCardMotion';

const spotAt = (root: HTMLElement, spot: Spot): HTMLElement | null =>
  root.querySelector<HTMLElement>(
    spot.startsWith('seat-') && !spot.startsWith('seat-own-')
      ? `[data-seat-place="${spot.slice(5)}"]`
      : `[data-spot="${spot}"]`,
  );

function spotRects(root: HTMLElement): Map<Spot, Rect> {
  const rects = new Map<Spot, Rect>();
  for (const element of root.querySelectorAll<HTMLElement>('[data-spot]')) {
    rects.set(element.dataset.spot!, element.getBoundingClientRect());
  }
  return rects;
}

const centred = (on: Rect, size: Rect): Rect => ({
  left: on.left + (on.width - size.width) / 2,
  top: on.top + (on.height - size.height) / 2,
  width: size.width,
  height: size.height,
});

function staged(
  flights: readonly Flight[],
  root: HTMLElement,
  old: ReadonlyMap<Spot, Rect>,
  wait: number,
) {
  const motions: Motion[] = [];
  const before = new Map<string, HTMLElement>();
  const after = new Map<string, HTMLElement>();
  const landings: { face: Element; until: number }[] = [];
  const rectOf = (spot: Spot): Rect | null =>
    old.get(spot) ?? spotAt(root, spot)?.getBoundingClientRect() ?? null;

  flights.forEach((flight, index) => {
    const key = String(index);
    const delay = wait + flight.delay;
    if (flight.type === 'turn') {
      const face = spotAt(root, flight.to)?.firstElementChild;
      if (!(face instanceof HTMLElement)) return;
      after.set(key, face);
      motions.push({ type: 'turn', key, delay });
      return;
    }
    const face = root.querySelector(`[data-flight="${flight.card.id}"]`)?.firstElementChild;
    const size = spotAt(root, 'build-0')?.getBoundingClientRect();
    const start = rectOf(flight.from);
    if (!(face instanceof HTMLElement) || size === undefined || start === null) return;
    const from = centred(start, size);
    let to: Rect;
    if (flight.type === 'lift') {
      to = { ...from, top: from.top - from.height };
    } else {
      const target = spotAt(root, flight.to);
      if (target === null) return;
      to = centred(target.getBoundingClientRect(), size);
      const landing = target.firstElementChild;
      if (landing !== null) landings.push({ face: landing, until: delay + TRAVEL_MS });
    }
    before.set(key, face);
    motions.push({ type: 'leave', key, from, to, duration: TRAVEL_MS, delay });
  });

  const snapshot = (faces: Map<string, HTMLElement>): Snapshot => ({
    faces,
    places: new Map(),
    targets: new Map(),
  });
  return { motions, before: snapshot(before), after: snapshot(after), landings };
}

export function useStepupMotion(
  root: RefObject<HTMLElement | null>,
  client: ServerGameClient,
): void {
  const view = useSyncExternalStore(client.subscribe, () => client.stepup()?.view() ?? null);
  const shown = useRef<StepupTableView | null>(null);
  const before = useRef<Map<Spot, Rect> | null>(null);
  const free = useRef(0);
  const hidden = useRef<Animation[]>([]);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  stage.current ??= createStage();
  const party = useRef<ReturnType<typeof createCelebrations> | null>(null);
  party.current ??= createCelebrations();

  const halt = useRef(() => {
    free.current = 0;
    for (const animation of hidden.current.splice(0)) animation.cancel();
    stage.current!.remove();
  });

  useEffect(
    () =>
      client.subscribe(() => {
        before.current = null;
        guarded(() => {
          if (client.stepup() !== null && root.current !== null && motionAllowed()) {
            before.current = spotRects(root.current);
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
          halt.current();
          party.current!.clear();
          const result = client.stepup()?.result();
          if (result?.winner === 0 && result.replay !== true && motionAllowed()) {
            party.current!.win();
          }
        });
      }
      shown.current = null;
      return;
    }
    shown.current = view;
    const old = before.current;
    before.current = null;
    if (was === null) return;
    guarded(
      () => {
        party.current!.prune();
        if (!motionAllowed()) {
          halt.current();
          party.current!.clear();
          return;
        }
        if (view.joins !== was.joins) {
          halt.current();
          return;
        }
        if (was.step === 'done' && view.step === 'play') {
          party.current!.play([{ type: 'your-turn' }], table);
        }
        if (view.move === undefined || view.move.id === was.move?.id) return;
        const flights = stepupFlights(view.move.steps);
        const now = performance.now();
        const own = view.move.steps.every((step) => step.seat === 0);
        const wait = own ? 0 : waitFor(now, free.current, lengthOf(flights));
        if (!own) free.current = now + wait + GAP_MS;
        const { motions, landings, ...pictures } = staged(flights, table, old ?? new Map(), wait);
        stage.current!.run(motions, pictures.before, pictures.after);
        for (const { face, until } of landings) {
          hidden.current.push(face.animate([{ opacity: 0 }, { opacity: 0 }], { duration: until }));
        }
      },
      () => {
        halt.current();
        party.current!.remove();
      },
    );
  }, [client, root, view]);

  useEffect(() => {
    const unlisten = party.current!.listen();
    const stop = halt.current;
    return () => {
      unlisten();
      stop();
      party.current!.remove();
    };
  }, []);
}
