import { type JSX, type ReactNode, type Ref, useContext } from 'react';

import { initials, seatName } from '../../data/game';
import { YOUR_COLOR } from '../../data/gameConnection';
import { useOffline } from '../../data/offline';
import { ReactionContext } from '../../data/reactions';
import {
  type StepupClient,
  type StepupTableView,
  stepupCardName,
  targetsOf,
} from '../../data/stepupGame';
import { TableContext, useViewOf } from '../../data/tableContext';
import { navigate } from '../../router';
import { useSizes } from '../../ui/useSizes';
import { ConnectionNotice } from '../ConnectionNotice';
import { GameName } from '../GameName';
import { ClaimTimeout } from '../table/ClaimTimeout';
import { ConnectionBanner } from '../table/ConnectionBanner';
import { ReactionButton } from '../table/ReactionButton';
import tableStyles from '../table/Table.module.css';
import { TableMenu } from '../table/TableMenu';
import { TurnTimer } from '../table/TurnTimer';
import { useCardDrag } from '../table/useCardDrag';
import { Players } from './Players';
import { MiniCard, PileTop, StepupCardFace } from './StepupCard';
import { StepupHelp } from './StepupRules';
import styles from './StepupTable.module.css';

type Widths = { hand: number; pile: number; own: number };

function useWidths(): Widths {
  const { wide, hand, compact } = useSizes();
  if (wide) {
    return {
      hand: Math.round(hand * 0.9),
      pile: Math.round(hand * 0.75),
      own: hand,
    };
  }
  return compact === 2 ? { hand: 48, pile: 38, own: 52 } : { hand: 56, pile: 44, own: 64 };
}

export function StepupTable(props: {
  client: StepupClient;
  before?: ReactNode;
  after?: ReactNode;
  ref?: Ref<HTMLDivElement> | undefined;
}): JSX.Element {
  const view = useViewOf<StepupTableView>(props.client)!;
  return (
    <TableContext.Provider value={props.client}>
      <div className={styles.screen} ref={props.ref}>
        {props.before}
        <Header view={view} />
        <ConnectionBanner />
        <Players view={view} />
        <Play client={props.client} view={view} after={props.after} />
        <Flights view={view} />
      </div>
    </TableContext.Provider>
  );
}

function Flights({ view }: { view: StepupTableView }): JSX.Element {
  const { pile } = useWidths();
  return (
    <div className={styles.flights} aria-hidden="true">
      {view.move?.steps.map((step) =>
        step.type === 'built' || step.type === 'discarded' ? (
          <span key={step.card.id} data-flight={step.card.id}>
            <StepupCardFace
              card={step.card}
              width={pile}
              standsFor={step.type === 'built' ? step.number : undefined}
            />
          </span>
        ) : null,
      )}
    </div>
  );
}

function Header({ view }: { view: StepupTableView }): JSX.Element {
  const reactions = useContext(ReactionContext) !== null;
  return (
    <header className={styles.header}>
      {reactions ? (
        <ReactionButton you={{ initials: initials(view.you.name), color: YOUR_COLOR }} />
      ) : (
        <div className={styles.spacer} />
      )}
      <div className={styles.titles}>
        <h1 className={styles.title}>
          <GameName mode="stepup" race={view.race} anytime={view.relaxed === true} short />
        </h1>
      </div>
      <TableMenu
        waits={view.opponents.every(({ bot }) => bot) || view.relaxed || view.you.out}
        severalDays={view.relaxed}
        help={({ item }) => <StepupHelp itemClass={item} />}
      />
      <ConnectionNotice className={styles.headerNotice} />
    </header>
  );
}

function hintOf(
  view: StepupTableView,
  offline: boolean,
  closing: boolean,
  either: boolean,
): string {
  if (view.you.out) return 'You are out. You can watch how it ends.';
  if (view.step === 'done') return `${seatName(view, view.turn)}'s turn`;
  if (offline) return 'No connection: you cannot play now';
  if (either) return 'Choose a building pile or a discard pile';
  if (closing) {
    return view.selected === null
      ? 'Choose a card of your hand to discard'
      : 'Choose a discard pile';
  }
  if (view.selected !== null) return 'Choose a building pile';
  if (view.fits.length === 0) return 'Nothing fits: tap End turn';
  return 'Your turn: tap a gold card';
}

