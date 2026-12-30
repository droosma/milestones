import { type CSSProperties, type JSX, type ReactNode, type Ref, useContext } from 'react';

import type { DozenViewSlot } from '@milestones/engine';

import { initials, seatName } from '../../data/game';
import { type DozenClient, type DozenTableView, openSum, slotPlace } from '../../data/dozenGame';
import { YOUR_COLOR } from '../../data/gameConnection';
import { useOffline } from '../../data/offline';
import { ReactionContext } from '../../data/reactions';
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
import { DozenCardFace, slotWord } from './DozenCard';
import { DozenHandSheet } from './DozenHandSheet';
import { DozenHelp } from './DozenRules';
import styles from './DozenTable.module.css';
import { Players } from './Players';

const MAX_PILE = 76;

export function DozenTable(props: {
  client: DozenClient;
  before?: ReactNode;
  after?: ReactNode;
  ref?: Ref<HTMLDivElement> | undefined;
}): JSX.Element {
  const view = useViewOf<DozenTableView>(props.client)!;
  const { wide, hand } = useSizes();
  const size = wide
    ? ({
        '--card-w': `${Math.round(hand * 0.8)}px`,
        '--card-h': `${Math.round(hand * 0.98)}px`,
      } as CSSProperties)
    : undefined;
  return (
    <TableContext.Provider value={props.client}>
      <div className={styles.screen} ref={props.ref} style={size}>
        {props.before}
        <Header view={view} />
        <ConnectionBanner />
        <Players view={view} />
        <Play client={props.client} view={view} after={props.after} />
        {view.handSummary !== null && (
          <DozenHandSheet client={props.client} view={view} summary={view.handSummary} />
        )}
      </div>
    </TableContext.Provider>
  );
}

function Header({ view }: { view: DozenTableView }): JSX.Element {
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
          <GameName mode="dozen" race={view.race} anytime={view.relaxed === true} short /> · Hand{' '}
          {view.handNumber}
        </h1>
        {!view.race && <p className={styles.points}>You {view.you.points} pts</p>}
      </div>
      <TableMenu
        waits={view.opponents.every(({ bot }) => bot) || view.relaxed || view.you.out}
        severalDays={view.relaxed}
        help={({ item }) => <DozenHelp itemClass={item} />}
      />
      <ConnectionNotice className={styles.headerNotice} />
    </header>
  );
}

function hintOf(view: DozenTableView): string {
  if (view.step === 'done') return `${seatName(view, view.turn)}'s turn`;
  if (view.held === null) return 'Your turn: take a card';
  if (view.discarding) return 'Turn one up';
  return view.held.from === 'draw' ? 'Tap a card to swap, or discard it' : 'Tap a card to swap';
}

function Closed({ view, closer }: { view: DozenTableView; closer: number }): JSX.Element {
  const waiting = view.lastTurns.map((seat) => (seat === 0 ? 'you' : seatName(view, seat)));
  return (
    <p className={styles.closed}>
      {seatName(view, closer)} closed the hand. Last turn for everybody
      {waiting.length > 0 && <span> · Still to play: {waiting.join(', ')}</span>}
    </p>
  );
}

