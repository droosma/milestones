// Bursts, labels and the other decoration of the big moments. It changes no
// state, takes no tap and is hidden from screen readers.

import { LIFT } from '../cards/Card';
import styles from './celebrate.module.css';
import type { Moment } from './moments';

export type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };
type Point = { x: number; y: number };

export const LABEL_MS = 1200;
/** Lets the cards land and the lay-down sheet close before a label is placed. */
const LAY_DOWN_WAIT_MS = 380;
const BLOCK_WAIT_MS = 260;
const COUNT_WAIT_MS = 150;
const COUNT_MS = 700;
const VIBRATION_MS = 35;
const SEARCH_STEP = 6;
/** A label never lies on these. */
const TAKEN = '[data-card], button, a[href], input, summary';
/** How far above its place a card of the hand can rise: selected, and under a
 *  mouse (Hand.module.css). */
const HAND_RISE = LIFT + 8;
const SHAPES = ['circle', 'triangle', 'diamond', 'square'] as const;

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

const boxAt = ({ x, y }: Point, { width, height }: Size): Box => ({
  left: x - width / 2,
  top: y - height / 2,
  width,
  height,
});

/** The centre nearest to `want` at which a box of `size` lies inside the
 *  window and on nothing that is `taken`; null when there is none. */
export function freeSpot(
  want: Point,
  size: Size,
  taken: readonly Box[],
  window: Size,
): Point | null {
  let best: Point | null = null;
  let distance = Infinity;
  const clamp = (value: number, length: number, room: number): number =>
    Math.min(Math.max(value, length / 2), room - length / 2);
  const start = {
    x: clamp(want.x, size.width, window.width),
    y: clamp(want.y, size.height, window.height),
  };
  // A grid through the wanted point, so that a free wanted point is the answer.
  const first = (at: number, length: number): number =>
    at - Math.floor((at - length / 2) / SEARCH_STEP) * SEARCH_STEP;
  for (
    let y = first(start.y, size.height);
    y <= window.height - size.height / 2;
    y += SEARCH_STEP
  ) {
    for (let x = first(start.x, size.width); x <= window.width - size.width / 2; x += SEARCH_STEP) {
      const far = Math.hypot(x - want.x, y - want.y);
      if (far < distance && !taken.some((box) => overlaps(boxAt({ x, y }, size), box))) {
        best = { x, y };
        distance = far;
      }
    }
  }
  return best;
}

const takenBoxes = (): Box[] =>
  [...document.querySelectorAll(TAKEN)]
    // The copies of cards in flight are inert.
    .filter((element) => element.closest('[inert]') === null)
    .map((element): Box => {
      const { left, top, width, height } = element.getBoundingClientRect();
      // A card of the hand lifts with a transition, after the label is placed.
      const rise = element.closest('[data-zone="hand"]') === null ? 0 : HAND_RISE;
      return { left, top: top - rise, width, height: height === 0 ? 0 : height + rise };
    })
    .filter((box) => box.width > 0 && box.height > 0);

