import { useEffect, useRef } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

const CONTROLS =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The keyboard of a modal sheet: the focus moves into it when it opens and
 *  stays there, and Escape closes it. Give the sheet `ref`, `onKeyDown` and
 *  `tabIndex={-1}`. Escape calls the `close` of the latest render. */
export function useSheetFocus(close: () => void): {
  ref: RefObject<HTMLElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
} {
  const ref = useRef<HTMLElement>(null);
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });

  // Focus moves into the sheet when it opens, so keyboard and screen-reader
  // users start inside the dialog instead of on the dimmed table behind it.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  // Escape closes the sheet wherever the focus is: the listener sits on the
  // document, so a click on the dimmed overlay cannot strand the player.
  useEffect(() => {
    function onEscape(event: globalThis.KeyboardEvent): void {
      if (event.key === 'Escape') {
        latest.current();
      }
    }
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('keydown', onEscape);
    };
  }, []);

  // Tab from the last control wraps to the first one, Shift+Tab from the first
  // one (or the sheet itself) wraps to the last, so the dimmed table behind the
  // sheet stays out of reach.
  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Tab' || ref.current === null) {
      return;
    }
    const controls = Array.from(ref.current.querySelectorAll<HTMLElement>(CONTROLS));
    const first = controls.at(0);
    const last = controls.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === ref.current) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return { ref, onKeyDown };
}
