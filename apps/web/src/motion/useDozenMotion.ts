import { type RefObject, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import type { DozenTableView } from '../data/dozenGame';
import type { ServerGameClient } from '../data/serverGame';
import { createCelebrations } from './celebrate';
import { type Face, type Flight, type Spot, TRAVEL_MS, dozenFlights } from './dozenMotions';
import { guarded } from './guard';
import type { Motion, Rect } from './motions';
import { motionAllowed } from './preference';
import { type Snapshot, createStage } from './useCardMotion';

const REVEAL_MS = 420;
const REVEAL_STEP_MS = 500;
const SEAT_SCALE = 0.4;

const elementAt = (root: HTMLElement, spot: Spot): HTMLElement | null =>
  root.querySelector<HTMLElement>(
    spot.startsWith('seat-') ? `[data-seat-place="${spot.slice(5)}"]` : `[data-spot="${spot}"]`,
  );

const faceAt = (root: HTMLElement, spot: Spot): HTMLElement | null =>
  elementAt(root, spot)?.querySelector<HTMLElement>('[data-face]') ?? null;

function gridFaces(root: HTMLElement): Map<Spot, HTMLElement> {
  const faces = new Map<Spot, HTMLElement>();
  for (const element of root.querySelectorAll<HTMLElement>('[data-spot]')) {
    const face = element.querySelector<HTMLElement>('[data-face]');
    if (face !== null) faces.set(element.dataset.spot!, face.cloneNode(true) as HTMLElement);
  }
  return faces;
}

function sized(face: HTMLElement, { width, height }: Rect): HTMLElement {
  const copy = face.cloneNode(true) as HTMLElement;
  copy.style.width = `${width}px`;
  copy.style.height = `${height}px`;
  return copy;
}

function backOf(root: HTMLElement, rect: Rect): HTMLElement | null {
  const face = faceAt(root, 'draw');
  if (face === null) return null;
  const copy = sized(face, rect);
  copy.textContent = '';
  return copy;
}

function staged(
  flights: readonly Flight[],
  root: HTMLElement,
  old: ReadonlyMap<Spot, HTMLElement>,
): { motions: Motion[]; before: Snapshot; after: Snapshot } {
  const motions: Motion[] = [];
  const before = new Map<string, HTMLElement>();
  const after = new Map<string, HTMLElement>();
  const rectOf = (spot: Spot): Rect | null =>
    (faceAt(root, spot) ?? elementAt(root, spot))?.getBoundingClientRect() ?? null;

  const copyFor = (face: Face, rect: Rect): HTMLElement | null => {
    if (face === 'draw') return backOf(root, rect);
    const found =
      typeof face === 'string'
        ? faceAt(root, face)
        : face.column
            .map((spot) => old.get(spot))
            .find((each) => each?.dataset.value === String(face.value));
    return found ? sized(found, rect) : null;
  };

  flights.forEach((flight, index) => {
    const key = String(index);
    const to = rectOf(flight.to);
    if (to === null) return;
    if (flight.type === 'turn') {
      const face = faceAt(root, flight.to);
      if (face === null) return;
      after.set(key, face);
      motions.push({ type: 'turn', key, delay: flight.delay });
      return;
    }
    const from = rectOf(flight.from);
    if (from === null) return;
    if (flight.type === 'fly') {
      const face = faceAt(root, flight.to);
      if (face === null) return;
      after.set(key, face);
      const back = flight.back ? backOf(root, from) : null;
      if (back !== null) before.set(`${key}-back`, back);
      motions.push({
        type: 'fly',
        key,
        from,
        back: back === null ? null : `${key}-back`,
        under: null,
        duration: TRAVEL_MS,
        delay: flight.delay,
      });
      return;
    }
    const small = flight.to.startsWith('seat-');
    const card = small ? rectOf('draw') : null;
    const target =
      card === null
        ? to
        : {
            left: to.left + (to.width - card.width * SEAT_SCALE) / 2,
            top: to.top + (to.height - card.height * SEAT_SCALE) / 2,
            width: card.width * SEAT_SCALE,
            height: card.height * SEAT_SCALE,
          };
    const face = copyFor(flight.face, from);
    if (face === null) return;
    before.set(key, face);
    motions.push({
      type: 'leave',
      key,
      from,
      to: target,
      duration: TRAVEL_MS,
      delay: flight.delay,
    });
  });

  const snapshot = (faces: Map<string, HTMLElement>): Snapshot => ({
    faces,
    places: new Map(),
    targets: new Map(),
  });
  return { motions, before: snapshot(before), after: snapshot(after) };
}

function reveal(root: HTMLElement): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-reveal]')) {
    element.animate([{ rotate: 'y 90deg' }, { rotate: 'y 0deg' }], {
      duration: REVEAL_MS,
      delay: Number(element.dataset.reveal) * REVEAL_STEP_MS,
      easing: 'ease-out',
      fill: 'backwards',
    });
  }
}

export function useDozenMotion(
  root: RefObject<HTMLElement | null>,
  client: ServerGameClient,
): void {
  const view = useSyncExternalStore(client.subscribe, () => client.dozen()?.view() ?? null);
  const shown = useRef<DozenTableView | null>(null);
  const before = useRef<Map<Spot, HTMLElement> | null>(null);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  stage.current ??= createStage();
  const party = useRef<ReturnType<typeof createCelebrations> | null>(null);
  party.current ??= createCelebrations();

  useEffect(
    () =>
      client.subscribe(() => {
        before.current = null;
        guarded(() => {
          if (client.dozen() !== null && root.current !== null && motionAllowed()) {
            before.current = gridFaces(root.current);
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
          const result = client.dozen()?.result();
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
          stage.current!.stop();
          party.current!.clear();
          return;
        }
        const summary = view.handSummary;
        if (summary !== null) {
          if (summary.handNumber !== was.handSummary?.handNumber) {
            stage.current!.stop();
            party.current!.play([{ type: 'hand-end' }], table);
            reveal(table);
          }
          return;
        }
        if (was.step === 'done' && view.step === 'play') {
          party.current!.play([{ type: 'your-turn' }], table);
        }
        if (view.move === undefined || view.move.id === was.move?.id) return;
        stage.current!.stop();
        const { motions, ...pictures } = staged(
          dozenFlights(view.move.steps),
          table,
          old ?? new Map<Spot, HTMLElement>(),
        );
        stage.current!.run(motions, pictures.before, pictures.after);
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
