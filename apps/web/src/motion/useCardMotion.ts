// The DOM work of the card motion. It follows the view of the game and nothing
// else: it changes no state, and nothing ever waits for it.

import { type RefObject, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import type { GameClient, TableView } from '../data/game';
import { createCelebrations } from './celebrate';
import { guarded } from './guard';
import { momentsBetween } from './moments';
import { motionAllowed } from './preference';
import styles from './motion.module.css';
import {
  type Motion,
  type Picture,
  type Place,
  type Rect,
  type Target,
  type Zone,
  cardsOf,
  finalMove,
  motionsBetween,
} from './motions';

const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const TURN_MS = 620;

/** A picture of the table with the elements of its cards. */
export type Snapshot = {
  places: Picture['places'];
  targets: NonNullable<Picture['targets']>;
  faces: ReadonlyMap<string, HTMLElement>;
};

/** Every card below `root` that is marked with `data-card`, on a place marked
 *  with `data-zone`. With `copy` the faces are copies, which keep the look of
 *  now when the page changes. */
export function look(root: HTMLElement, copy: boolean): Snapshot {
  const places = new Map<string, Place>();
  const faces = new Map<string, HTMLElement>();
  for (const face of root.querySelectorAll<HTMLElement>('[data-card]')) {
    const key = face.dataset.card!;
    const zone = face.closest<HTMLElement>('[data-zone]')!.dataset.zone as Zone;
    places.set(key, { zone, rect: face.getBoundingClientRect() });
    faces.set(key, copy ? (face.cloneNode(true) as HTMLElement) : face);
  }
  // The players of a group show no cards: what they play comes from their tile.
  for (const seat of root.querySelectorAll<HTMLElement>('[data-seat-place]')) {
    places.set(`seat-${seat.dataset.seatPlace}`, {
      zone: 'seat',
      rect: seat.getBoundingClientRect(),
    });
  }
  const targets = new Map<Target, Rect>();
  for (const zone of root.querySelectorAll<HTMLElement>('[data-zone]')) {
    const name =
      zone.dataset.zone === 'melds'
        ? (`melds-${Number(zone.dataset.owner)}` as const)
        : zone.dataset.zone === 'discard'
          ? 'discard'
          : null;
    if (name !== null) {
      targets.set(name, zone.getBoundingClientRect());
    }
  }
  return { places, targets, faces };
}

/** Cards that were let go away from their place, by key: their next move
 *  starts there. */
const held = new Map<string, Rect>();

/** Makes the next move of the card `key` start at `rect`. */
export function holdCard(key: string, rect: Rect): void {
  held.set(key, rect);
}

/** The places with each held card where it was let go. */
export function withHeld(places: Picture['places']): Picture['places'] {
  const moved = new Map(places);
  for (const [key, rect] of held) {
    const place = moved.get(key);
    if (place !== undefined) {
      moved.set(key, { ...place, rect });
    }
  }
  held.clear();
  return moved;
}

/** A copy of a card for the flight: no name, no focus, at rest. */
function copyOf(face: HTMLElement): HTMLElement {
  const copy = face.cloneNode(true) as HTMLElement;
  for (const attribute of ['data-card', 'aria-label', 'aria-pressed', 'role']) {
    copy.removeAttribute(attribute);
  }
  copy.style.transform = 'none';
  copy.style.translate = '';
  return copy;
}

/** The layer above the page for the cards in flight, and what runs now. */
export function createStage() {
  let layer: HTMLElement | null = null;
  const running = new Set<() => void>();

  const track = (animation: Animation, done?: () => void): void => {
    const stop = (): void => {
      running.delete(stop);
      animation.cancel();
      done?.();
    };
    running.add(stop);
    animation.onfinish = stop;
  };

  /** A flyer on the layer at `rect`; the layer is made on first use. */
  const place = (rect: Rect, tag: 'div' | 'span' = 'div'): HTMLElement => {
    if (layer === null) {
      layer = document.createElement('div');
      layer.className = styles.layer!;
      layer.setAttribute('aria-hidden', 'true');
      layer.setAttribute('inert', '');
      document.body.append(layer);
    }
    const flyer = document.createElement(tag);
    flyer.className = styles.flyer!;
    Object.assign(flyer.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    layer.append(flyer);
    return flyer;
  };

  /** A card of the old table leaves for a place the new one has no card on. */
  const leave = (motion: Extract<Motion, { type: 'leave' }>, face: HTMLElement): void => {
    const { from, to, duration, delay = 0 } = motion;
    const flyer = place(from);
    flyer.append(copyOf(face));
    const x = to.left + to.width / 2 - (from.left + from.width / 2);
    const y = to.top + to.height / 2 - (from.top + from.height / 2);
    const flight = flyer.animate(
      [
        { transform: 'translate(0px,0px) scale(1)' },
        { transform: `translate(${x}px,${y}px) scale(${to.width / from.width})` },
      ],
      { duration, delay, easing: EASE_OUT, fill: 'both' },
    );
    track(flight, () => {
      flyer.remove();
    });
  };

  const fly = (
    motion: Extract<Motion, { type: 'fly' }>,
    face: HTMLElement,
    back: HTMLElement | undefined,
    under: HTMLElement | undefined,
  ): void => {
    const { from, duration, delay } = motion;
    const to = face.getBoundingClientRect();
    // The card that was on top shows until the new one lands on it.
    const below = under === undefined ? null : place(to, 'span');
    below?.append(copyOf(under!));
    const flyer = place(to);
    flyer.append(copyOf(face));
    if (back !== undefined) {
      // The other card may have another size: centred, then scaled to fit.
      const other = copyOf(back);
      const width = Number.parseFloat(other.style.width);
      const height = Number.parseFloat(other.style.height);
      other.style.left = `${(to.width - width) / 2}px`;
      other.style.top = `${(to.height - height) / 2}px`;
      other.style.transform = `rotateY(180deg) scale(${to.width / width})`;
      flyer.append(other);
    }

    const x = from.left + from.width / 2 - (to.left + to.width / 2);
    const y = from.top + from.height / 2 - (to.top + to.height / 2);
    const scale = from.width / to.width;
    const turn = back === undefined ? 0 : 180;
    const lift = Math.min(70, Math.hypot(x, y) * 0.18);
    const flight = flyer.animate(
      [
        { transform: `translate(${x}px,${y}px) scale(${scale}) rotateY(${turn}deg)` },
        {
          transform: `translate(${x * 0.45}px,${y * 0.45 - lift}px) scale(${(scale + 1) / 2 + 0.08}) rotateY(${turn * 0.4}deg)`,
          offset: 0.5,
        },
        { transform: 'translate(0px,0px) scale(1) rotateY(0deg)' },
      ],
      { duration, delay, easing: EASE_OUT, fill: 'both' },
    );
    track(flight, () => {
      flyer.remove();
      below?.remove();
    });
    // The real card stays in its place and shows when the copy lands.
    track(face.animate([{ opacity: 0 }, { opacity: 0 }], { duration: duration + delay }));
  };

  return {
    /** Drops everything in motion: the page is as it is. */
    stop(): void {
      for (const stop of [...running]) {
        stop();
      }
    },

    /** `after` is null for the move that ended a hand. Its flight stays above
     *  the sheet of that hand. */
    run(motions: readonly Motion[], before: Snapshot, after: Snapshot | null): void {
      for (const motion of motions) {
        if (motion.type === 'leave') {
          leave(motion, before.faces.get(motion.key)!);
          continue;
        }
        const face = after!.faces.get(motion.key)!;
        if (motion.type === 'fly') {
          fly(
            motion,
            face,
            motion.back === null ? undefined : before.faces.get(motion.back),
            motion.under === null ? undefined : before.faces.get(motion.under),
          );
        } else if (motion.type === 'slide') {
          const to = after!.places.get(motion.key)!.rect;
          const offset = `${motion.from.left - to.left}px ${motion.from.top - to.top}px`;
          track(
            face.animate([{ translate: offset }, { translate: '0px 0px' }], {
              duration: motion.duration,
              easing: EASE_OUT,
            }),
          );
        } else {
          track(
            face.animate([{ rotate: 'y 180deg' }, { rotate: 'y 0deg' }], {
              duration: TURN_MS,
              delay: motion.delay,
              easing: EASE_OUT,
              fill: 'backwards',
            }),
          );
        }
      }
      layer?.classList.toggle(styles.over!, after === null);
    },

    remove(): void {
      this.stop();
      layer?.remove();
      layer = null;
    },
  };
}

/** What the table last showed. */
type Shown = {
  client: GameClient;
  view: TableView;
  cards: string;
  /** The hand whose cards the player has seen. */
  hand: number;
};

/** Lets the cards below `root` travel from where they were to where they go on
 *  every change of the game, and celebrates its moments (celebrate.ts). It belongs above the parts that a new hand draws
 *  anew, and it does nothing while `root` is not on the page. */
export function useCardMotion(root: RefObject<HTMLElement | null>, client: GameClient): void {
  const view = useSyncExternalStore(client.subscribe, client.view);
  const shown = useRef<Shown | null>(null);
  const before = useRef<Snapshot | null>(null);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  stage.current ??= createStage();
  const party = useRef<ReturnType<typeof createCelebrations> | null>(null);
  party.current ??= createCelebrations();

  // The client reports a change before React draws it: the last moment at which
  // the cards still lie where they were.
  useEffect(
    () =>
      client.subscribe(() => {
        before.current = null;
        guarded(() => {
          if (root.current !== null && motionAllowed()) {
            before.current = look(root.current, true);
          }
        });
      }),
    [client, root],
  );

  useLayoutEffect(() => {
    const was = shown.current?.client === client ? shown.current : null;
    const celebrate = (run: () => void): void => {
      guarded(run, () => {
        party.current!.remove();
      });
    };
    const table = root.current;
    if (table === null) {
      // The result took the place of the table: the last move still lands.
      if (was !== null) {
        celebrate(() => {
          party.current!.clear();
          const result = client.result();
          // A game that was over when this device opened it is no news.
          if (result?.winner === 0 && result.replay !== true && motionAllowed()) {
            party.current!.win();
          }
        });
      }
      shown.current = null;
      return;
    }
    if (was !== null && was.view !== view) {
      celebrate(() => {
        party.current!.prune();
        if (motionAllowed()) {
          party.current!.play(momentsBetween(was.view, view), table);
        } else {
          party.current!.clear();
        }
      });
    }
    const cards = cardsOf(view);
    if (was !== null && was.cards === cards) {
      shown.current = { ...was, view };
      return;
    }
    // A new hand is not seen while the sheet of the last one covers it.
    const covered = was !== null && was.hand !== view.handNumber && view.handSummary !== null;
    shown.current = { client, view, cards, hand: covered ? was.hand : view.handNumber };
    const old = before.current;
    before.current = null;
    guarded(
      () => {
        stage.current!.stop();
        if (old !== null) {
          old.places = withHeld(old.places);
        } else {
          held.clear();
        }
        if (was === null || old === null || !motionAllowed()) {
          return;
        }
        if (covered) {
          // Only the change that ended the hand: what follows lies under the sheet.
          if (view.handSummary?.handNumber === was.view.handNumber) {
            stage.current!.run(
              finalMove({ view: was.view, places: old.places, targets: old.targets }, view),
              old,
              null,
            );
          }
          return;
        }
        const now = look(table, false);
        const motions = motionsBetween(
          { view: was.view, places: old.places },
          { view, places: now.places },
          was.hand !== view.handNumber,
        );
        stage.current!.run(motions, old, now);
      },
      () => {
        stage.current!.remove();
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
