import { useContext, useState } from 'react';
import type { JSX } from 'react';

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
  hit,
  possibleStarts,
  runGapValues,
} from '@milestones/engine';

import { useOffline } from '../../data/offline';
import { Card, UsablePointer } from '../../cards/Card';
import { GameContext, handBeforeLayDown, milestoneProgress, useGameView } from '../../data/game';
import { navigate, useRoute } from '../../router';
import { useSheetFocus } from '../../ui/useSheetFocus';
import { useSizes } from '../../ui/useSizes';
import { missingLabel, requirementLabel } from './MilestonePanel';
import dialog from '../../ui/Dialog.module.css';
import styles from './LayDownSheet.module.css';
import { runNumberAt } from './runNumbers';
import { groupFor } from './usableCards';
import { sortHand, useHandOrder } from './handOrder';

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
  runStart?: number,
): { ok: true; text: string } | { ok: false; text: string } {
  const meld = formMeld(req, cards, side, { runStart });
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

/** The start each run of a lay down of this turn was laid with, so that the
 *  sheet opens on it. Cards added since can stand below the first card. */
function laidStarts(
  groups: readonly CardId[][],
  melds: readonly LaidMeld[],
): (number | undefined)[] {
  return groups.map((ids) => {
    for (const meld of melds) {
      const first = meld.cards.findIndex((card) => ids.includes(card.id));
      if (first >= 0) {
        return runNumberAt(meld, first);
      }
    }
    return undefined;
  });
}

/** The numbers of a run, as its choice button names it: "5 6 7". */
function runText(meld: LaidMeld): string {
  return meld.cards.map((_, index) => runNumberAt(meld, index)).join(' ');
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
  const offline = useOffline();
  const route = useRoute();
  const milestone = getProfile(view.mode).milestones[view.you.milestone - 1];
  const requirements = milestone?.requirements ?? [];
  // After the lay down of this turn the sheet changes it: it opens with the
  // groups as they were laid, and every card it took is back in the hand.
  const change = view.you.takeBack;
  const myHand = handBeforeLayDown(view);
  const progress = change
    ? milestoneProgress(view.mode, view.you.milestone, myHand, view.side)
    : view.you.progress;

  // The groups open with the scene's arrangement applied, so the sheet shows
  // the cards that can go into the milestone as soon as it opens.
  const [groups, setGroups] = useState<CardId[][]>(() =>
    applyArrangement(change?.groups ?? client?.arrangement() ?? null, requirements, myHand),
  );
  // The first group that is not complete takes the first tap.
  const [highlighted, setHighlighted] = useState(() => {
    const open = requirements.findIndex((req, index) => {
      const cards = myHand.filter((card) => groups[index]?.includes(card.id));
      return !formMeld(req, cards, view.side).ok;
    });
    return Math.max(0, open);
  });
  const [foundNothing, setFoundNothing] = useState(false);
  // The start chosen for each group that is a run. It counts while the cards
  // allow it; without one the lowest start counts.
  const [chosen, setChosen] = useState<(number | undefined)[]>(() =>
    change ? laidStarts(change.groups, view.you.melds) : [],
  );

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
  // The scene does not change while the sheet is open, so the mount-time
  // backToTable is the one Escape closes with.
  const sheet = useSheetFocus(backToTable);

  const sizes = useSizes();
  const [order] = useHandOrder();

  const cardById = new Map(myHand.map((card) => [card.id, card]));
  const placed = new Set(groups.flat());
  const hand = sortHand(myHand, view.side, order).filter((card) => !placed.has(card.id));
  const cardsOf = (group: CardId[] | undefined): EngineCard[] =>
    (group ?? []).flatMap((id) => {
      const card = cardById.get(id);
      return card === undefined ? [] : [card];
    });
  // The runs the cards of each group can form, lowest first.
  const runs = requirements.map((req, index) => {
    const cards = cardsOf(groups[index]);
    return possibleStarts(req, cards, view.side).flatMap((runStart) => {
      const meld = formMeld(req, cards, view.side, { runStart });
      return meld.ok ? [meld.value] : [];
    });
  });
  const picked = runs.map(
    (choices, index) => choices.find((meld) => meld.start === chosen[index]) ?? choices[0],
  );
  const statuses = requirements.map((req, index) =>
    groupStatus(req, cardsOf(groups[index]), view.side, picked[index]?.start ?? undefined),
  );
  const allOk = requirements.length > 0 && statuses.every((status) => status.ok);

  const isComplete = (index: number, ids: CardId[]): boolean =>
    formMeld(requirements[index]!, cardsOf(ids), view.side).ok;

  // Once every group is complete, the hand cards that still fit one, each with
  // the group a tap puts it in. Nothing adds them by itself.
  const extras = new Map<CardId, number>();
  if (allOk && view.step !== 'done') {
    const groupCards = requirements.map((_, index) => cardsOf(groups[index]));
    for (const card of hand) {
      const target = groupFor(card, requirements, groupCards, highlighted, view.side);
      if (target !== undefined) {
        extras.set(card.id, target);
      }
    }
  }

  // What the line at the top says. The planner answers whether the hand can
  // complete the milestone (`progress.away`).
  const summary = allOk
    ? extras.size > 0
      ? 'Your milestone is complete. You can add the marked cards too, or press Lay down.'
      : 'Your milestone is complete. Press Lay down.'
    : progress.away === 0
      ? 'Your cards can complete this milestone. Fill every group, then press Lay down.'
      : `Not complete yet: you still need cards for ${missingLabel(progress)}. Close this sheet to go back to the table.`;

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

  const choose = (index: number, start: number): void => {
    setChosen((current) =>
      requirements.map((_, group) => (group === index ? start : current[group])),
    );
  };

  // A number card that extends only one of the runs of a group selects it.
  const chooseByCard = (index: number, cardId: CardId): void => {
    const card = cardById.get(cardId)!;
    const choices = runs[index]!;
    if (choices.length < 2 || faceOf(card, view.side).kind !== 'number') {
      return;
    }
    const fits = choices.flatMap((meld) => {
      const longer = hit(meld, card, view.side);
      return longer.ok && longer.value.start !== null ? [longer.value.start] : [];
    });
    if (fits.length === 1) {
      choose(index, fits[0]!);
    }
  };

  const addCard = (cardId: CardId): void => {
    const target = extras.get(cardId) ?? highlighted;
    chooseByCard(target, cardId);
    const next = groups.map((group, index) => (index === target ? [...group, cardId] : group));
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
    const next = applyArrangement(client?.arrangement() ?? null, requirements, myHand);
    const complete = next.every((ids, index) => isComplete(index, ids));
    // Without a complete arrangement, no placed card leaves its group.
    if (complete || onlyAdds(groups, next)) {
      setGroups(next);
      passHighlight(next);
    }
    setFoundNothing(!complete);
  };

  const layDown = (): void => {
    const laid = groups.map((cardIds, index) => {
      const runStart = picked[index]?.start ?? undefined;
      return runStart === undefined ? { cardIds } : { cardIds, runStart };
    });
    const result = change ? client?.changeLayDown(laid) : client?.layDown(laid);
    if (result?.ok === true) {
      backToTable();
    }
  };

  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={sheet.ref}
        role="dialog"
        aria-modal="true"
        aria-label={`Lay down milestone ${view.you.milestone}`}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={sheet.onKeyDown}
      >
        <div className={`${styles.handle} ${dialog.handle}`} aria-hidden="true" />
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
        {change !== undefined && change.added.length > 0 && (
          <p className={styles.summary}>The cards you added this turn come back to your hand.</p>
        )}

        {/* On a phone only this part scrolls, between the title and the buttons. */}
        <div className={styles.body}>
          {requirements.map((req, index) => {
            const status = statuses[index]!;
            const groupCards = cardsOf(groups[index]);
            const run = picked[index];
            const choices = runs[index]!;
            const wilds = groupCards.filter((card) => faceOf(card, view.side).kind === 'wild');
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
                  {(run?.cards ?? groupCards).map((card, position) => {
                    const face = faceOf(card, view.side);
                    return (
                      <Card
                        key={card.id}
                        face={face}
                        side={view.side}
                        width={sizes.sheetGroup}
                        standsFor={
                          run !== undefined && face.kind === 'wild'
                            ? runNumberAt(run, position)
                            : undefined
                        }
                        onClick={() => {
                          removeCard(card.id);
                        }}
                      />
                    );
                  })}
                  {Array.from({ length: emptySlots }, (_, slot) => (
                    <div
                      key={`empty-${slot}`}
                      className={styles.emptySlot}
                      // The shape of a card of the group (cards/Card.tsx).
                      style={{
                        width: sizes.sheetGroup,
                        height: Math.round((sizes.sheetGroup * 80) / 56),
                      }}
                      aria-hidden="true"
                    />
                  ))}
                </div>
                {choices.length > 1 && (
                  <div className={styles.choices}>
                    <p className={styles.choiceHint}>
                      {wilds.length === 1 ? 'Where does the wild go?' : 'Where do the wilds go?'}
                    </p>
                    {choices.map((meld) => (
                      <button
                        key={meld.start}
                        type="button"
                        className={styles.choice}
                        aria-pressed={meld.start === run?.start}
                        onClick={() => {
                          choose(index, meld.start!);
                        }}
                      >
                        {meld.start === run?.start && <span aria-hidden="true">✓ </span>}
                        {runText(meld)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          <div className={styles.handSection}>
            <p className={styles.handHint}>Tap a card to add it to the highlighted group</p>
            <div className={styles.handCards} role="group" aria-label="Your hand">
              {hand.map((card) => (
                <span key={card.id} className={styles.handCard}>
                  <Card
                    face={faceOf(card, view.side)}
                    side={view.side}
                    width={sizes.sheetHand}
                    usable={extras.has(card.id)}
                    onClick={() => {
                      addCard(card.id);
                    }}
                  />
                  {extras.has(card.id) && <UsablePointer />}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className={dialog.footer}>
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
            {change !== undefined && (
              <button
                type="button"
                className={styles.autoArrangeButton}
                disabled={offline}
                onClick={() => {
                  client?.takeBack();
                  backToTable();
                }}
              >
                Take back
              </button>
            )}
            <button
              type="button"
              className={`${styles.layDownButton} ${allOk ? styles.layDownReady : ''}`}
              disabled={!allOk || offline}
              onClick={layDown}
            >
              Lay down
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
