// The DOM work of the card motion. It follows the view of the game and nothing
// else: it changes no state, and nothing ever waits for it.

import { type RefObject, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import type { GameClient, TableView } from '../data/game';
import styles from './motion.module.css';
import {
  type Motion,
  type Picture,
  type Place,
  type Zone,
  cardsOf,
  motionsBetween,
} from './motions';

const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const TURN_MS = 620;

/** A picture of the table with the elements of its cards. */
type Snapshot = {
  places: Picture['places'];
  faces: ReadonlyMap<string, HTMLElement>;
};

/** Every card below `root` that is marked with `data-card`, on a place marked
 *  with `data-zone`. With `copy` the faces are copies, which keep the look of
 *  now when the page changes. */
function look(root: HTMLElement, copy: boolean): Snapshot {
  const places = new Map<string, Place>();
  const faces = new Map<string, HTMLElement>();
  for (const face of root.querySelectorAll<HTMLElement>('[data-card]')) {
    const key = face.dataset.card!;
    const zone = face.closest<HTMLElement>('[data-zone]')!.dataset.zone as Zone;
    places.set(key, { zone, rect: face.getBoundingClientRect() });
    faces.set(key, copy ? (face.cloneNode(true) as HTMLElement) : face);
  }
  return { places, faces };
}

/** False for a player who asked for less motion, in a hidden tab, and in a
 *  browser that cannot animate. */
function motionAllowed(): boolean {
  return (
    typeof Element.prototype.animate === 'function' &&
    document.visibilityState !== 'hidden' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** A copy of a card for the flight: no name, no focus, at rest. */
function copyOf(face: HTMLElement): HTMLElement {
  const copy = face.cloneNode(true) as HTMLElement;
  for (const attribute of ['data-card', 'aria-label', 'aria-pressed', 'role']) {
    copy.removeAttribute(attribute);
  }
  copy.style.transform = 'none';
  return copy;
}

/** The layer above the page for the cards in flight, and what runs now. */
function createStage() {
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

  const fly = (
    motion: Extract<Motion, { type: 'fly' }>,
    face: HTMLElement,
    back: HTMLElement | undefined,
  ): void => {
    if (layer === null) {
      layer = document.createElement('div');
      layer.className = styles.layer!;
      layer.setAttribute('aria-hidden', 'true');
      layer.setAttribute('inert', '');
      document.body.append(layer);
    }
    const { from, duration, delay } = motion;
    const to = face.getBoundingClientRect();
    const flyer = document.createElement('div');
    flyer.className = styles.flyer!;
    Object.assign(flyer.style, {
      left: `${to.left}px`,
      top: `${to.top}px`,
      width: `${to.width}px`,
      height: `${to.height}px`,
    });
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
    layer.append(flyer);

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

    run(motions: readonly Motion[], before: Snapshot, after: Snapshot): void {
      for (const motion of motions) {
        const face = after.faces.get(motion.key)!;
        if (motion.type === 'fly') {
          fly(motion, face, motion.back === null ? undefined : before.faces.get(motion.back));
        } else if (motion.type === 'slide') {
          const to = after.places.get(motion.key)!.rect;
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
 *  every change of the game. It belongs above the parts that a new hand draws
 *  anew, and it does nothing while `root` is not on the page. */
export function useCardMotion(root: RefObject<HTMLElement | null>, client: GameClient): void {
  const view = useSyncExternalStore(client.subscribe, client.view);
  const shown = useRef<Shown | null>(null);
  const before = useRef<Snapshot | null>(null);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  stage.current ??= createStage();

  // The client reports a change before React draws it: the last moment at which
  // the cards still lie where they were.
  useEffect(
    () =>
      client.subscribe(() => {
        before.current = root.current !== null && motionAllowed() ? look(root.current, true) : null;
      }),
    [client, root],
  );

  useLayoutEffect(() => {
    const was = shown.current?.client === client ? shown.current : null;
    if (root.current === null) {
      stage.current!.stop();
      shown.current = null;
      return;
    }
    const cards = cardsOf(view);
    if (was !== null && was.cards === cards) {
      shown.current = { ...was, view };
      return;
    }
    stage.current!.stop();
    // A new hand is not seen while the sheet of the last one covers it.
    const covered = was !== null && was.hand !== view.handNumber && view.handSummary !== null;
    shown.current = { client, view, cards, hand: covered ? was.hand : view.handNumber };
    const old = before.current;
    before.current = null;
    if (was === null || covered || old === null || !motionAllowed()) {
      return;
    }
    const now = look(root.current, false);
    const motions = motionsBetween(
      { view: was.view, places: old.places },
      { view, places: now.places },
      was.hand !== view.handNumber,
    );
    stage.current!.run(motions, old, now);
  }, [client, root, view]);

  useEffect(
    () => () => {
      stage.current!.remove();
    },
    [],
  );
}
