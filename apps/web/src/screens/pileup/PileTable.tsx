import { type JSX, type ReactNode, type Ref, useContext, useState } from 'react';

import type { CardId, Color, PileCard } from '@milestones/engine';

import { ColorShape, SHAPE_NAME, WildMark } from '../../cards/Shapes';
import { firstName, initials, seatName } from '../../data/game';
import { YOUR_COLOR } from '../../data/gameConnection';
import { useOffline } from '../../data/offline';
import { type PileClient, type PileTableView, pileCardLabel } from '../../data/pileGame';
import { ReactionContext } from '../../data/reactions';
import { TableContext, useViewOf } from '../../data/tableContext';
import { navigate } from '../../router';
import { useSizes } from '../../ui/useSizes';
import { ConnectionNotice } from '../ConnectionNotice';
import { GameName } from '../GameName';
import { ClaimTimeout } from '../table/ClaimTimeout';
import { ConnectionBanner } from '../table/ConnectionBanner';
import { useHandOrder } from '../table/handOrder';
import { ReactionButton } from '../table/ReactionButton';
import tableStyles from '../table/Table.module.css';
import { TableMenu } from '../table/TableMenu';
import { TurnTimer } from '../table/TurnTimer';
import { COLOR_NAME, ColorChoice } from './ColorChoice';
import { PileCardFace } from './PileCard';
import { PileHand } from './PileHand';
import { PileHandSheet } from './PileHandSheet';
import { PileHelp } from './PileRules';
import { sortPileHand } from './pileOrder';
import styles from './PileTable.module.css';
import { Players } from './Players';

const RING: Record<Color, string> = {
  amber: 'var(--color-card-amber)',
  teal: 'var(--color-card-teal)',
  violet: 'var(--color-card-violet)',
  coral: 'var(--color-card-coral)',
};

const TOP_CARD = 80;
const LOW_TOP_CARD = 64;

export function PileTable(props: {
  client: PileClient;
  before?: ReactNode;
  after?: ReactNode;
  ref?: Ref<HTMLDivElement> | undefined;
}): JSX.Element {
  const view = useViewOf<PileTableView>(props.client)!;
  return (
    <TableContext.Provider value={props.client}>
      <div className={styles.screen} ref={props.ref}>
        {props.before}
        <Header view={view} />
        <ConnectionBanner />
        <Players view={view} />
        <Play key={view.handNumber} client={props.client} view={view} after={props.after} />
        {view.handSummary !== null && view.winner === null && (
          <PileHandSheet client={props.client} view={view} summary={view.handSummary} />
        )}
      </div>
    </TableContext.Provider>
  );
}

function Header({ view }: { view: PileTableView }): JSX.Element {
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
          <GameName mode="pileup" race={view.race} anytime={view.relaxed === true} short /> · Hand{' '}
          {view.handNumber}
        </h1>
        {!view.race && <p className={styles.points}>You {view.you.points} pts</p>}
      </div>
      <TableMenu
        waits={view.opponents.every(({ bot }) => bot) || view.relaxed || view.you.out}
        severalDays={view.relaxed}
        help={({ note, item }) => (
          <PileHelp passOn={view.passOn} noteClass={note} itemClass={item} />
        )}
      />
      <ConnectionNotice className={styles.headerNotice} />
    </header>
  );
}

