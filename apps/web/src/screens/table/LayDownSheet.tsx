import { useContext, useEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';

import {
  type Card as EngineCard,
  type CardId,
  type LaidMeld,
  type MeldError,
  type MeldRequirement,
  type Side,
  faceOf,
  formMeld,
  getProfile,
  runGapValues,
} from '@milestones/engine';

import { Card } from '../../cards/Card';
import { GameContext, useGameView } from '../../data/game';
import { navigate, useRoute } from '../../router';
import { missingLabel, requirementLabel } from './MilestonePanel';
import styles from './LayDownSheet.module.css';

/** A short English text for every MeldError member. The table is typed
 *  against the union, so a new MeldError member fails the type check until it
 *  gets a text here. */
export const MELD_ERROR_TEXT = {
  'too-few-cards': 'Needs more cards',
  'contains-block': 'A block can never be part of a meld',
  'no-number-card': 'Needs at least one number card',
  'mixed-values': 'The number cards do not match',
  'mixed-colors': 'The colors do not match',
  'wrong-parity': 'A number has the wrong odd or even',
  'duplicate-value': 'Two number cards share a value',
  'not-consecutive': 'The numbers do not form a run',
  'out-of-range': 'The run does not fit 1 to 12',
  'not-pairs': 'The cards do not form pairs',
} satisfies Record<MeldError, string>;

/** The English article before a run value: "an 8" and "an 11", "a 5". */
function articleFor(value: number): string {
  return value === 8 || value === 11 ? 'an' : 'a';
}

/** The words for the values a short run still misses. `short` is true while
 *  the group holds fewer cards than the run, when a wild can fill a missing
 *  slot; then the text names a wild beside the values. */
function gapText(missing: number[], short: boolean): string {
  const list = missing.join(', ');
  if (missing.length === 1) {
    const value = missing[0]!;
    return short
      ? `Needs ${articleFor(value)} ${value} or a Wild`
      : `Needs ${articleFor(value)} ${value}`;
  }
  return short ? `Needs ${list} or Wilds` : `Needs ${list}`;
}

/** The status line of a ready group: the meld's own numbers, as
 *  docs/design/LayDown.dc.html phrases them ("Ready · 7s", "Ready · 3 to 6"). */
function readyText(meld: LaidMeld): string {
  switch (meld.kind) {
    case 'set':
      return `Ready · ${meld.value}s`;
    case 'run':
    case 'colorRun':
    case 'oddRun':
    case 'evenRun':
      return `Ready · ${meld.start} to ${meld.end}`;
    case 'color':
      return `Ready · ${meld.color}`;
    case 'odd':
    case 'even':
      return `Ready · ${meld.cards.length} ${meld.kind}`;
    case 'pairRun':
      return `Ready · ${meld.start} to ${meld.end} pairs`;
  }
}

/** How close one group of cards is to its requirement: the status line of
 *  the group row. A short group names the cards it still needs, a run whose
 *  values do not fit names the gap, and every other failure takes its text
 *  from MELD_ERROR_TEXT. */
export function groupStatus(
  req: MeldRequirement,
  cards: readonly EngineCard[],
  side: Side,
): { ok: true; text: string } | { ok: false; text: string } {
  const meld = formMeld(req, cards, side);
  if (meld.ok) {
    return { ok: true, text: readyText(meld.value) };
  }

  const missingCards = req.size - cards.length;
  if (missingCards > 0) {
    // A short run names the values it misses when every missing slot is one
    // value the run can still take.
    const missing = runGapValues(req, cards, side);
    if (missing !== null && missing.length === missingCards) {
      return { ok: false, text: gapText(missing, true) };
    }
    return {
      ok: false,
      text: `Needs ${missingCards} more card${missingCards === 1 ? '' : 's'}`,
    };
  }

  // A full or overfull run whose values do not fit names the gap.
  if (meld.error === 'not-consecutive' || meld.error === 'out-of-range') {
    const missing = runGapValues(req, cards, side);
    if (missing !== null && missing.length > 0) {
      return { ok: false, text: gapText(missing, false) };
    }
  }
  return { ok: false, text: MELD_ERROR_TEXT[meld.error] };
}

/** Fills one group per requirement from an arrangement: the ids of each list
 *  that are still in the hand, in the arrangement's order. */
function applyArrangement(
  arrangement: CardId[][] | null,
  requirements: readonly MeldRequirement[],
  hand: readonly EngineCard[],
): CardId[][] {
  const inHand = new Set(hand.map((card) => card.id));
  return requirements.map((_, index) => {
    const ids = arrangement?.[index] ?? [];
    return ids.filter((id) => inHand.has(id));
  });
}

/** True when `next` holds every card of `current` in the same group, and more. */
function onlyAdds(current: CardId[][], next: CardId[][]): boolean {
  return (
    next.flat().length > current.flat().length &&
    current.every((group, index) => group.every((id) => next[index]?.includes(id) === true))
  );
}

/** The lay-down sheet of docs/design/LayDown.dc.html: a bottom sheet over the
 *  dimmed table, opened by `sheet=laydown` on the table route. One row per
 *  requirement of the milestone with its status, the hand below, and the
 *  Auto-arrange and Lay down buttons. The assembly is local state: tapping a
 *  hand card adds it to the highlighted group, tapping a card in a group
 *  returns it to the hand, and Close or a lay down drops it all. The line at
 *  the top says whether the milestone is complete, and a group that a tap or
 *  Auto-arrange completes passes the highlight to the next open one. A card
 *  taken from a group can move the highlight back to that group. */
export function LayDownSheet(props: {
  /** Closes the sheet of a table that is not on the table route. */
  onClose?: () => void;
}): JSX.Element {
  const view = useGameView();
  const client = useContext(GameContext);
  const route = useRoute();
  const milestone = getProfile(view.mode).milestones[view.you.milestone - 1];
  const requirements = milestone?.requirements ?? [];
  const sheetRef = useRef<HTMLElement>(null);

  // The groups open with the scene's arrangement applied, so the sheet shows
  // the cards that can go into the milestone as soon as it opens.
  const [groups, setGroups] = useState<CardId[][]>(() =>
    applyArrangement(client?.arrangement() ?? null, requirements, view.you.hand),
  );
  // The first group that is not complete takes the first tap.
  const [highlighted, setHighlighted] = useState(() => {
    const open = requirements.findIndex((req, index) => {
      const cards = view.you.hand.filter((card) => groups[index]?.includes(card.id));
      return !formMeld(req, cards, view.side).ok;
    });
    return Math.max(0, open);
  });
  const [foundNothing, setFoundNothing] = useState(false);

  const backToTable = (): void => {
    if (props.onClose !== undefined) {
      props.onClose();
      return;
    }
    navigate({
      screen: 'table',
      scene: route.screen === 'table' ? route.scene : '',
      sheet: null,
    });
  };

  // Focus moves into the sheet when it opens, so keyboard and screen-reader
  // users start inside the dialog instead of on the dimmed table behind it.
  useEffect(() => {
    sheetRef.current?.focus();
  }, []);

  // Escape closes the sheet wherever the focus is: the listener sits on the
  // document, so a click on the dimmed overlay cannot strand the player.
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key === 'Escape') {
        backToTable();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
    // The scene does not change while the sheet is open, so the mount-time
    // backToTable is the one Escape closes with.
  }, []);

  const cardById = new Map(view.you.hand.map((card) => [card.id, card]));
  const placed = new Set(groups.flat());
  const hand = view.you.hand.filter((card) => !placed.has(card.id));
  const cardsOf = (group: CardId[] | undefined): EngineCard[] =>
    (group ?? []).flatMap((id) => {
      const card = cardById.get(id);
      return card === undefined ? [] : [card];
    });
  const statuses = requirements.map((req, index) =>
    groupStatus(req, cardsOf(groups[index]), view.side),
  );
  const allOk = requirements.length > 0 && statuses.every((status) => status.ok);

  const isComplete = (index: number, ids: CardId[]): boolean =>
    formMeld(requirements[index]!, cardsOf(ids), view.side).ok;

  // What the line at the top says. The planner answers whether the hand can
  // complete the milestone (`progress.away`).
  const summary = allOk
    ? 'Your milestone is complete. Press Lay down.'
    : view.you.progress.away === 0
      ? 'Your cards can complete this milestone. Fill every group, then press Lay down.'
      : `Not complete yet: you still need cards for ${missingLabel(view.you.progress)}. Close this sheet to go back to the table.`;

  // A group that becomes complete passes the highlight to the next open one.
  // Only the change that completes it does: a group the player picked while it
  // was complete keeps the highlight for extra cards. That holds until a card
  // leaves another group (`lost`) and opens it: then the highlight moves there,
  // so the next card does not go into the complete group.
  const passHighlight = (next: CardId[][], lost?: number): void => {
    const completedNow = statuses[highlighted]?.ok === false;
    if (!isComplete(highlighted, next[highlighted]!) || (lost === undefined && !completedNow)) {
      return;
    }
    const candidates =
      lost === undefined
        ? next.map((_, offset) => (highlighted + 1 + offset) % next.length)
        : isComplete(lost, groups[lost]!)
          ? [lost]
          : [];
    const open = candidates.find((index) => !isComplete(index, next[index]!));
    if (open !== undefined) {
      setHighlighted(open);
    }
  };

  const addCard = (cardId: CardId): void => {
    const next = groups.map((group, index) => (index === highlighted ? [...group, cardId] : group));
    setGroups(next);
    setFoundNothing(false);
    passHighlight(next);
  };

  const removeCard = (cardId: CardId): void => {
    const lost = groups.findIndex((group) => group.includes(cardId));
    const next = groups.map((group) => group.filter((id) => id !== cardId));
    setGroups(next);
    setFoundNothing(false);
    passHighlight(next, lost);
  };

  const autoArrange = (): void => {
    const next = applyArrangement(client?.arrangement() ?? null, requirements, view.you.hand);
    const complete = next.every((ids, index) => isComplete(index, ids));
    // Without a complete arrangement, no placed card leaves its group.
    if (complete || onlyAdds(groups, next)) {
      setGroups(next);
      passHighlight(next);
    }
    setFoundNothing(!complete);
  };

  const layDown = (): void => {
    const result = client?.layDown(groups.map((cardIds) => ({ cardIds })));
    if (result?.ok === true) {
      backToTable();
    }
  };

  // Keep the focus inside the sheet: Tab from the last control wraps to the
  // first one, Shift+Tab from the first one (or the sheet itself) wraps to
  // the last, so the dimmed table behind the sheet stays out of reach.
  function onSheetKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Tab' || sheetRef.current === null) {
      return;
    }
    const controls = Array.from(
      sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = controls.at(0);
    const last = controls.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === sheetRef.current) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className={styles.overlay}>
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Lay down milestone ${view.you.milestone}`}
        tabIndex={-1}
        className={styles.sheet}
        onKeyDown={onSheetKeyDown}
      >
        <div className={styles.handle} aria-hidden="true" />
        <header className={styles.header}>
          <div>
            <p className={styles.caption}>Lay down milestone {view.you.milestone}</p>
            <h1 className={styles.title}>{milestone?.label ?? ''}</h1>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            aria-label="Close"
            onClick={backToTable}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6 L18 18 M18 6 L6 18" />
            </svg>
          </button>
        </header>

        <p className={allOk ? styles.summaryReady : styles.summary} role="status">
          {summary}
        </p>

        {requirements.map((req, index) => {
          const status = statuses[index]!;
          const groupCards = cardsOf(groups[index]);
          const emptySlots = Math.max(0, req.size - groupCards.length);
          const groupClasses = [
            styles.group,
            status.ok ? styles.groupReady : styles.groupOpen,
            index === highlighted ? styles.groupActive : '',
          ]
            .filter((name) => name !== '')
            .join(' ');
          return (
            <div
              key={`${req.kind}-${req.size}-${index}`}
              className={groupClasses}
              role="group"
              aria-label={requirementLabel(req)}
            >
              <button
                type="button"
                className={styles.groupHead}
                aria-pressed={index === highlighted}
                onClick={() => {
                  setHighlighted(index);
                }}
              >
                <span className={styles.groupLabel}>{requirementLabel(req)}</span>
                <span className={status.ok ? styles.statusOk : styles.statusOpen}>
                  {status.text}
                </span>
              </button>
              <div className={styles.groupCards}>
                {groupCards.map((card) => (
                  <Card
                    key={card.id}
                    face={faceOf(card, view.side)}
                    side={view.side}
                    width={52}
                    onClick={() => {
                      removeCard(card.id);
                    }}
                  />
                ))}
                {Array.from({ length: emptySlots }, (_, slot) => (
                  <div key={`empty-${slot}`} className={styles.emptySlot} aria-hidden="true" />
                ))}
              </div>
            </div>
          );
        })}

        <div className={styles.handSection}>
          <p className={styles.handHint}>Tap a card to add it to the highlighted group</p>
          <div className={styles.handCards} role="group" aria-label="Your hand">
            {hand.map((card) => (
              <Card
                key={card.id}
                face={faceOf(card, view.side)}
                side={view.side}
                width={44}
                onClick={() => {
                  addCard(card.id);
                }}
              />
            ))}
          </div>
        </div>

        {/* Stays mounted, so a screen reader announces the text. */}
        <p className={styles.notice} role="status">
          {foundNothing
            ? 'Auto-arrange found no way to complete the milestone. Your placed cards stay where they are.'
            : ''}
        </p>

        <div className={styles.buttons}>
          <button type="button" className={styles.autoArrangeButton} onClick={autoArrange}>
            Auto-arrange
          </button>
          <button
            type="button"
            className={`${styles.layDownButton} ${allOk ? styles.layDownReady : ''}`}
            disabled={!allOk}
            onClick={layDown}
          >
            Lay down
          </button>
        </div>
      </section>
    </div>
  );
}