function Play(props: { client: DozenClient; view: DozenTableView; after: ReactNode }): JSX.Element {
  const { client, view } = props;
  const offline = useOffline();
  const { pile, compact } = useSizes();
  const mine = view.step === 'play' && !offline;
  const { held, discarding } = view;
  const taken = held?.from === 'discard';
  const choosing = view.step === 'play' && held === null;
  const usable = (slot: DozenViewSlot): boolean =>
    mine && held !== null && slot !== null && (!discarding || slot === 'down');
  const drag = useCardDrag(() => {
    if (held === null) client.hold();
    else if (discarding) client.discardDrawn(false);
  }, !mine);
  const width = Math.min(pile, MAX_PILE);
  const pileSize: CSSProperties = { width, height: Math.round((width * 80) / 56) };
  const over = view.winner !== null;

  return (
    <>
      {!over && (
        <section className={styles.middle} aria-label="Piles">
          <div className={styles.column}>
            <button
              type="button"
              className={styles.pile}
              style={pileSize}
              data-spot="draw"
              aria-label={`Draw pile, ${view.drawCount} cards left`}
              data-usable={(mine && choosing) || undefined}
              disabled={!mine || !choosing}
              onClick={(event) => {
                if (event.detail <= 1) client.draw();
              }}
            >
              <span className={`${styles.pileCard} ${styles.back}`} data-face>
                {view.drawCount}
              </span>
            </button>
            <span className={styles.caption}>Draw</span>
          </div>
          <div className={styles.column}>
            <span
              className={taken ? styles.taken : undefined}
              onPointerDown={
                mine && choosing ? (event) => drag(event, view.discardTop.id) : undefined
              }
            >
              <button
                type="button"
                className={`${styles.pile} ${styles.draggable}`}
                style={pileSize}
                data-spot="discard"
                aria-label={
                  taken
                    ? `Put the ${view.discardTop.value} back on the discard pile`
                    : `Discard pile, ${view.discardTop.value} on top`
                }
                data-usable={(mine && (choosing || taken)) || undefined}
                disabled={!mine || !(choosing || taken)}
                onClick={(event) => {
                  if (event.detail > 1) return;
                  if (taken) client.putBack();
                  else client.hold();
                }}
              >
                <span className={styles.pileCard}>
                  <DozenCardFace slot={view.discardTop} usable={mine && choosing} />
                </span>
                {taken && <span className={styles.putBack}>Put back</span>}
              </button>
            </span>
            <span className={styles.caption}>Discard</span>
          </div>
          <div className={styles.column}>
            <span
              className={`${styles.heldPlace} ${styles.draggable}`}
              style={pileSize}
              role="group"
              data-spot="held"
              aria-label={held === null ? 'No held card' : `Held card: ${held.card.value}`}
              onPointerDown={
                mine && held !== null ? (event) => drag(event, held.card.id) : undefined
              }
            >
              {held !== null && (
                <button type="button" className={styles.heldCard} tabIndex={-1} aria-hidden="true">
                  <DozenCardFace slot={held.card} lifted />
                </button>
              )}
            </span>
            <span className={styles.caption}>Held</span>
          </div>
          <div
            className={compact === 0 ? styles.column : `${styles.column} ${tableStyles.smallRing}`}
          >
            <TurnTimer />
          </div>
        </section>
      )}

      {view.closer !== null && !over && <Closed view={view} closer={view.closer} />}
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
        <p className={styles.hint}>{hintOf(view)}</p>
      )}

      <div className={styles.grid} role="group" aria-label="Your cards">
        {view.you.grid.map((slot, place) => {
          const label = `${slotPlace(place)}: ${slotWord(slot)}`;
          if (slot === null) {
            return (
              <span
                key={place}
                className={styles.slot}
                data-spot={`0-${place}`}
                role="img"
                aria-label={label}
              >
                <DozenCardFace slot={slot} />
              </span>
            );
          }
          const can = usable(slot);
          return (
            <button
              key={place}
              type="button"
              className={styles.slot}
              data-spot={`0-${place}`}
              aria-label={can ? `${label}, can be used` : label}
              data-drop={can || undefined}
              disabled={!can}
              onClick={(event) => {
                if (event.detail <= 1) client.choose(place);
              }}
            >
              <DozenCardFace slot={slot} usable={can} />
            </button>
          );
        })}
      </div>

      <div className={styles.actions}>
        <p className={styles.sum}>Open: {openSum(view.you.grid)}</p>
        {view.step === 'play' && held?.from === 'draw' && (
          <button
            type="button"
            className={styles.button}
            aria-pressed={discarding}
            disabled={!mine || !view.you.grid.includes('down')}
            onClick={() => {
              client.discardDrawn(!discarding);
            }}
          >
            Discard it
          </button>
        )}
        {view.step === 'play' && taken && (
          <button type="button" className={styles.button} disabled={!mine} onClick={client.putBack}>
            Put it back
          </button>
        )}
      </div>
    </>
  );
}