function Play(props: { client: PileClient; view: PileTableView; after: ReactNode }): JSX.Element {
  const { client, view } = props;
  const offline = useOffline();
  const { wide, pile, compact } = useSizes();
  const [order, setOrder] = useHandOrder();
  const [selectedId, setSelectedId] = useState<CardId | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [calling, setCalling] = useState(false);
  const mine = view.step === 'play' && !offline;
  if (!mine && (selectedId !== null || choosing || calling)) {
    setSelectedId(null);
    setChoosing(false);
    setCalling(false);
  }

  const playable = new Set(mine ? view.playable : []);
  const wanted = view.drawn ? (view.playable[0] ?? null) : selectedId;
  const selected = view.hand.find((card) => card.id === wanted && playable.has(card.id)) ?? null;
  const canCall = mine && view.hand.length === 2 && playable.size > 0;
  const over = view.winner !== null;
  const penalty = view.penalty;
  const faces = mine && penalty !== null;

  const send = (card: PileCard, color?: Color): void => {
    client.play(card.id, { color, call: canCall && calling });
    setSelectedId(null);
    setChoosing(false);
    setCalling(false);
  };
  const play = (card: PileCard): void => {
    setSelectedId(card.id);
    if (card.face.color === null) {
      setChoosing(true);
    } else {
      send(card);
    }
  };
  const tap = (card: PileCard): void => {
    if (card.face.color === null || selected?.id === card.id) {
      play(card);
    } else {
      setSelectedId(card.id);
    }
  };

  const top = view.discardTop.face;
  const colorWord = view.color === null ? 'any color' : COLOR_NAME[view.color].toLowerCase();

  return (
    <>
      <section className={styles.middle} aria-label="Draw pile and pile">
        <div className={styles.column}>
          <button
            type="button"
            className={styles.drawPile}
            style={{ width: pile, height: Math.round((pile * 80) / 56) }}
            aria-label={`Draw pile, ${view.drawCount} cards left`}
            data-zone="draw"
            disabled={!mine || view.drawn || penalty !== null}
            onClick={() => {
              client.draw();
            }}
          >
            <span
              className={styles.back}
              style={{ width: pile, height: Math.round((pile * 80) / 56) }}
              data-card="draw"
              aria-hidden="true"
            />
            <span className={styles.drawCount}>{view.drawCount}</span>
          </button>
          <span className={styles.caption}>Draw</span>
        </div>
        <div className={styles.column}>
          <button
            type="button"
            className={styles.ring}
            style={{
              borderColor: view.color === null ? 'var(--color-border-strong)' : RING[view.color],
            }}
            aria-label={`Pile, top card ${pileCardLabel(top)}, color in play ${colorWord}${
              selected === null ? '' : ', play the selected card here'
            }`}
            data-drop={selected === null ? undefined : true}
            data-zone="discard"
            disabled={selected === null}
            onClick={(event) => {
              if (selected !== null && event.detail <= 1) play(selected);
            }}
          >
            <PileCardFace
              motion={`card-${view.discardTop.id}`}
              face={top}
              width={wide ? Math.round(pile * 1.2) : compact === 2 ? LOW_TOP_CARD : TOP_CARD}
            />
          </button>
          <p className={styles.color}>
            {view.color === null ? (
              <>
                <WildMark size={18} /> Any color
              </>
            ) : (
              <>
                <ColorShape color={view.color} size={18} title={SHAPE_NAME[view.color]} />
                {COLOR_NAME[view.color]}
              </>
            )}
          </p>
        </div>
        <div
          className={compact === 0 ? styles.column : `${styles.column} ${tableStyles.smallRing}`}
        >
          {!over && <TurnTimer />}
          {penalty !== null && (
            <strong
              className={styles.badge}
              style={{ fontSize: 22 + Math.min(penalty.count, 16) }}
              data-anchor="penalty"
              role="img"
              aria-label={`Penalty +${penalty.count}`}
            >
              +{penalty.count}
            </strong>
          )}
        </div>
      </section>

      {view.recap !== undefined && <p className={styles.recap}>{view.recap}</p>}
      <p className={styles.status} role="status">
        {view.lastEvent}
      </p>
      {props.after}
      <ClaimTimeout />

      {over ? (
        <section className={styles.over} aria-label="Game over">
          <h2 className={styles.sheetTitle}>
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
        <>
          {faces && (
            <p className={styles.penaltyLine}>
              {view.passOn && playable.size > 0
                ? `Add a draw card or take ${penalty.count}`
                : `Take ${penalty.count} cards`}
            </p>
          )}
          <PileHand
            cards={sortPileHand(view.hand, order)}
            playable={playable}
            selectedId={selected?.id ?? null}
            onTap={tap}
            onDrag={setSelectedId}
          />
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setOrder(order === 'number' ? 'color' : 'number');
              }}
            >
              Sorted by {order}
            </button>
            {canCall && (
              <button
                type="button"
                className={`${styles.button} ${styles.call}`}
                aria-pressed={calling}
                onClick={() => {
                  setCalling(!calling);
                }}
              >
                Last card!
              </button>
            )}
            {view.exposed === 0 && (
              <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                disabled={offline}
                onClick={() => {
                  client.call();
                }}
              >
                Last card!
              </button>
            )}
            {view.exposed !== null && view.exposed > 0 && !view.you.out && (
              <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                disabled={offline}
                onClick={() => {
                  client.catch();
                }}
              >
                Catch!{' '}
                <span className={styles.caught}>
                  {firstName(view.opponents[view.exposed - 1]!.name)}
                </span>
              </button>
            )}
            {faces ? (
              <button
                type="button"
                className={styles.button}
                onClick={() => {
                  client.take();
                }}
              >
                Take {penalty.count}
              </button>
            ) : view.drawn && mine ? (
              <button
                type="button"
                className={styles.button}
                onClick={(event) => {
                  if (event.detail <= 1) client.keep();
                }}
              >
                Keep it
              </button>
            ) : (
              <button
                type="button"
                className={styles.button}
                disabled={!mine}
                onClick={() => {
                  client.draw();
                }}
              >
                Draw
              </button>
            )}
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              disabled={selected === null}
              onClick={() => {
                if (selected !== null) play(selected);
              }}
            >
              {view.drawn && mine ? 'Play it' : 'Play'}
            </button>
          </div>
        </>
      )}

      {choosing && selected !== null && (
        <ColorChoice
          onChoose={(color) => {
            send(selected, color);
          }}
          onCancel={() => {
            setChoosing(false);
            setSelectedId(null);
          }}
        />
      )}
    </>
  );
}
