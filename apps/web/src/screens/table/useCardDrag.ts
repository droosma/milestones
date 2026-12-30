// Dragging a hand card. It adds no rule: a drag selects the card as a tap does,
// which shows the targets, and a drop on a target clicks it.

import { type PointerEvent, useEffect, useRef } from 'react';

import type { CardId } from '@milestones/engine';

import { motionAllowed } from '../../motion/preference';
import { holdCard } from '../../motion/useCardMotion';

/** A press that moves less than this many px stays a tap. */
const DRAG_PX = 9;
const RETURN_MS = 260;
/** A card held this close to the edge of a scrolling area scrolls it. */
const SCROLL_EDGE_PX = 24;
const SCROLL_STEP_PX = 8;
/** A held card scrolls one step this often, also while it rests. */
const SCROLL_EVERY_MS = 16;

type Drag = { card: HTMLElement; abort: () => void };

/** The pointer-down handler of a hand card. `disabled` ends a running drag.
 *  `onEnd` follows every drag, after the click on the target it was dropped on. */
export function useCardDrag(
  onSelect: (id: CardId) => void,
  disabled: boolean,
  onEnd?: () => void,
): (event: PointerEvent<HTMLElement>, id: CardId) => void {
  const running = useRef<Drag | null>(null);

  // The card may leave the hand, or your turn may end, while it is held.
  useEffect(() => {
    if (running.current !== null && (disabled || !running.current.card.isConnected)) {
      running.current.abort();
    }
  });
  useEffect(() => () => running.current?.abort(), []);

  return (event, id) => {
    const wrapper = event.currentTarget;
    const card = wrapper.querySelector('button');
    if (card === null || event.button !== 0 || !event.isPrimary) {
      return;
    }
    running.current?.abort();
    const { pointerId, clientX: startX, clientY: startY } = event;
    // The targets that appear may move the hand: the card stays under the pointer.
    const start = wrapper.getBoundingClientRect();
    let dragging = false;
    let pointer = { x: startX, y: startY };
    let scrolling: number | undefined;

    const move = (now: globalThis.PointerEvent): void => {
      if (now.pointerId !== pointerId) {
        return;
      }
      const x = now.clientX - startX;
      const y = now.clientY - startY;
      if (!dragging) {
        if (Math.hypot(x, y) < DRAG_PX) {
          return;
        }
        dragging = true;
        wrapper.dataset.dragging = '';
        card.style.zIndex = '20';
        // So the element under the pointer is the target and not the card.
        card.style.pointerEvents = 'none';
        onSelect(id);
        scrolling = window.setInterval(() => {
          scrollNearEdge(pointer.x, pointer.y);
        }, SCROLL_EVERY_MS);
      }
      const box = wrapper.getBoundingClientRect();
      card.style.translate = `${x - (box.left - start.left)}px ${y - (box.top - start.top)}px`;
      pointer = { x: now.clientX, y: now.clientY };
    };

    const stop = (): void => {
      running.current = null;
      window.clearInterval(scrolling);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      document.removeEventListener('selectstart', preventDefault);
    };
    const rest = (): void => {
      delete wrapper.dataset.dragging;
      card.style.zIndex = '';
      card.style.pointerEvents = '';
      card.style.translate = '';
    };
    const comeBack = (): void => {
      const from = card.getBoundingClientRect();
      rest();
      if (motionAllowed()) {
        const to = card.getBoundingClientRect();
        card.animate(
          [{ translate: `${from.left - to.left}px ${from.top - to.top}px` }, { translate: '0 0' }],
          { duration: RETURN_MS, easing: 'ease-out' },
        );
      }
    };
    const abort = (): void => {
      stop();
      rest();
      if (dragging) {
        onEnd?.();
      }
    };

    const up = (now: globalThis.PointerEvent): void => {
      if (now.pointerId !== pointerId) {
        return;
      }
      stop();
      if (!dragging) {
        return;
      }
      swallowClick();
      const target = document
        .elementFromPoint(now.clientX, now.clientY)
        ?.closest<HTMLElement>('[data-drop]');
      if (target === null || target === undefined) {
        comeBack();
        onEnd?.();
        return;
      }
      // The flight of the card starts where it was let go.
      holdCard(`card-${id}`, card.getBoundingClientRect());
      rest();
      // After the click of this drag, which must not reach the target's click.
      setTimeout(() => {
        target.click();
        onEnd?.();
      });
    };
    const cancel = (now: globalThis.PointerEvent): void => {
      if (now.pointerId !== pointerId) {
        return;
      }
      stop();
      if (dragging) {
        comeBack();
        onEnd?.();
      }
    };

    running.current = { card, abort };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    document.addEventListener('selectstart', preventDefault);
  };
}

/** Scrolls the laid cards under the pointer when it is near their top or bottom,
 *  so a target out of sight can be reached while a card is held. */
function scrollNearEdge(x: number, y: number): void {
  // jsdom has no elementFromPoint.
  let element = document.elementFromPoint?.(x, y) ?? null;
  while (element !== null && !scrollsDown(element)) {
    element = element.parentElement;
  }
  if (element === null) {
    return;
  }
  const { top, bottom } = element.getBoundingClientRect();
  if (y < top + SCROLL_EDGE_PX) {
    element.scrollTop -= SCROLL_STEP_PX;
  } else if (y > bottom - SCROLL_EDGE_PX) {
    element.scrollTop += SCROLL_STEP_PX;
  }
}

/** A scroll area with more than it shows. Script can also scroll an
 *  `overflow: hidden` box, such as the whole table, which must stay put. */
function scrollsDown(element: Element): boolean {
  return (
    element.scrollHeight > element.clientHeight &&
    ['auto', 'scroll'].includes(getComputedStyle(element).overflowY)
  );
}

function preventDefault(event: Event): void {
  event.preventDefault();
}

/** A mouse sends a click after a drag: it must not count as a tap. */
function swallowClick(): void {
  const swallow = (click: Event): void => {
    click.stopPropagation();
    click.preventDefault();
  };
  window.addEventListener('click', swallow, true);
  setTimeout(() => {
    window.removeEventListener('click', swallow, true);
  });
}