function Play(props: {
  client: StepupClient;
  view: StepupTableView;
  after: ReactNode;
}): JSX.Element {
  const { client, view } = props;
  const offline = useOffline();
  const { compact } = useSizes();
  const widths = useWidths();
  const mine = view.step === 'play' && !offline;
  const { selected, ending, you } = view;
  const over = view.winner !== null;
  const drag = useCardDrag(client.pick, !mine, client.drop);
  const targets = selected === null ? [] : targetsOf(view, selected);
  const inHand = view.hand.some((card) => card.id === selected);
  const holding = inHand && view.held === selected;
  const closing = ending || (holding && targets.length === 0);
  const discarding = mine && inHand && (ending || holding);
  const usable = (cardId: number): boolean => mine && targetsOf(view, cardId).length > 0;
  const tap = (cardId: number, detail: number): void => {
    if (detail <= 1) client.tap(cardId);
  };
  const own = you.pileTop;
  const ownUsable = !ending && own !== null && usable(own.id);

  return (
    <>
      {!over && (
        <section className={styles.middle} aria-label="Piles">
          <div className={styles.column}>
            <span
              className={styles.draw}
              role="img"
              aria-label={`Draw pile, ${view.drawCount} cards left`}
            >
              <StepupCardFace card={null} width={widths.pile - 6} />
            </span>
            <span className={styles.caption} aria-hidden="true">
              {view.drawCount}
            </span>
          </div>
          {view.building.map(({ number, top }, onto) => {
            const can = mine && targets.includes(onto);
            const label = [
              `Building pile ${onto + 1}`,
              top === null
                ? 'empty'
                : top.kind === 'wild'
                  ? `Wild as ${number} on top`
                  : `${stepupCardName(top)} on top`,
              `needs ${number + 1}`,
              can && 'can be chosen',
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <div key={onto} className={styles.column}>
                <button
                  type="button"
                  className={styles.building}
                  data-spot={`build-${onto}`}
                  style={{ width: widths.pile, height: Math.round((widths.pile * 80) / 56) }}
                  aria-label={label}
                  data-target={can || undefined}
                  data-drop={can || undefined}
                  disabled={!can}
                  onClick={(event) => {
                    if (event.detail <= 1) client.build(onto);
                  }}
                >
                  {top !== null && (
                    <StepupCardFace card={top} width={widths.pile} standsFor={number} />
                  )}
                </button>
                <span className={styles.caption} aria-hidden="true">
                  next {number + 1}
                </span>
              </div>
            );
          })}
          <div
            className={compact === 0 ? styles.column : `${styles.timer} ${tableStyles.smallRing}`}
          >
            <TurnTimer />
          </div>
        </section>
      )}

      {view.recap !== undefined && (
        <p className={styles.recap} tabIndex={0}>
          {view.recap}
        </p>
      )}
      <p className={styles.status} role="status">
        {view.lastEvent}
      </p>
      {props.after}
      <ClaimTimeout />

      {over ? (
        <section className={styles.over} aria-label="Game over">
          <h2 className={styles.overTitle}>
            {view.winner === 0 ? 'You win!' : `${seatName(view, view.winner!)} wins`}
          </h2>
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              navigate({ screen: 'home' });
            }}
          >
            Home
          </button>
        </section>
      ) : (
        <p className={styles.hint}>
          {hintOf(view, offline, closing, discarding && targets.length > 0)}
        </p>
      )}

      <div className={styles.own}>
        <div className={styles.column}>
          <span
            className={styles.draggable}
            data-spot="own"
            onPointerDown={ownUsable ? (event) => drag(event, own.id) : undefined}
          >
            <button
              type="button"
              className={styles.card}
              aria-label={[
                'Your own pile',
                own === null ? 'empty' : `${stepupCardName(own)} on top`,
                `${you.pileCount} left`,
                ownUsable && 'can be used',
              ]
                .filter(Boolean)
                .join(', ')}
              aria-pressed={own !== null && own.id === selected}
              data-usable={ownUsable || undefined}
              disabled={!ownUsable}
              onClick={(event) => {
                tap(own!.id, event.detail);
              }}
            >
              <PileTop card={own} width={widths.own} />
            </button>
          </span>
          <span className={styles.count} aria-hidden="true">
            {you.pileCount} left
          </span>
        </div>
        {you.discards.map((cards, pile) => {
          const top = cards.at(-1) ?? null;
          const playable = !ending && !discarding && top !== null && usable(top.id);
          const covered = cards.slice(0, -1);
          const contents =
            top === null
              ? 'empty'
              : [
                  `${stepupCardName(top)} on top`,
                  covered.length > 0 &&
                    `covered ${[...covered].reverse().map(stepupCardName).join(', ')}`,
                ]
                  .filter(Boolean)
                  .join(', ');
          return (
            <button
              key={pile}
              type="button"
              className={styles.discard}
              data-spot={`discard-${pile}`}
              aria-label={
                discarding
                  ? `Discard on your pile ${pile + 1}, ${contents}`
                  : `Your discard pile ${pile + 1}, ${contents}${playable ? ', can be used' : ''}`
              }
              aria-pressed={top !== null && top.id === selected}
              data-usable={playable || undefined}
              data-target={discarding || undefined}
              data-drop={discarding || undefined}
              disabled={!discarding && !playable}
              onClick={(event) => {
                if (event.detail > 1) return;
                if (discarding) client.discard(pile);
                else client.tap(top!.id);
              }}
            >
              <span className={styles.covered} aria-hidden="true">
                <span className={styles.coveredCards}>
                  {covered.map((card) => (
                    <span key={card.id}>{card.kind === 'wild' ? 'W' : card.value}</span>
                  ))}
                </span>
              </span>
              <span className={styles.top} aria-hidden="true">
                <MiniCard card={top} />
              </span>
            </button>
          );
        })}
      </div>

      <div className={styles.hand} role="group" aria-label="Your hand">
        {view.hand.map((card) => {
          const can = mine && (ending || usable(card.id));
          return (
            <span
              key={card.id}
              className={styles.draggable}
              data-spot={`hand-${card.id}`}
              onPointerDown={mine ? (event) => drag(event, card.id) : undefined}
            >
              <button
                type="button"
                className={styles.card}
                aria-label={`${stepupCardName(card)}${can ? ', can be used' : ''}`}
                aria-pressed={card.id === selected}
                data-usable={can || undefined}
                disabled={!can && card.id !== view.held}
                onClick={(event) => {
                  tap(card.id, event.detail);
                }}
              >
                <StepupCardFace card={card} width={widths.hand} />
              </button>
            </span>
          );
        })}
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.button}
          aria-pressed={ending}
          disabled={!mine || over}
          onClick={(event) => {
            if (event.detail <= 1) client.toggleEnd();
          }}
        >
          End turn
        </button>
      </div>
    </>
  );
}
