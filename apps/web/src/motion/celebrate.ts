// Bursts, labels and the other decoration of the big moments. It changes no
// state, takes no tap and is hidden from screen readers.

import { LIFT } from '../cards/Card';
import styles from './celebrate.module.css';
import type { PlayerIndex } from '@milestones/engine';
import { guarded } from './guard';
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

/** The centre nearest to `want`, straight above or below it, at which a box of
 *  `size` lies inside the window and on nothing that is `taken`; null when there
 *  is none. It never moves sideways, so a label stays centred. */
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
  const x = clamp(want.x, size.width, window.width);
  const start = clamp(want.y, size.height, window.height);
  // Steps through the wanted point, so that a free wanted point is the answer.
  for (
    let y = start - Math.floor((start - size.height / 2) / SEARCH_STEP) * SEARCH_STEP;
    y <= window.height - size.height / 2;
    y += SEARCH_STEP
  ) {
    const far = Math.abs(y - want.y);
    if (far < distance && !taken.some((box) => overlaps(boxAt({ x, y }, size), box))) {
      best = { x, y };
      distance = far;
    }
  }
  return best;
}

/** Where `element` lies once nothing slides or shakes: its box without the
 *  `translate` that moves it, or a part of the page around it, just now. */
function settled(element: Element): Box {
  const box = element.getBoundingClientRect();
  const { width, height } = box;
  let { left, top } = box;
  for (let part: Element | null = element; part !== null; part = part.parentElement) {
    const { translate } = getComputedStyle(part);
    if (translate && translate !== 'none') {
      const [x = 0, y = 0] = translate.split(' ').map((value) => Number.parseFloat(value));
      left -= x;
      top -= y;
    }
  }
  return { left, top, width, height };
}

const takenBoxes = (within: ParentNode = document): Box[] =>
  [...within.querySelectorAll(TAKEN)]
    // The copies of cards in flight are inert.
    .filter((element) => element.closest('[inert]') === null)
    .map((element): Box => {
      const { left, top, width, height } = settled(element);
      // A card of the hand lifts with a transition, after the label is placed.
      const rise = element.closest('[data-zone="hand"]') === null ? 0 : HAND_RISE;
      return { left, top: top - rise, width, height: height === 0 ? 0 : height + rise };
    })
    .filter((box) => box.width > 0 && box.height > 0);

export function createCelebrations() {
  let layer: HTMLElement | null = null;
  /** Ends each thing that waits or moves. */
  const running = new Set<() => void>();
  /** The labels on show, at most one at each player. */
  const labels = new Map<() => void, { who: PlayerIndex; box: Box; onSheet: boolean }>();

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
      // A step that fails can leave a part that nothing tracks yet.
      guarded(run, remove);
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

  /** A short text centred at `anchor`, moved up or down off cards and buttons.
   *  It replaces the label of the same player. With a dialog open that `anchor`
   *  is not part of, or no free place, there is no label. */
  const label = (
    who: PlayerIndex,
    text: string,
    kind: 'gold' | 'coral',
    anchor: Element,
    side: 'above' | 'on',
  ): void => {
    for (const [stop, shown] of [...labels]) {
      if (shown.who === who) {
        stop();
      }
    }
    const sheet = anchor.closest('[role="dialog"]');
    if (sheet === null && document.querySelector('[role="dialog"]') !== null) {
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
    const box = settled(anchor);
    const spot = freeSpot(
      {
        x: box.left + box.width / 2,
        y: side === 'above' ? box.top - size.height / 2 : box.top + box.height / 2,
      },
      size,
      [...takenBoxes(sheet ?? document), ...[...labels.values()].map((shown) => shown.box)],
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
      { who, box: boxAt(spot, size), onSheet: sheet !== null },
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

  const remove = (): void => {
    clear();
    layer?.remove();
    layer = null;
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
      // The layer lies over the sheet of a hand that this lay down ended.
      stage().classList.toggle(styles.over!, moment.endsHand === true);
      later(LAY_DOWN_WAIT_MS, () => {
        if (moment.endsHand) {
          const row = find(`[data-anchor="milestone-${moment.who}"]`);
          if (row === null) {
            return;
          }
          if (moment.who === 0) {
            burst(row);
            label(0, `Milestone ${moment.milestone}!`, 'gold', row, 'above');
          } else {
            label(moment.who, 'Laid down', 'gold', row, 'on');
          }
        } else if (moment.who === 0) {
          const melds = find('[data-anchor="melds"]');
          if (melds !== null) {
            burst(melds);
            label(0, `Milestone ${moment.milestone}!`, 'gold', melds, 'above');
          }
        } else {
          // A group's tiles have no trail.
          const seat = `[data-anchor="seat-${moment.who}"]`;
          const place = find(`${seat} [data-anchor="trail"]`) ?? find(seat);
          if (place !== null) {
            label(moment.who, 'Laid down', 'gold', place, 'on');
          }
        }
      });
    } else if (moment.type === 'blocked') {
      const mine = moment.who === 0;
      const place = find(mine ? '[data-zone="hand"]' : `[data-anchor="seat-${moment.who}"]`);
      if (place !== null) {
        shake(place);
        later(BLOCK_WAIT_MS, () => {
          label(
            moment.who,
            mine ? 'You are blocked' : 'Blocked!',
            'coral',
            place,
            mine ? 'above' : 'on',
          );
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
        const survives =
          moment.type === 'hand-end' ||
          moment.type === 'your-turn' ||
          (moment.type === 'laid-down' && moment.endsHand);
        if (!ended || survives) {
          show(moment, root);
        }
      }
    },

    /** One burst from `element`, above a sheet that holds it. */
    cheer(element: Element): void {
      stage().classList.add(styles.over!);
      burst(element);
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
      for (const [stop, { box, onSheet }] of [...labels]) {
        // What lies under the sheet is under its label too.
        if (!onSheet && taken.some((other) => overlaps(box, other))) {
          stop();
        }
      }
    },

    remove,
  };
}