export function createCelebrations() {
  let layer: HTMLElement | null = null;
  /** Ends each thing that waits or moves. */
  const running = new Set<() => void>();
  const labels = new Map<() => void, Box>();

  const stage = (): HTMLElement => {
    if (layer === null) {
      layer = document.createElement('div');
      layer.className = styles.layer!;
      layer.setAttribute('aria-hidden', 'true');
      layer.setAttribute('inert', '');
      document.body.append(layer);
    }
    return layer;
  };

  const track = (animation: Animation, done?: () => void): (() => void) => {
    const stop = (): void => {
      running.delete(stop);
      labels.delete(stop);
      animation.cancel();
      done?.();
    };
    running.add(stop);
    animation.onfinish = stop;
    return stop;
  };

  const later = (ms: number, run: () => void): void => {
    const stop = (): void => {
      running.delete(stop);
      clearTimeout(timer);
    };
    const timer = setTimeout(() => {
      running.delete(stop);
      run();
    }, ms);
    running.add(stop);
  };

  /** A burst of the four card shapes from the middle of `from`. */
  const burst = (from: Element, count = 22, power = 1): void => {
    const box = from.getBoundingClientRect();
    for (let index = 0; index < count; index += 1) {
      const bit = document.createElement('i');
      bit.className = `${styles.bit} ${styles[SHAPES[index % SHAPES.length]!]}`;
      bit.style.left = `${box.left + box.width / 2}px`;
      bit.style.top = `${box.top + box.height / 2}px`;
      stage().append(bit);
      const angle = (index / count) * Math.PI * 2 + Math.random() * 0.5;
      const far = (90 + Math.random() * 150) * power;
      const x = Math.cos(angle) * far * 1.5;
      const y = Math.sin(angle) * far - 60 * power;
      const turn = (Math.random() - 0.5) * 720;
      const flight = bit.animate(
        [
          { transform: 'translate(-50%,-50%) scale(0.2)', opacity: 1 },
          {
            transform: `translate(${x}px,${y}px) rotate(${turn}deg) scale(1)`,
            opacity: 1,
            offset: 0.5,
          },
          {
            transform: `translate(${x * 1.15}px,${y + 190 * power}px) rotate(${turn * 1.6}deg) scale(0.7)`,
            opacity: 0,
          },
        ],
        {
          duration: 1100 + Math.random() * 500,
          easing: 'cubic-bezier(0.15,0.7,0.4,1)',
          fill: 'both',
        },
      );
      track(flight, () => {
        bit.remove();
      });
    }
  };

  /** A short text as near to `want` as it can be without covering a card or a
   *  button. With a dialog open, or no free place, there is no label. */
  const label = (
    text: string,
    kind: 'gold' | 'coral',
    anchor: Element,
    side: 'above' | 'on',
  ): void => {
    if (document.querySelector('[role="dialog"]') !== null) {
      return;
    }
    const element = document.createElement('b');
    element.className = `${styles.label} ${styles[kind]}`;
    element.textContent = text;
    stage().append(element);
    // Room for the overshoot and the tilt of the animation.
    const size = {
      width: element.offsetWidth * 1.15,
      height: element.offsetHeight * 1.15 + element.offsetWidth * 0.06,
    };
    const box = anchor.getBoundingClientRect();
    const spot = freeSpot(
      {
        x: box.left + box.width / 2,
        y: side === 'above' ? box.top - size.height / 2 : box.top + box.height / 2,
      },
      size,
      [...takenBoxes(), ...labels.values()],
      { width: window.innerWidth, height: window.innerHeight },
    );
    if (spot === null) {
      element.remove();
      return;
    }
    element.style.left = `${spot.x}px`;
    element.style.top = `${spot.y}px`;
    const at = (scale: number): string => `translate(-50%,-50%) scale(${scale}) rotate(-3deg)`;
    const pop = element.animate(
      [
        { transform: at(0.4), opacity: 0 },
        { transform: at(1.12), opacity: 1, offset: 0.16 },
        { transform: at(1), opacity: 1, offset: 0.25 },
        { transform: at(1), opacity: 1, offset: 0.8 },
        { transform: at(0.96), opacity: 0 },
      ],
      { duration: LABEL_MS, easing: 'ease-out', fill: 'both' },
    );
    labels.set(
      track(pop, () => {
        element.remove();
      }),
      boxAt(spot, size),
    );
  };

  const shake = (element: Element): void => {
    track(
      element.animate(
        [
          { translate: '0px' },
          { translate: '-7px' },
          { translate: '6px' },
          { translate: '-4px' },
          { translate: '0px' },
        ],
        { duration: 320, delay: BLOCK_WAIT_MS },
      ),
    );
  };

  /** Counts the number in `element` up from `data-from` to `data-count`. Only
   *  the text node React made changes, and it ends at the exact value. */
  const countUp = (element: HTMLElement): void => {
    const text = element.firstChild!;
    const to = Number(element.dataset.count);
    const from = Number(element.dataset.from);
    let start: number | null = null;
    let frame = 0;
    const stop = (): void => {
      running.delete(stop);
      cancelAnimationFrame(frame);
      text.nodeValue = String(to);
    };
    const step = (now: number): void => {
      start ??= now + COUNT_WAIT_MS;
      const part = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      if (part === 1) {
        stop();
        return;
      }
      text.nodeValue = String(Math.round(from + (to - from) * (1 - (1 - part) ** 3)));
      frame = requestAnimationFrame(step);
    };
    text.nodeValue = String(from);
    running.add(stop);
    frame = requestAnimationFrame(step);
  };

  const clear = (): void => {
    for (const stop of [...running]) {
      stop();
    }
  };

  /** A label stays where it was put, so it goes when the page moves under it.
   *  What waits measures its place when it fires, and goes on. */
  const clearLabels = (): void => {
    for (const stop of [...labels.keys()]) {
      stop();
    }
  };

  const show = (moment: Moment, root: HTMLElement): void => {
    const find = (selector: string): HTMLElement | null => root.querySelector(selector);
    if (moment.type === 'hand-end') {
      for (const element of root.querySelectorAll<HTMLElement>('[data-count]')) {
        countUp(element);
      }
    } else if (moment.type === 'laid-down') {
      later(LAY_DOWN_WAIT_MS, () => {
        if (moment.who === 'you') {
          const melds = find('[data-anchor="melds"]');
          if (melds !== null) {
            burst(melds);
            label(`Milestone ${moment.milestone}!`, 'gold', melds, 'above');
          }
        } else {
          const trail = find('[data-anchor="opponent"] [data-anchor="trail"]');
          if (trail !== null) {
            label('Laid down', 'gold', trail, 'on');
          }
        }
      });
    } else if (moment.type === 'blocked') {
      const mine = moment.who === 'you';
      const place = find(mine ? '[data-zone="hand"]' : '[data-anchor="opponent"]');
      if (place !== null) {
        shake(place);
        later(BLOCK_WAIT_MS, () => {
          label(mine ? 'You are blocked' : 'Blocked!', 'coral', place, mine ? 'above' : 'on');
        });
      }
    } else {
      const ring = find('[data-anchor="turn"]');
      if (ring !== null) {
        track(
          ring.animate([{ scale: '1' }, { scale: '1.14' }, { scale: '1' }], {
            duration: 520,
            easing: 'ease-out',
          }),
        );
      }
      // A browser refuses to vibrate before the player touched the page.
      if (navigator.userActivation?.hasBeenActive !== false) {
        navigator.vibrate?.(VIBRATION_MS);
      }
    }
  };

  return {
    clear,

    /** Watches the page move under the labels, until the result is called. */
    listen(): () => void {
      window.addEventListener('resize', clearLabels);
      window.addEventListener('scroll', clearLabels, true);
      return () => {
        window.removeEventListener('resize', clearLabels);
        window.removeEventListener('scroll', clearLabels, true);
      };
    },

    play(moments: readonly Moment[], root: HTMLElement): void {
      // What the last hand showed goes with it.
      const ended = moments.some((moment) => moment.type === 'hand-end');
      if (ended) {
        clear();
      }
      for (const moment of moments) {
        if (!ended || moment.type === 'hand-end' || moment.type === 'your-turn') {
          show(moment, root);
        }
      }
    },

    /** Three bursts from the trophy of the result. */
    win(): void {
      [0, 350, 800].forEach((wait, index) => {
        later(250 + wait, () => {
          const cup = document.querySelector('[data-anchor="cup"]');
          if (cup !== null) {
            burst(cup, 34, 1.3 + index * 0.35);
          }
        });
      });
    },

    /** Drops the labels that a change of the page put a card or button under. */
    prune(): void {
      if (labels.size === 0) {
        return;
      }
      const taken = takenBoxes();
      for (const [stop, box] of [...labels]) {
        if (taken.some((other) => overlaps(box, other))) {
          stop();
        }
      }
    },

    remove(): void {
      clear();
      layer?.remove();
      layer = null;
    },
  };
}
